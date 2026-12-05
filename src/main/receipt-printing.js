const { app, BrowserWindow, dialog, ipcMain } = require('electron');
const fs = require('node:fs/promises');
const path = require('node:path');
const { getConfig, updateConfigSafe } = require('./config');
const { getDb } = require('./database');
const { logError, logInfo } = require('./logger');
const { generateReceiptHtml } = require('./receipt-template');
const { registerExportedFile } = require('./file-access');
const { registerSecureHandle } = require('./ipc-security');
const {
  DEFAULT_PRINTABLE_WIDTH,
  ERROR_CATEGORIES,
  validatePositiveId,
  validateReceiptPrinterSettings
} = require('../shared/validation/index.mjs');

const printingInvoices = new Set();

function validWidth(width, paperWidth) {
  return Number.isFinite(width) && width >= 40 && width <= paperWidth - 6;
}

function getReceiptPrinter() {
  const saved = getConfig().receiptPrinter;
  const paperWidth = saved?.paperWidth === 58 ? 58 : 80;

  return {
    deviceName: typeof saved?.deviceName === 'string' ? saved.deviceName : '',
    paperWidth,
    printableWidth: validWidth(saved?.printableWidth, paperWidth)
      ? saved.printableWidth
      : DEFAULT_PRINTABLE_WIDTH[paperWidth]
  };
}

function readReceipt(invoiceId) {
  const idRes = validatePositiveId(invoiceId, { field: 'Invoice ID' });
  if (!idRes.ok) return null;

  const db = getDb();
  const invoice = db.prepare('SELECT * FROM invoices WHERE id = ?').get(idRes.value);
  if (!invoice) return null;

  const items = db.prepare('SELECT * FROM sales WHERE invoice_id = ? ORDER BY id').all(idRes.value);
  return items.length ? { invoice, items } : null;
}

async function withReceiptPage(receipt, settings, output) {
  const win = new BrowserWindow({
    show: false,
    webPreferences: {
      sandbox: true,
      nodeIntegration: false,
      contextIsolation: true,
      webSecurity: true,
      allowRunningInsecureContent: false
    }
  });

  // Hidden receipt window cannot navigate away or open popups
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (event) => {
    event.preventDefault();
  });

  try {
    const html = generateReceiptHtml(
      receipt.invoice,
      receipt.items,
      getConfig().shop || {},
      settings
    );
    await win.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(html)}`);

    const heightPx = await win.webContents.executeJavaScript(`
      document.fonts.ready.then(() => document.querySelector('.receipt').getBoundingClientRect().height)
    `);
    const safeHeightPx = Number.isFinite(heightPx) && heightPx > 0 ? heightPx : 200;
    const heightMm = Math.ceil((safeHeightPx * 25.4) / 96) + 1;
    const size = { width: settings.paperWidth * 1000, height: heightMm * 1000 };
    await win.webContents.insertCSS(
      `@page { size: ${settings.paperWidth}mm ${heightMm}mm; margin: 0; }`
    );

    return await output(win.webContents, size);
  } finally {
    if (!win.isDestroyed()) win.destroy();
  }
}

async function sendToPrinter(contents, deviceName, pageSize) {
  let timeout;
  try {
    return await new Promise((resolve) => {
      timeout = setTimeout(
        () =>
          resolve({
            success: false,
            code: 'printStatusUnknown',
            category: ERROR_CATEGORIES.RECEIPT,
            error: 'The printer did not respond.'
          }),
        30000
      );
      contents.print(
        {
          silent: true,
          deviceName,
          pageSize,
          margins: { marginType: 'none' },
          color: false,
          copies: 1,
          duplexMode: 'simplex'
        },
        (success, reason) => {
          if (success) {
            resolve({ success: true });
          } else {
            logError('Printer driver reported failure', { reason });
            resolve({
              success: false,
              code: 'printFailed',
              category: ERROR_CATEGORIES.RECEIPT,
              error: 'The receipt could not be sent to the printer.'
            });
          }
        }
      );
    });
  } finally {
    clearTimeout(timeout);
  }
}

function receiptFailure(code, error) {
  return {
    success: false,
    code,
    category: ERROR_CATEGORIES.RECEIPT,
    error
  };
}

function registerReceiptHandlers(deps = {}) {
  const targetIpc = deps.ipcMain || ipcMain;
  const verifySender = deps.verifySender !== false;

  registerSecureHandle(
    targetIpc,
    'get-receipt-printers',
    { requireAuth: false, verifySender },
    async ({ sender }) => {
      try {
        const printers = await sender.getPrintersAsync();
        return {
          success: true,
          data: {
            settings: getReceiptPrinter(),
            paperSizes: Object.entries(DEFAULT_PRINTABLE_WIDTH).map(([width, printableWidth]) => ({
              paperWidth: Number(width),
              printableWidth
            })),
            printers: printers.map(({ name, displayName }) => ({
              name,
              displayName: displayName || name
            }))
          }
        };
      } catch (error) {
        logError('Failed to list receipt printers', error);
        return receiptFailure('printerListFailed', 'Could not list installed printers.');
      }
    }
  );

  registerSecureHandle(
    targetIpc,
    'save-receipt-printer',
    { requireAuth: false, verifySender },
    async ({ sender }, settings) => {
      try {
        const validated = validateReceiptPrinterSettings(settings);
        if (!validated.success) {
          return receiptFailure('invalidSettings', 'Check the selected roll and printable width.');
        }

        const { deviceName, paperWidth, printableWidth } = validated.data;
        if (
          deviceName &&
          !(await sender.getPrintersAsync()).some((printer) => printer.name === deviceName)
        ) {
          return receiptFailure('printerUnavailable', 'The selected printer is unavailable.');
        }

        const saveRes = updateConfigSafe(
          { receiptPrinter: { deviceName, paperWidth, printableWidth } },
          { rendererEditableOnly: true }
        );
        if (!saveRes.success) {
          return receiptFailure('settingsSaveFailed', 'Could not save the printer settings.');
        }
        return { success: true };
      } catch (error) {
        logError('Failed to save receipt printer settings', error);
        return receiptFailure('settingsSaveFailed', 'Could not save the printer settings.');
      }
    }
  );

  registerSecureHandle(
    targetIpc,
    'print-receipt',
    { requireAuth: false, verifySender },
    async ({ sender }, invoiceId) => {
      const idRes = validatePositiveId(invoiceId, { field: 'Invoice ID' });
      if (!idRes.ok) {
        return receiptFailure('receiptNotFound', 'The saved receipt could not be found.');
      }
      const validId = idRes.value;

      if (printingInvoices.has(validId)) {
        return receiptFailure('alreadyPrinting', 'A receipt is already being processed.');
      }
      printingInvoices.add(validId);
      try {
        const receipt = readReceipt(validId);
        if (!receipt) {
          return receiptFailure('receiptNotFound', 'The saved receipt could not be found.');
        }

        const settings = getReceiptPrinter();
        if (!settings.deviceName) {
          return receiptFailure(
            'printerNotSelected',
            'Select a printer in Receipt printer settings.'
          );
        }
        if (
          !(await sender.getPrintersAsync()).some((printer) => printer.name === settings.deviceName)
        ) {
          return receiptFailure('printerUnavailable', 'The selected printer is unavailable.');
        }

        const result = await withReceiptPage(receipt, settings, (contents, size) =>
          sendToPrinter(contents, settings.deviceName, size)
        );
        if (result.success) logInfo(`Receipt sent to printer: ${receipt.invoice.invoice_number}`);
        else logError('Receipt print job failed', { code: result.code });
        return result;
      } catch (error) {
        logError('Failed to print receipt', error);
        return receiptFailure('printFailed', 'The receipt could not be sent to the printer.');
      } finally {
        printingInvoices.delete(validId);
      }
    }
  );

  registerSecureHandle(
    targetIpc,
    'save-receipt-pdf',
    { requireAuth: false, verifySender },
    async ({ sender }, invoiceId) => {
      try {
        const receipt = readReceipt(invoiceId);
        if (!receipt) {
          return receiptFailure('receiptNotFound', 'The saved receipt could not be found.');
        }

        const parent = BrowserWindow.fromWebContents(sender);
        const fileName = receipt.invoice.invoice_number.replace(/[^a-zA-Z0-9._-]/g, '-');
        const options = {
          defaultPath: path.join(app.getPath('documents'), `${fileName}.pdf`),
          filters: [{ name: 'PDF', extensions: ['pdf'] }]
        };
        const choice = parent
          ? await dialog.showSaveDialog(parent, options)
          : await dialog.showSaveDialog(options);
        if (choice.canceled || !choice.filePath) return { success: true, canceled: true };

        const pdf = await withReceiptPage(receipt, getReceiptPrinter(), (contents) =>
          contents.printToPDF({
            preferCSSPageSize: true,
            margins: { top: 0, bottom: 0, left: 0, right: 0 }
          })
        );
        await fs.writeFile(choice.filePath, pdf);
        const reg = registerExportedFile(choice.filePath, { senderId: sender?.id ?? null });
        return {
          success: true,
          data: reg.success
            ? { exportId: reg.data.exportId, fileName: reg.data.fileName }
            : { fileName: path.basename(choice.filePath) }
        };
      } catch (error) {
        logError('Failed to save receipt PDF', error);
        return receiptFailure('pdfFailed', 'Could not save the receipt PDF.');
      }
    }
  );
}

module.exports = { registerReceiptHandlers };
