const { describe, it, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const Database = require('better-sqlite3');
const dbMod = require('../src/main/database');
const configMod = require('../src/main/config');
const logger = require('../src/main/logger');
const { registerIpcHandlers } = require('../src/main/ipc-handlers');
const { generateReceiptHtml } = require('../src/main/receipt-template');
const { createInventoryAuthManager } = require('../src/main/inventory-auth');
const { createFileAccessManager } = require('../src/main/file-access');
const { ERROR_CODES } = require('../src/shared/validation/index.mjs');

function createMockIpcMain() {
  const handlers = new Map();
  return {
    handle(channel, fn) {
      handlers.set(channel, fn);
    },
    async invoke(channel, event, ...args) {
      const fn = handlers.get(channel);
      if (!fn) throw new Error(`No handler for ${channel}`);
      return fn(event, ...args);
    }
  };
}

describe('Database migrations, integrity & real IPC handler integration', () => {
  let tmpDir;
  let dbPath;
  let cfgPath;
  let authPath;
  let exportTargetPath;
  let openedPaths;
  let ipc;
  let auth;
  let fileAccess;
  let fixedNow;
  const senderEvent = { sender: { id: 42 } };

  beforeEach(async () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'safish-int-'));
    dbPath = path.join(tmpDir, 'fish.db');
    cfgPath = path.join(tmpDir, 'config.json');
    authPath = path.join(tmpDir, 'inventory-auth.json');
    exportTargetPath = path.join(tmpDir, 'exported.csv');
    openedPaths = [];
    fixedNow = new Date('2026-06-16T08:00:00Z'); // 2026-06-16 13:00 PKT

    logger._resetLoggerForTesting(path.join(tmpDir, 'app.log'));
    configMod._setConfigPathForTesting(cfgPath);
    configMod.loadConfig();

    auth = createInventoryAuthManager({
      getStorePath: () => authPath,
      kdf: { algorithm: 'scrypt', N: 16384, r: 8, p: 1, keylen: 64 }
    });
    fileAccess = createFileAccessManager();
    ipc = createMockIpcMain();

    await dbMod.initializeDatabase(dbPath);
    registerIpcHandlers({
      ipcMain: ipc,
      dialog: {
        showSaveDialog: async () => ({ canceled: false, filePath: exportTargetPath })
      },
      app: { getPath: () => tmpDir },
      shell: {
        openPath: async (p) => {
          openedPaths.push(p);
          return '';
        }
      },
      authManager: auth,
      fileAccessManager: fileAccess,
      verifySender: false,
      skipReceiptHandlers: true,
      now: () => fixedNow
    });
  });

  afterEach(() => {
    dbMod.closeDatabase();
    configMod._setConfigPathForTesting(null);
    logger._resetLoggerForTesting(null);
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  async function unlockInventory() {
    const setup = await ipc.invoke('inventory-pin-setup', senderEvent, {
      pin: '482917',
      confirmPin: '482917'
    });
    assert.equal(setup.success, true);
    return setup.data.recoveryKey;
  }

  it('enforces authorization matrix: POS open while Inventory, Supplier writes, sensitive reports & config require PIN', async () => {
    // Public POS endpoints work without PIN
    assert.equal((await ipc.invoke('get-fish-list', senderEvent)).success, true);
    assert.equal((await ipc.invoke('get-dashboard-stats', senderEvent)).success, true);
    assert.equal((await ipc.invoke('get-daily-report', senderEvent, '2026-06-16')).success, true);

    const cfg = await ipc.invoke('get-config', senderEvent);
    assert.equal(cfg.success, true);
    assert.equal(Object.hasOwn(cfg.data, 'window'), false);
    assert.equal(Object.hasOwn(cfg.data, 'backup'), false);

    // Protected endpoints fail before PIN setup/unlock
    for (const [ch, args] of [
      ['get-all-fish', []],
      ['add-fish', [{ name: 'Rohu' }]],
      ['add-supplier', [{ name: 'Ali Traders' }]],
      ['get-inventory-report', []],
      ['get-sales-report', ['all']],
      ['get-supplier-report', ['all']],
      ['get-product-performance', ['all']],
      ['get-sales-trends', ['30']],
      ['export-csv', ['inventory', null, null]],
      ['update-config', [{ shop: { name: 'New Shop' } }]]
    ]) {
      const res = await ipc.invoke(ch, senderEvent, ...args);
      assert.equal(res.success, false, `expected ${ch} to require auth`);
      assert.equal(res.code, ERROR_CODES.PIN_NOT_CONFIGURED);
    }

    await unlockInventory();
    assert.equal((await ipc.invoke('get-all-fish', senderEvent)).success, true);
    assert.equal((await ipc.invoke('get-inventory-report', senderEvent)).success, true);
  });

  it('fixes update-supplier SQL bug, enforces supplier requirement on restock, and blocks delete-fish with restock history', async () => {
    await unlockInventory();

    const supRes = await ipc.invoke('add-supplier', senderEvent, {
      name: '  Haji Aslam  ',
      mobile: '+92 (300) 512-3456',
      shop_name: 'Mandi Shop',
      address: 'Line 1\r\nLine 2'
    });
    assert.equal(supRes.success, true);
    const supplierId = supRes.data.id;

    // Verify phone stored canonical & update-supplier works (previously crashed with no such column: updated_at)
    const updRes = await ipc.invoke('update-supplier', senderEvent, supplierId, {
      name: 'Haji Aslam & Sons',
      mobile: '۰۳۰۰-۵۱۲۳۴۵۶',
      shop_name: 'Mandi Shop 2',
      address: 'Rawalpindi'
    });
    assert.equal(updRes.success, true);

    const listRes = await ipc.invoke('get-suppliers', senderEvent);
    assert.equal(listRes.data[0].mobile, '03005123456');
    assert.ok(listRes.data[0].updated_at);

    // Add fish & duplicate canonical name check
    const fishRes = await ipc.invoke('add-fish', senderEvent, { name: 'Rohu   (روہو)' });
    assert.equal(fishRes.success, true);
    const fishId = fishRes.data.id;

    const dupFish = await ipc.invoke('add-fish', senderEvent, { name: 'rohu (روہو)' });
    assert.equal(dupFish.success, false);
    assert.equal(dupFish.code, ERROR_CODES.DUPLICATE_FISH_NAME);

    // Restock fails without supplier or with nonexistent supplier (zero DB changes)
    const noSup = await ipc.invoke('restock-fish', senderEvent, fishId, 10, 500, null);
    assert.equal(noSup.success, false);
    const badSup = await ipc.invoke('restock-fish', senderEvent, fishId, 10, 500, 99999);
    assert.equal(badSup.success, false);
    assert.equal(badSup.code, ERROR_CODES.SUPPLIER_NOT_FOUND);

    // Valid restock with idempotency key
    const r1 = await ipc.invoke(
      'restock-fish',
      senderEvent,
      fishId,
      10.5,
      500,
      supplierId,
      'restock-key-0001'
    );
    assert.equal(r1.success, true);
    assert.equal(r1.data.newQuantity, 10.5);

    // Retry with identical key & payload returns original result without double restock
    const r1Retry = await ipc.invoke(
      'restock-fish',
      senderEvent,
      fishId,
      10.5,
      500,
      supplierId,
      'restock-key-0001'
    );
    assert.equal(r1Retry.success, true);
    assert.equal(r1Retry.data.restockId, r1.data.restockId);
    assert.equal(
      dbMod.getDb().prepare('SELECT quantity FROM fish_inventory WHERE id = ?').get(fishId)
        .quantity,
      10.5
    );

    // Reuse same key with different payload rejected
    const r1Conflict = await ipc.invoke(
      'restock-fish',
      senderEvent,
      fishId,
      20,
      500,
      supplierId,
      'restock-key-0001'
    );
    assert.equal(r1Conflict.success, false);
    assert.equal(r1Conflict.code, ERROR_CODES.IDEMPOTENCY_CONFLICT);

    // Deleting restocked-but-unsold fish returns clean business error instead of FK crash
    const delFish = await ipc.invoke('delete-fish', senderEvent, fishId);
    assert.equal(delFish.success, false);
    assert.equal(delFish.code, ERROR_CODES.FISH_HAS_RESTOCKS);
  });

  it('enforces sales idempotency, FIFO fixed-point costing, full discount, atomic rollback, and LIKE escaping', async () => {
    await unlockInventory();

    const supId = (await ipc.invoke('add-supplier', senderEvent, { name: 'Karachi Seafood' })).data
      .id;
    const fishId = (await ipc.invoke('add-fish', senderEvent, { name: '100%_Special =Rohu' })).data
      .id;

    // Two FIFO batches: 5kg @ 500, then 5kg @ 600
    await ipc.invoke('restock-fish', senderEvent, fishId, 5, 500, supId, 'rst-batch-001');
    await ipc.invoke('restock-fish', senderEvent, fishId, 5, 600, supId, 'rst-batch-002');

    // SQL LIKE wildcard search does not match arbitrary strings when searching literal "%"
    const wildSearch = await ipc.invoke('search-fish', senderEvent, '%_Special', 1, 50);
    assert.equal(wildSearch.success, true);
    assert.equal(wildSearch.data.items.length, 1);
    const otherFish = await ipc.invoke('add-fish', senderEvent, { name: 'Plain Mori' });
    assert.equal(otherFish.success, true);
    const percentOnly = await ipc.invoke('search-fish', senderEvent, '%', 1, 50);
    assert.equal(percentOnly.data.items.length, 1);
    assert.equal(percentOnly.data.items[0].id, fishId);

    // Insufficient stock rolls back cleanly
    const overSell = await ipc.invoke('record-transaction', senderEvent, {
      items: [{ fish_id: fishId, quantity: 12, selling_price: 800 }],
      isOnlinePayment: false,
      discount: 0,
      requestId: 'sale-over-0001'
    });
    assert.equal(overSell.success, false);
    assert.equal(overSell.code, ERROR_CODES.INSUFFICIENT_STOCK);
    assert.equal(
      dbMod.getDb().prepare('SELECT quantity FROM fish_inventory WHERE id = ?').get(fishId)
        .quantity,
      10
    );

    // Sell 6kg @ 800 PKR (5kg @ 500 + 1kg @ 600 = 3100 cost; 4800 subtotal; 100 discount => 4700 total, 1600 profit)
    const salePayload = {
      items: [{ fish_id: fishId, quantity: 6, selling_price: 800 }],
      isOnlinePayment: true,
      discount: 100,
      requestId: 'sale-txn-0001'
    };
    const s1 = await ipc.invoke('record-transaction', senderEvent, salePayload);
    assert.equal(s1.success, true);
    assert.equal(s1.data.totalRecall, 4700);
    assert.match(s1.data.invoiceNumber, /^INV-20260616-0001$/);

    const invRow = dbMod
      .getDb()
      .prepare('SELECT * FROM invoices WHERE id = ?')
      .get(s1.data.invoiceId);
    assert.equal(invRow.total_amount, 4700);
    assert.equal(invRow.total_profit, 1600);
    assert.equal(
      dbMod.getDb().prepare('SELECT quantity FROM fish_inventory WHERE id = ?').get(fishId)
        .quantity,
      4
    );

    // Retry same requestId + payload => returns exact same invoice without deducting stock again
    const s1Retry = await ipc.invoke('record-transaction', senderEvent, salePayload);
    assert.equal(s1Retry.success, true);
    assert.equal(s1Retry.data.invoiceId, s1.data.invoiceId);
    assert.equal(
      dbMod.getDb().prepare('SELECT quantity FROM fish_inventory WHERE id = ?').get(fishId)
        .quantity,
      4
    );
    assert.equal(dbMod.getDb().prepare('SELECT COUNT(*) c FROM invoices').get().c, 1);

    // Reuse same requestId with modified payload => conflict
    const s1Conflict = await ipc.invoke('record-transaction', senderEvent, {
      ...salePayload,
      discount: 50
    });
    assert.equal(s1Conflict.success, false);
    assert.equal(s1Conflict.code, ERROR_CODES.IDEMPOTENCY_CONFLICT);

    // 100% discount (zero-total invoice) allowed
    const freeSale = await ipc.invoke('record-transaction', senderEvent, {
      items: [{ fish_id: fishId, quantity: 1, selling_price: 800 }],
      isOnlinePayment: false,
      discount: 800,
      requestId: 'sale-free-0002'
    });
    assert.equal(freeSale.success, true);
    assert.equal(freeSale.data.totalRecall, 0);

    // CSV export neutralizes "=Rohu" formula injection & open-file honors exportId allowlist
    const expRes = await ipc.invoke('export-csv', senderEvent, 'inventory', null, null);
    assert.equal(expRes.success, true);
    assert.ok(expRes.data.exportId);
    const csvText = fs.readFileSync(exportTargetPath, 'utf8');
    assert.equal(csvText.includes('"100%_Special =Rohu"'), true);

    // Add formula-prefixed fish to verify leading '=' neutralization end-to-end
    const evilFish = await ipc.invoke('add-fish', senderEvent, { name: '=HYPERLINK("http://x")' });
    assert.equal(evilFish.success, true);
    await ipc.invoke('export-csv', senderEvent, 'inventory', null, null);
    const csvText2 = fs.readFileSync(exportTargetPath, 'utf8');
    assert.equal(csvText2.includes(`"'=HYPERLINK(""http://x"")"`), true);

    // open-file succeeds via latest exportId and blocks arbitrary path
    const openOk = await ipc.invoke('open-file', senderEvent, expRes.data.exportId);
    // Note: expRes was overwritten by second export to same path so re-export id is authoritative
    assert.equal(openOk.success, false); // Old exportId rejected because path re-registered
    const expRes3 = await ipc.invoke('export-csv', senderEvent, 'inventory', null, null);
    const openLatest = await ipc.invoke('open-file', senderEvent, expRes3.data.exportId);
    assert.equal(openLatest.success, true);
    assert.equal(openedPaths.length, 1);

    const openEvil = await ipc.invoke('open-file', senderEvent, '/etc/passwd');
    assert.equal(openEvil.success, false);
    assert.equal(openEvil.code, ERROR_CODES.FILE_NOT_AUTHORIZED);
  });

  it('respects Asia/Karachi midnight boundaries independently of OS timezone', async () => {
    // Insert invoice at 2026-06-15 19:30:00 UTC == 2026-06-16 00:30:00 PKT
    dbMod
      .getDb()
      .prepare(
        `INSERT INTO invoices (invoice_number, total_amount, total_profit, is_online_payment, discount, created_at)
         VALUES ('INV-20260616-9001', 1200, 300, 0, 0, '2026-06-15 19:30:00')`
      )
      .run();

    const jun15 = await ipc.invoke('get-daily-report', senderEvent, '2026-06-15');
    const jun16 = await ipc.invoke('get-daily-report', senderEvent, '2026-06-16');
    assert.equal(jun15.data.transactionCount, 0);
    assert.equal(jun16.data.transactionCount, 1);
    assert.equal(jun16.data.totalRevenue, 1200);

    // Future date relative to Asia/Karachi (2026-06-17) rejected
    const future = await ipc.invoke('get-daily-report', senderEvent, '2026-06-17');
    assert.equal(future.success, false);
    assert.equal(future.code, ERROR_CODES.DATE_IN_FUTURE);
  });

  it('recomputes FIFO purchase_price after sales, aligns inventory valuation, applies discounts in trends/performance, and merges renamed fish', async () => {
    await unlockInventory();

    const supId = (await ipc.invoke('add-supplier', senderEvent, { name: 'Coastal Supply' })).data
      .id;
    const fishId = (await ipc.invoke('add-fish', senderEvent, { name: 'Rahu' })).data.id;

    // Two FIFO batches: 10kg @ 500 and 10kg @ 700 (WAC = 600)
    await ipc.invoke('restock-fish', senderEvent, fishId, 10, 500, supId, 'rst-fifo-001');
    await ipc.invoke('restock-fish', senderEvent, fishId, 10, 700, supId, 'rst-fifo-002');

    // Sell 10kg @ 800 with 200 discount -> consumes batch 1 (@500); remaining is 10kg @ 700 = 7000
    const sale1 = await ipc.invoke('record-transaction', senderEvent, {
      items: [{ fish_id: fishId, quantity: 10, selling_price: 800 }],
      isOnlinePayment: false,
      discount: 200,
      requestId: 'sale-fifo-001'
    });
    assert.equal(sale1.success, true);
    dbMod
      .getDb()
      .prepare('UPDATE invoices SET created_at = ? WHERE id = ?')
      .run('2026-06-16 08:00:00', sale1.data.invoiceId);

    const fishRow = dbMod
      .getDb()
      .prepare('SELECT quantity, purchase_price FROM fish_inventory WHERE id = ?')
      .get(fishId);
    assert.equal(fishRow.quantity, 10);
    assert.equal(fishRow.purchase_price, 700);

    const saleRow = dbMod
      .getDb()
      .prepare('SELECT purchase_price FROM sales WHERE invoice_id = ?')
      .get(sale1.data.invoiceId);
    assert.equal(saleRow.purchase_price, 500);

    // Dashboard, Inventory list, and Inventory Report all agree on FIFO value (7000)
    const dash = (await ipc.invoke('get-dashboard-stats', senderEvent)).data;
    const invRep = (await ipc.invoke('get-inventory-report', senderEvent)).data;
    assert.equal(dash.inventoryValue, 7000);
    assert.equal(invRep.totalValue, 7000);
    assert.equal(invRep.items[0].item_value, 7000);

    // Next restock of 10kg @ 700 keeps WAC at exact 700 (no drift)
    const r3 = await ipc.invoke(
      'restock-fish',
      senderEvent,
      fishId,
      10,
      700,
      supId,
      'rst-fifo-003'
    );
    assert.equal(r3.success, true);
    assert.equal(r3.data.newPurchasePrice, 700);

    // Sales trends and product performance summary reflect post-discount invoice totals (7800 / 2800)
    const trends = (await ipc.invoke('get-sales-trends', senderEvent, '30')).data;
    assert.equal(trends.currentPeriod.revenue, 7800);
    assert.equal(trends.currentPeriod.profit, 2800);
    assert.equal(trends.dailyTrends[0].revenue, 7800);
    assert.equal(trends.dailyTrends[0].profit, 2800);
    assert.equal(trends.weeklyTrends[0].revenue, 7800);
    assert.equal(trends.weeklyTrends[0].profit, 2800);

    const perf1 = (await ipc.invoke('get-product-performance', senderEvent, 'all')).data;
    assert.equal(perf1.summary.total_revenue, 7800);
    assert.equal(perf1.summary.total_profit, 2800);
    assert.equal(perf1.products[0].total_revenue, 7800);
    assert.equal(perf1.products[0].total_profit, 2800);
    assert.equal(trends.topProducts[0].revenue, 7800);

    // Rename fish and sell again -> merged into a single row under the updated name
    await ipc.invoke('update-fish', senderEvent, fishId, { name: 'Rahu Fresh' });
    await ipc.invoke('record-transaction', senderEvent, {
      items: [{ fish_id: fishId, quantity: 2, selling_price: 900 }],
      isOnlinePayment: false,
      discount: 0,
      requestId: 'sale-fifo-002'
    });

    const perf2 = (await ipc.invoke('get-product-performance', senderEvent, 'all')).data;
    assert.equal(perf2.summary.unique_products_sold, 1);
    assert.equal(perf2.products.length, 1);
    assert.equal(perf2.products[0].fish_id, fishId);
    assert.equal(perf2.products[0].fish_name, 'Rahu Fresh');
    assert.equal(perf2.products[0].total_quantity_sold, 12);
  });

  it('allocates multi-product discounts down to the paisa in reports, rankings, and CSV', async () => {
    await unlockInventory();
    const supplier = await ipc.invoke('add-supplier', senderEvent, { name: 'Coastal Supply' });
    const fish = [];
    for (const name of ['Rohu', 'Surmai']) {
      const added = await ipc.invoke('add-fish', senderEvent, { name });
      fish.push(added.data.id);
      assert.equal(
        (await ipc.invoke('restock-fish', senderEvent, added.data.id, 1, 500, supplier.data.id))
          .success,
        true
      );
    }
    const sale = await ipc.invoke('record-transaction', senderEvent, {
      items: fish.map((fish_id) => ({ fish_id, quantity: 1, selling_price: 1000 })),
      discount: 0.01
    });
    assert.equal(sale.success, true);
    dbMod
      .getDb()
      .prepare('UPDATE invoices SET created_at = ? WHERE id = ?')
      .run('2026-06-16 08:00:00', sale.data.invoiceId);

    const report = await ipc.invoke('get-product-performance', senderEvent, 'week');
    assert.equal(report.success, true);
    assert.equal(report.data.summary.total_revenue, 1999.99);
    assert.equal(report.data.summary.total_profit, 999.99);
    assert.deepEqual(
      report.data.products.map(({ fish_name, total_revenue, total_profit }) => [
        fish_name,
        total_revenue,
        total_profit
      ]),
      [
        ['Surmai', 1000, 500],
        ['Rohu', 999.99, 499.99]
      ]
    );
    const trends = await ipc.invoke('get-sales-trends', senderEvent, '7');
    assert.deepEqual(
      trends.data.topProducts.map(({ fish_name, revenue }) => [fish_name, revenue]),
      [
        ['Surmai', 1000],
        ['Rohu', 999.99]
      ]
    );
    const exported = await ipc.invoke('export-csv', senderEvent, 'performance', null, 'week');
    assert.equal(exported.success, true);
    assert.match(fs.readFileSync(exportTargetPath, 'utf8'), /"Rohu",1,999\.99,499\.99,/);

    // Old versions could store invoice amounts with fractions of a paisa.
    const db = dbMod.getDb();
    const insertInvoice = db.prepare(
      `INSERT INTO invoices (invoice_number, total_amount, total_profit, discount, created_at)
       VALUES (?, 99.004, 19.004, 1, '2026-06-16 08:00:01')`
    );
    const insertLine = db.prepare(
      `INSERT INTO sales (invoice_id, fish_id, fish_name, quantity, unit_price,
                          purchase_price, total_amount, profit)
       VALUES (?, ?, 'Rohu', 1, 100.004, 80, 100.004, 20.004)`
    );
    for (const number of ['Legacy-1', 'Legacy-2']) {
      insertLine.run(insertInvoice.run(number).lastInsertRowid, fish[0]);
    }
    const withLegacy = (await ipc.invoke('get-product-performance', senderEvent, 'week')).data;
    assert.equal(withLegacy.summary.total_revenue, 2197.99);
    assert.equal(withLegacy.summary.total_profit, 1037.99);
    const rohu = withLegacy.products.find(({ fish_id }) => fish_id === fish[0]);
    assert.equal(rohu.total_revenue, 1197.99);
    assert.equal(rohu.total_profit, 537.99);
  });

  it('preserves the value and original cost of legacy stock across restocks and sales', async () => {
    await unlockInventory();
    const db = dbMod.getDb();
    const { lastInsertRowid: fishId } = db
      .prepare(
        "INSERT INTO fish_inventory (name, quantity, purchase_price) VALUES ('Legacy Rohu', 10, 500)"
      )
      .run();
    const supplier = await ipc.invoke('add-supplier', senderEvent, { name: 'Coastal Supply' });

    async function assertInventoryValue(value) {
      const dashboard = await ipc.invoke('get-dashboard-stats', senderEvent);
      const inventory = await ipc.invoke('get-all-fish', senderEvent);
      const search = await ipc.invoke('search-fish', senderEvent, 'Legacy');
      const report = await ipc.invoke('get-inventory-report', senderEvent);
      assert.equal(dashboard.data.inventoryValue, value);
      assert.equal(inventory.data.totalValue, value);
      assert.equal(inventory.data.items[0].fifo_value, value);
      assert.equal(search.data.totalValue, value);
      assert.equal(search.data.items[0].fifo_value, value);
      assert.equal(report.data.totalValue, value);
      assert.equal(report.data.items[0].item_value, value);
    }

    await assertInventoryValue(5000);
    const restock = await ipc.invoke(
      'restock-fish',
      senderEvent,
      fishId,
      10,
      700,
      supplier.data.id
    );
    assert.equal(restock.success, true);
    assert.equal(restock.data.newPurchasePrice, 600);
    await assertInventoryValue(12000);
    const exported = await ipc.invoke('export-csv', senderEvent, 'inventory');
    assert.equal(exported.success, true);
    assert.match(fs.readFileSync(exportTargetPath, 'utf8'), /"Legacy Rohu",20,"kg",600,12000,/);

    dbMod.closeDatabase();
    await dbMod.initializeDatabase(dbPath);
    await assertInventoryValue(12000);

    const trackedSale = await ipc.invoke('record-transaction', senderEvent, {
      items: [{ fish_id: fishId, quantity: 10, selling_price: 900 }]
    });
    assert.equal(trackedSale.success, true);
    await assertInventoryValue(5000);
    const legacySale = await ipc.invoke('record-transaction', senderEvent, {
      items: [{ fish_id: fishId, quantity: 10, selling_price: 900 }]
    });
    assert.equal(legacySale.success, true);
    const line = dbMod
      .getDb()
      .prepare('SELECT purchase_price, profit FROM sales WHERE invoice_id = ?')
      .get(legacySale.data.invoiceId);
    assert.equal(line.purchase_price, 500);
    assert.equal(line.profit, 4000);
    await assertInventoryValue(0);
  });

  it('conserves fractional FIFO cost and exports line cost and receipt weight', async () => {
    await unlockInventory();
    const db = dbMod.getDb();
    const supplier = await ipc.invoke('add-supplier', senderEvent, { name: 'Coastal Supply' });
    const split = await ipc.invoke('add-fish', senderEvent, { name: 'Split Rohu' });
    const mixed = await ipc.invoke('add-fish', senderEvent, { name: 'Mixed Rohu' });

    async function restock(id, quantity, unitPrice) {
      const result = await ipc.invoke(
        'restock-fish',
        senderEvent,
        id,
        quantity,
        unitPrice,
        supplier.data.id
      );
      assert.equal(result.success, true);
    }

    async function sell(id, quantity) {
      const result = await ipc.invoke('record-transaction', senderEvent, {
        items: [{ fish_id: id, quantity, selling_price: 800 }]
      });
      assert.equal(result.success, true);
      return result.data.invoiceId;
    }

    await restock(split.data.id, 1, 599.99);
    await sell(split.data.id, 0.5);
    assert.equal((await ipc.invoke('get-inventory-report', senderEvent)).data.totalValue, 300);
    await sell(split.data.id, 0.5);
    const splitCost = db
      .prepare('SELECT ROUND(SUM(total_amount - profit), 2) as cost FROM sales WHERE fish_id = ?')
      .get(split.data.id);
    assert.equal(splitCost.cost, 599.99);

    await restock(mixed.data.id, 99.975, 500);
    await restock(mixed.data.id, 0.025, 520);
    const mixedInvoiceId = await sell(mixed.data.id, 100);
    db.prepare('UPDATE invoices SET created_at = ? WHERE id = ?').run(
      '2026-06-16 08:00:00',
      mixedInvoiceId
    );
    for (const [type, date, filter] of [
      ['daily', '2026-06-16'],
      ['lifetime', null, 'all'],
      ['lifetime', null, 'week']
    ]) {
      const exported = await ipc.invoke('export-csv', senderEvent, type, date, filter);
      assert.equal(exported.success, true);
      const csv = fs.readFileSync(exportTargetPath, 'utf8');
      assert.match(csv, /"Discount","Line Cost"/);
      assert.match(
        csv,
        /"Mixed Rohu",100,800,80000,29999\.5,500\.01,80000,29999\.5,"No",0,50000\.5/
      );
    }

    await restock(split.data.id, 1, 500);
    const receiptInvoiceId = await sell(split.data.id, 0.125);
    const invoice = db.prepare('SELECT * FROM invoices WHERE id = ?').get(receiptInvoiceId);
    const items = db.prepare('SELECT * FROM sales WHERE invoice_id = ?').all(receiptInvoiceId);
    assert.match(
      generateReceiptHtml(invoice, items),
      /<td>0\.125<\/td>\s*<td>800<\/td>\s*<td>100<\/td>/
    );
  });

  it('returns consistent threshold-based stock_status in get-all-fish and search-fish matching get-inventory-report', async () => {
    await unlockInventory();
    const supplier = await ipc.invoke('add-supplier', senderEvent, { name: 'Status Supplier' });

    const cases = [
      { name: 'Zero Fish', qty: 0, expected: 'out_of_stock' },
      { name: 'Crit Fish', qty: 5, expected: 'critical' },
      { name: 'Low Fish', qty: 10, expected: 'low' },
      { name: 'Adequate Fish', qty: 25, expected: 'adequate' },
      { name: 'Good Fish', qty: 50, expected: 'good' }
    ];

    for (const c of cases) {
      const added = await ipc.invoke('add-fish', senderEvent, { name: c.name });
      assert.equal(added.success, true);
      if (c.qty > 0) {
        const restocked = await ipc.invoke(
          'restock-fish',
          senderEvent,
          added.data.id,
          c.qty,
          400,
          supplier.data.id
        );
        assert.equal(restocked.success, true);
      }
    }

    const allFish = await ipc.invoke('get-all-fish', senderEvent, 1, 50);
    const report = await ipc.invoke('get-inventory-report', senderEvent);
    assert.equal(allFish.success, true);
    assert.equal(report.success, true);

    for (const c of cases) {
      const fromList = allFish.data.items.find((i) => i.name === c.name);
      const fromReport = report.data.items.find((i) => i.name === c.name);
      assert.equal(fromList.stock_status, c.expected);
      assert.equal(fromList.stock_status, fromReport.stock_status);

      const searched = await ipc.invoke('search-fish', senderEvent, c.name, 1, 50);
      assert.equal(searched.success, true);
      assert.equal(searched.data.items[0].stock_status, c.expected);
    }
  });
});

describe('Backup-verified legacy DB migrations & maintenance-mode safety', () => {
  let tmpDir;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'safish-mig-'));
    logger._resetLoggerForTesting(path.join(tmpDir, 'mig.log'));
  });

  afterEach(() => {
    dbMod.closeDatabase();
    logger._resetLoggerForTesting(null);
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('upgrades an existing v3 database without changing its stock balances or prices', async () => {
    const dbPath = path.join(tmpDir, 'v3.db');
    const oldDb = new Database(dbPath);
    oldDb.exec(`
      CREATE TABLE fish_inventory (
        id INTEGER PRIMARY KEY, name TEXT NOT NULL UNIQUE, purchase_price REAL, quantity REAL,
        unit_type TEXT, created_at DATETIME, updated_at DATETIME
      );
      INSERT INTO fish_inventory (id, name, purchase_price, quantity, unit_type)
      VALUES (1, 'Legacy Rohu', 500, 10, 'kg');
      PRAGMA user_version = 3;
    `);
    oldDb.close();

    const health = await dbMod.initializeDatabase(dbPath);
    assert.equal(health.schemaVersion, 4);
    assert.ok(health.backupCreated && fs.existsSync(health.backupCreated));
    const row = dbMod
      .getDb()
      .prepare('SELECT quantity, purchase_price, legacy_purchase_price FROM fish_inventory')
      .get();
    assert.deepEqual(row, { quantity: 10, purchase_price: 500, legacy_purchase_price: null });
  });

  it('backs up legacy v0 DB, adds suppliers.updated_at, normalizes valid phones, preserves invalid phones, and nulls orphan supplier_id', async () => {
    const legacyDbPath = path.join(tmpDir, 'legacy.db');
    const raw = new Database(legacyDbPath);
    raw.pragma('foreign_keys = OFF');
    raw.exec(`
      CREATE TABLE fish_inventory (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL UNIQUE,
        purchase_price REAL DEFAULT 0,
        quantity REAL DEFAULT 0,
        unit_type TEXT DEFAULT 'kg',
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
      );
      CREATE TABLE suppliers (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL,
        mobile TEXT,
        shop_name TEXT,
        address TEXT,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP
      );
      CREATE TABLE restock_history (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        supplier_id INTEGER,
        fish_id INTEGER NOT NULL,
        fish_name TEXT NOT NULL,
        quantity REAL NOT NULL,
        remaining_quantity REAL NOT NULL,
        purchase_price REAL NOT NULL,
        total_amount REAL NOT NULL,
        restock_date DATETIME DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (supplier_id) REFERENCES suppliers(id) ON DELETE SET NULL,
        FOREIGN KEY (fish_id) REFERENCES fish_inventory(id)
      );
      INSERT INTO fish_inventory (id, name, purchase_price, quantity) VALUES (1, 'Rohu', 500, 10);
      INSERT INTO suppliers (id, name, mobile) VALUES (1, 'Good Phone', '0300-5123456');
      INSERT INTO suppliers (id, name, mobile) VALUES (2, 'Legacy Text', 'call-office-ext-9');
      INSERT INTO restock_history (supplier_id, fish_id, fish_name, quantity, remaining_quantity, purchase_price, total_amount)
        VALUES (999, 1, 'Rohu', 10, 10, 500, 5000);
    `);
    raw.close();

    const health = await dbMod.initializeDatabase(legacyDbPath);
    assert.equal(health.foreignKeysEnabled, true);
    assert.equal(health.integrityOk, true);
    assert.equal(health.schemaVersion, 4);
    assert.equal(health.unresolvedForeignKeyIssues.length, 0);
    assert.equal(dbMod.isMaintenanceMode(), false);
    assert.ok(health.backupCreated && fs.existsSync(health.backupCreated));
    assert.equal(health.legacyUnparseablePhones.length, 1);

    // Pre-migration backup must reflect the unmodified v0 schema (before createBaseSchema/migrations)
    const backupConn = new Database(health.backupCreated, { readonly: true });
    try {
      const backupHasIdempotency = backupConn
        .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='idempotency_keys'")
        .get();
      assert.equal(backupHasIdempotency, undefined);
    } finally {
      backupConn.close();
    }

    const db = dbMod.getDb();
    assert.equal(
      db.prepare('SELECT mobile FROM suppliers WHERE id = 1').get().mobile,
      '03005123456'
    );
    assert.equal(
      db.prepare('SELECT mobile FROM suppliers WHERE id = 2').get().mobile,
      'call-office-ext-9'
    );
    assert.equal(
      db.prepare('SELECT supplier_id FROM restock_history WHERE id = 1').get().supplier_id,
      null
    );
    assert.ok(db.prepare('SELECT updated_at FROM suppliers WHERE id = 1').get().updated_at);
  });

  it('enters maintenance read-only mode instead of deleting historical records when unresolvable FK orphans exist', async () => {
    const badDbPath = path.join(tmpDir, 'orphan.db');
    const raw = new Database(badDbPath);
    raw.pragma('foreign_keys = OFF');
    raw.exec(`
      CREATE TABLE fish_inventory (id INTEGER PRIMARY KEY, name TEXT NOT NULL UNIQUE, purchase_price REAL DEFAULT 0, quantity REAL DEFAULT 0, unit_type TEXT DEFAULT 'kg', created_at DATETIME DEFAULT CURRENT_TIMESTAMP, updated_at DATETIME DEFAULT CURRENT_TIMESTAMP);
      CREATE TABLE suppliers (id INTEGER PRIMARY KEY, name TEXT NOT NULL, mobile TEXT, shop_name TEXT, address TEXT, created_at DATETIME DEFAULT CURRENT_TIMESTAMP, updated_at DATETIME DEFAULT CURRENT_TIMESTAMP);
      CREATE TABLE invoices (id INTEGER PRIMARY KEY, invoice_number TEXT NOT NULL UNIQUE, total_amount REAL NOT NULL, total_profit REAL NOT NULL, is_online_payment INTEGER DEFAULT 0, discount REAL DEFAULT 0, created_at DATETIME DEFAULT CURRENT_TIMESTAMP);
      CREATE TABLE sales (id INTEGER PRIMARY KEY, invoice_id INTEGER NOT NULL, fish_id INTEGER NOT NULL, fish_name TEXT NOT NULL, quantity REAL NOT NULL, unit_price REAL NOT NULL, purchase_price REAL NOT NULL, total_amount REAL NOT NULL, profit REAL NOT NULL, FOREIGN KEY (invoice_id) REFERENCES invoices(id) ON DELETE CASCADE, FOREIGN KEY (fish_id) REFERENCES fish_inventory(id));
      INSERT INTO invoices (id, invoice_number, total_amount, total_profit) VALUES (1, 'INV-OLD-1', 500, 100);
      INSERT INTO sales (invoice_id, fish_id, fish_name, quantity, unit_price, purchase_price, total_amount, profit) VALUES (1, 777, 'Deleted Fish', 1, 500, 400, 500, 100);
    `);
    raw.close();

    const health = await dbMod.initializeDatabase(badDbPath);
    assert.equal(dbMod.isMaintenanceMode(), true);
    assert.equal(health.unresolvedForeignKeyIssues.length, 1);
    // Historical sale record preserved untouched!
    assert.equal(dbMod.getDb().prepare('SELECT COUNT(*) c FROM sales').get().c, 1);
  });
});
