const { app, BrowserWindow, dialog, ipcMain } = require('electron');
const fs = require('node:fs/promises');
const path = require('node:path');
const { getConfig, updateConfig } = require('./config');
const { getDb } = require('./database');
const { logError, logInfo } = require('./logger');
const { generateReceiptHtml } = require('./receipt-template');

const DEFAULT_PRINTABLE_WIDTH = { 58: 48, 80: 70 };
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
  if (!Number.isSafeInteger(invoiceId) || invoiceId <= 0) return null;

  const db = getDb();
  const invoice = db.prepare('SELECT * FROM invoices WHERE id = ?').get(invoiceId);
  if (!invoice) return null;

  const items = db.prepare('SELECT * FROM sales WHERE invoice_id = ? ORDER BY id').all(invoiceId);
  return items.length ? { invoice, items } : null;
}

async function withReceiptPage(receipt, settings, output) {
  const window = new BrowserWindow({
    show: false,
    webPreferences: { sandbox: true, nodeIntegration: false, contextIsolation: true }
  });

  try {
    const html = generateReceiptHtml(
      receipt.invoice,
      receipt.items,
      getConfig().shop || {},
      settings
    );
    await window.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(html)}`);

    const heightPx = await window.webContents.executeJavaScript(`
      document.fonts.ready.then(() => document.querySelector('.receipt').getBoundingClientRect().height)
    `);
    // Round up to whole millimeters and allow for Chromium's print-unit rounding.
    const heightMm = Math.ceil((heightPx * 25.4) / 96) + 1;
    const size = { width: settings.paperWidth * 1000, height: heightMm * 1000 };
    await window.webContents.insertCSS(
      `@page { size: ${settings.paperWidth}mm ${heightMm}mm; margin: 0; }`
    );

    return await output(window.webContents, size);
  } finally {
    if (!window.isDestroyed()) window.destroy();
  }
}

async function sendToPrinter(contents, deviceName, pageSize) {
  let timeout;
  try {
    return await new Promise((resolve) => {
      timeout = setTimeout(() => resolve({ success: false, code: 'printStatusUnknown' }), 30000);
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
            resolve({ success: false, code: 'printFailed', error: reason });
          }
        }
      );
    });
  } finally {
    clearTimeout(timeout);
  }
}

function registerReceiptHandlers() {
  ipcMain.handle('get-receipt-printers', async ({ sender }) => {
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
      return { success: false, code: 'printerListFailed' };
    }
  });

  ipcMain.handle('save-receipt-printer', async ({ sender }, settings) => {
    try {
      const { deviceName, paperWidth, printableWidth } = settings || {};
      if (
        typeof deviceName !== 'string' ||
        !Object.hasOwn(DEFAULT_PRINTABLE_WIDTH, paperWidth) ||
        typeof paperWidth !== 'number' ||
        !validWidth(printableWidth, paperWidth)
      ) {
        return { success: false, code: 'invalidSettings' };
      }
      if (
        deviceName &&
        !(await sender.getPrintersAsync()).some((printer) => printer.name === deviceName)
      ) {
        return { success: false, code: 'printerUnavailable' };
      }
      updateConfig({ receiptPrinter: { deviceName, paperWidth, printableWidth } });
      return { success: true };
    } catch (error) {
      logError('Failed to save receipt printer settings', error);
      return { success: false, code: 'settingsSaveFailed' };
    }
  });

  ipcMain.handle('print-receipt', async ({ sender }, invoiceId) => {
    if (printingInvoices.has(invoiceId)) return { success: false, code: 'alreadyPrinting' };
    printingInvoices.add(invoiceId);
    try {
      const receipt = readReceipt(invoiceId);
      if (!receipt) return { success: false, code: 'receiptNotFound' };

      const settings = getReceiptPrinter();
      if (!settings.deviceName) return { success: false, code: 'printerNotSelected' };
      if (
        !(await sender.getPrintersAsync()).some((printer) => printer.name === settings.deviceName)
      ) {
        return { success: false, code: 'printerUnavailable' };
      }

      const result = await withReceiptPage(receipt, settings, (contents, size) =>
        sendToPrinter(contents, settings.deviceName, size)
      );
      if (result.success) logInfo(`Receipt sent to printer: ${receipt.invoice.invoice_number}`);
      else logError('Receipt print job failed', new Error(result.error || result.code));
      return result;
    } catch (error) {
      logError('Failed to print receipt', error);
      return { success: false, code: 'printFailed', error: error.message };
    } finally {
      printingInvoices.delete(invoiceId);
    }
  });

  ipcMain.handle('save-receipt-pdf', async ({ sender }, invoiceId) => {
    try {
      const receipt = readReceipt(invoiceId);
      if (!receipt) return { success: false, code: 'receiptNotFound' };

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
      return { success: true };
    } catch (error) {
      logError('Failed to save receipt PDF', error);
      return { success: false, code: 'pdfFailed', error: error.message };
    }
  });
}

module.exports = { registerReceiptHandlers };
