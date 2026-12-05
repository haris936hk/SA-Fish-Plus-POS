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
const { registerReceiptHandlers } = require('../src/main/receipt-printing');
const {
  createInventoryAuthManager,
  DEFAULT_KDF,
  CREDENTIAL_VERSION
} = require('../src/main/inventory-auth');
const { createFileAccessManager } = require('../src/main/file-access');
const { ERROR_CODES, getBusinessDateString } = require('../src/shared/validation/index.mjs');
const { mapInternalError } = require('../src/main/ipc-security');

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

function snapshotFinancials(db) {
  return {
    fish: db
      .prepare(
        'SELECT id, name, quantity, purchase_price, unit_type FROM fish_inventory ORDER BY id'
      )
      .all(),
    fifoTotals: db
      .prepare(
        `SELECT fish_id,
                ROUND(SUM(quantity), 6) as total_restocked,
                ROUND(SUM(remaining_quantity), 6) as total_remaining,
                ROUND(SUM(total_amount), 2) as total_cost
         FROM restock_history
         GROUP BY fish_id
         ORDER BY fish_id`
      )
      .all(),
    invoiceSummary: db
      .prepare(
        `SELECT COUNT(*) as cnt,
                ROUND(COALESCE(SUM(total_amount), 0), 2) as sum_total,
                ROUND(COALESCE(SUM(total_profit), 0), 2) as sum_profit,
                ROUND(COALESCE(SUM(COALESCE(discount, 0)), 0), 2) as sum_discount
         FROM invoices`
      )
      .get(),
    salesSummary: db
      .prepare(
        `SELECT COUNT(*) as cnt,
                ROUND(COALESCE(SUM(quantity), 0), 6) as sum_qty,
                ROUND(COALESCE(SUM(total_amount), 0), 2) as sum_total,
                ROUND(COALESCE(SUM(profit), 0), 2) as sum_profit
         FROM sales`
      )
      .get(),
    supplierAttribution: db
      .prepare(
        `SELECT supplier_id, COUNT(*) as cnt, ROUND(SUM(total_amount), 2) as total_spent
         FROM restock_history
         GROUP BY supplier_id
         ORDER BY supplier_id`
      )
      .all()
  };
}

describe('Phase 6: OWASP scrypt KDF, transparent credential rehashing & bounded concurrency', () => {
  let tmpDir;
  let storePath;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'safish-kdf-'));
    storePath = path.join(tmpDir, 'inventory-auth.json');
    logger._resetLoggerForTesting(path.join(tmpDir, 'kdf.log'));
  });

  afterEach(() => {
    logger._resetLoggerForTesting(null);
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('uses OWASP-recommended scrypt defaults (N=32768, r=8, p=3, explicit maxmem)', () => {
    assert.equal(DEFAULT_KDF.algorithm, 'scrypt');
    assert.equal(DEFAULT_KDF.N, 32768);
    assert.equal(DEFAULT_KDF.r, 8);
    assert.equal(DEFAULT_KDF.p, 3);
    assert.equal(DEFAULT_KDF.keylen, 64);
    assert.ok(DEFAULT_KDF.maxmem >= 256 * 1024 * 1024);
  });

  it('transparently upgrades weaker v1 PIN credentials on verify while preserving recovery key verification', async () => {
    // 1. Create a v1 credential using older weaker KDF (N=16384, r=8, p=1)
    const legacyAuth = createInventoryAuthManager({
      getStorePath: () => storePath,
      kdf: { algorithm: 'scrypt', N: 16384, r: 8, p: 1, keylen: 64 }
    });
    const setup = await legacyAuth.setupPin(1, { pin: '482917', confirmPin: '482917' });
    assert.equal(setup.success, true);
    const recoveryKey = setup.data.recoveryKey;

    // Rewrite store to exact v1 shape (top-level kdf only, no per-secret kdf)
    const disk = JSON.parse(fs.readFileSync(storePath, 'utf8'));
    const v1Record = {
      version: 1,
      kdf: { algorithm: 'scrypt', N: 16384, r: 8, p: 1, keylen: 64 },
      pin: { salt: disk.pin.salt, hash: disk.pin.hash },
      recovery: { salt: disk.recovery.salt, hash: disk.recovery.hash },
      rateLimit: disk.rateLimit,
      updatedAt: disk.updatedAt
    };
    fs.writeFileSync(storePath, JSON.stringify(v1Record, null, 2), 'utf8');

    // 2. Load upgraded manager targeting OWASP N=32768, r=8, p=3 (actual OWASP default!)
    const upgradedAuth = createInventoryAuthManager({
      getStorePath: () => storePath,
      kdf: DEFAULT_KDF
    });
    const ver = await upgradedAuth.verifyPin(1, '482917');
    assert.equal(ver.success, true);

    // Confirm PIN was rehashed to v2 + OWASP KDF while recovery retained its original v1 KDF
    const afterVerify = JSON.parse(fs.readFileSync(storePath, 'utf8'));
    assert.equal(afterVerify.version, CREDENTIAL_VERSION);
    assert.equal(afterVerify.pin.kdf.N, 32768);
    assert.equal(afterVerify.pin.kdf.p, 3);
    assert.equal(afterVerify.recovery.kdf.N, 16384);
    assert.equal(afterVerify.recovery.kdf.p, 1);

    // 3. Recovery key from v1 STILL works after PIN rehash!
    const rec = await upgradedAuth.recoverPin(1, {
      recoveryKey,
      newPin: '739104',
      confirmPin: '739104'
    });
    assert.equal(rec.success, true);
    const afterRecover = JSON.parse(fs.readFileSync(storePath, 'utf8'));
    assert.equal(afterRecover.recovery.kdf.N, 32768);
    assert.equal(afterRecover.recovery.kdf.p, 3);
  });

  it('bounds concurrent authentication queue depth to prevent resource exhaustion', async () => {
    const auth = createInventoryAuthManager({
      getStorePath: () => storePath,
      kdf: { algorithm: 'scrypt', N: 16384, r: 8, p: 1, keylen: 64 },
      maxQueueDepth: 2
    });
    await auth.setupPin(1, { pin: '482917', confirmPin: '482917' });
    auth.invalidateAllSessions();

    const results = await Promise.all([
      auth.verifyPin(1, '482917'),
      auth.verifyPin(1, '482917'),
      auth.verifyPin(1, '482917'),
      auth.verifyPin(1, '482917')
    ]);
    assert.equal(
      results.some((r) => !r.success && r.code === ERROR_CODES.PIN_RATE_LIMITED),
      true
    );
  });
});

describe('Phase 6: Deep DB financial reconciliation, repeated startup & backup failure safety', () => {
  let tmpDir;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'safish-recon-'));
    logger._resetLoggerForTesting(path.join(tmpDir, 'recon.log'));
  });

  afterEach(() => {
    dbMod.closeDatabase();
    logger._resetLoggerForTesting(null);
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('reconciles every pre- vs post-migration financial total and quantity on an isolated copy of fish.db', async () => {
    const sourceDb = path.join(__dirname, '../database/fish.db');
    const copyPath = path.join(tmpDir, 'fish-copy.db');
    fs.copyFileSync(sourceDb, copyPath);

    // Pre-migration exact financial snapshot
    const preConn = new Database(copyPath, { readonly: true });
    const pre = snapshotFinancials(preConn);
    preConn.close();

    // Run full versioned migration on isolated copy
    const health1 = await dbMod.initializeDatabase(copyPath);
    assert.equal(health1.foreignKeysEnabled, true);
    assert.equal(health1.integrityOk, true);
    assert.equal(health1.schemaVersion, 3);
    assert.equal(health1.unresolvedForeignKeyIssues.length, 0);
    assert.ok(health1.backupCreated && fs.existsSync(health1.backupCreated));
    assert.equal(dbMod.isMaintenanceMode(), false);

    // Post-migration exact financial snapshot — MUST match 100% value-for-value
    const post = snapshotFinancials(dbMod.getDb());
    assert.deepEqual(post.fish, pre.fish);
    assert.deepEqual(post.fifoTotals, pre.fifoTotals);
    assert.deepEqual(post.invoiceSummary, pre.invoiceSummary);
    assert.deepEqual(post.salesSummary, pre.salesSummary);
    assert.deepEqual(post.supplierAttribution, pre.supplierAttribution);

    // Verify FIFO invariant: SUM(remaining_quantity) === fish_inventory.quantity for all fish
    const fifoDrift = dbMod
      .getDb()
      .prepare(
        `SELECT f.id, f.quantity, COALESCE(SUM(r.remaining_quantity), 0) as fifo_rem
         FROM fish_inventory f
         LEFT JOIN restock_history r ON r.fish_id = f.id
         GROUP BY f.id
         HAVING ABS(f.quantity - fifo_rem) > 0.0001`
      )
      .all();
    assert.deepEqual(fifoDrift, []);

    // Repeated startup idempotency: closing & re-initializing creates NO second backup and keeps identical data
    dbMod.closeDatabase();
    const health2 = await dbMod.initializeDatabase(copyPath);
    assert.equal(health2.backupCreated, null);
    assert.equal(health2.schemaVersion, 3);
    assert.deepEqual(snapshotFinancials(dbMod.getDb()), post);
  });

  it('aborts migration cleanly and leaves DB untouched when pre-migration backup cannot be written', async () => {
    const roDir = path.join(tmpDir, 'readonly-dir');
    fs.mkdirSync(roDir);
    const dbFile = path.join(roDir, 'legacy.db');
    const raw = new Database(dbFile);
    raw.exec(
      'CREATE TABLE suppliers (id INTEGER PRIMARY KEY, name TEXT NOT NULL, mobile TEXT, shop_name TEXT, address TEXT, created_at DATETIME DEFAULT CURRENT_TIMESTAMP);'
    );
    raw.close();

    // Make parent directory read-only so pre-migration backup file creation fails
    fs.chmodSync(roDir, 0o555);
    try {
      await assert.rejects(() => dbMod.initializeDatabase(dbFile));
      // Failed init must close DB cleanly so getDb() throws instead of returning half-migrated handle
      assert.throws(() => dbMod.getDb(), /Database not initialized/);
    } finally {
      fs.chmodSync(roDir, 0o755);
    }

    // Verify original legacy DB remains at user_version 0 untouched
    const check = new Database(dbFile, { readonly: true });
    assert.equal(check.pragma('user_version', { simple: true }), 0);
    check.close();
  });
});

describe('Phase 6: Multi-item rollback, indirect exposure, concurrency, reports & receipt IPC coverage', () => {
  let tmpDir;
  let dbPath;
  let cfgPath;
  let authPath;
  let ipc;
  let auth;
  let fileAccess;
  let nowMs;
  let openPathReturn;
  let saveDialogResult;
  const senderEvent = {
    sender: {
      id: 77,
      getPrintersAsync: async () => [{ name: 'XP-80', displayName: 'Thermal 80mm' }]
    }
  };

  beforeEach(async () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'safish-p6-'));
    dbPath = path.join(tmpDir, 'fish.db');
    cfgPath = path.join(tmpDir, 'config.json');
    authPath = path.join(tmpDir, 'inventory-auth.json');
    nowMs = Date.now();
    openPathReturn = '';
    saveDialogResult = { canceled: false, filePath: path.join(tmpDir, 'out.csv') };

    logger._resetLoggerForTesting(path.join(tmpDir, 'p6.log'));
    configMod._setConfigPathForTesting(cfgPath);
    configMod.loadConfig();

    auth = createInventoryAuthManager({
      getStorePath: () => authPath,
      now: () => nowMs,
      kdf: { algorithm: 'scrypt', N: 16384, r: 8, p: 1, keylen: 64 },
      idleTimeoutMs: 60_000,
      absoluteLifetimeMs: 300_000
    });
    fileAccess = createFileAccessManager();
    ipc = createMockIpcMain();

    await dbMod.initializeDatabase(dbPath);
    registerIpcHandlers({
      ipcMain: ipc,
      dialog: { showSaveDialog: async () => saveDialogResult },
      app: { getPath: () => tmpDir },
      shell: { openPath: async () => openPathReturn },
      authManager: auth,
      fileAccessManager: fileAccess,
      verifySender: false,
      skipReceiptHandlers: true,
      now: () => new Date(nowMs)
    });
    registerReceiptHandlers({ ipcMain: ipc, verifySender: false });
  });

  afterEach(() => {
    dbMod.closeDatabase();
    configMod._setConfigPathForTesting(null);
    logger._resetLoggerForTesting(null);
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('rolls back ALL item stock and FIFO deductions when a later item in a multi-item sale fails', async () => {
    await ipc.invoke('inventory-pin-setup', senderEvent, { pin: '482917', confirmPin: '482917' });
    const supId = (await ipc.invoke('add-supplier', senderEvent, { name: 'Sup A' })).data.id;
    const fishA = (await ipc.invoke('add-fish', senderEvent, { name: 'Rohu' })).data.id;
    const fishB = (await ipc.invoke('add-fish', senderEvent, { name: 'Surmai' })).data.id;

    await ipc.invoke('restock-fish', senderEvent, fishA, 10, 500, supId, 'rst-a-0001');
    await ipc.invoke('restock-fish', senderEvent, fishB, 2, 1200, supId, 'rst-b-0001');

    // fishA has plenty (10kg), fishB asks for 5kg (> 2kg) -> MUST roll back fishA completely!
    const failRes = await ipc.invoke('record-transaction', senderEvent, {
      items: [
        { fish_id: fishA, quantity: 4, selling_price: 700 },
        { fish_id: fishB, quantity: 5, selling_price: 1500 }
      ],
      isOnlinePayment: false,
      discount: 0,
      requestId: 'sale-partial-fail-01'
    });
    assert.equal(failRes.success, false);
    assert.equal(failRes.code, ERROR_CODES.INSUFFICIENT_STOCK);

    // Verify fishA stock AND FIFO remaining_quantity are 100% untouched!
    assert.equal(
      dbMod.getDb().prepare('SELECT quantity FROM fish_inventory WHERE id = ?').get(fishA).quantity,
      10
    );
    assert.equal(
      dbMod
        .getDb()
        .prepare('SELECT remaining_quantity FROM restock_history WHERE fish_id = ?')
        .get(fishA).remaining_quantity,
      10
    );
    assert.equal(dbMod.getDb().prepare('SELECT COUNT(*) c FROM invoices').get().c, 0);
  });

  it('hides supplier wholesale spend totals from unauthorized callers and enforces expired session mid-workflow', async () => {
    await ipc.invoke('inventory-pin-setup', senderEvent, { pin: '482917', confirmPin: '482917' });
    const supId = (await ipc.invoke('add-supplier', senderEvent, { name: 'Wholesale Co' })).data.id;
    const fishId = (await ipc.invoke('add-fish', senderEvent, { name: 'Pomfret' })).data.id;
    await ipc.invoke('restock-fish', senderEvent, fishId, 5, 2000, supId, 'rst-wh-001');

    // Authorized caller sees total_spent = 10000
    const authedList = await ipc.invoke('get-suppliers', senderEvent);
    assert.equal(authedList.data[0].total_spent, 10000);
    assert.equal(authedList.data[0].total_restocks, 1);

    // Lock Inventory -> unauthorized caller gets contact fields only, NO wholesale spend!
    await ipc.invoke('inventory-pin-lock', senderEvent);
    const publicList = await ipc.invoke('get-suppliers', senderEvent);
    assert.equal(publicList.success, true);
    assert.equal(publicList.data[0].name, 'Wholesale Co');
    assert.equal(publicList.data[0].total_spent, null);
    assert.equal(publicList.data[0].total_restocks, null);

    // Re-unlock, then let idle session expire -> write rejected with SESSION_EXPIRED
    await ipc.invoke('inventory-pin-verify', senderEvent, '482917');
    nowMs += 65_000;
    const expiredWrite = await ipc.invoke('add-fish', senderEvent, { name: 'Expired Fish' });
    assert.equal(expiredWrite.success, false);
    assert.equal(expiredWrite.code, ERROR_CODES.SESSION_EXPIRED);
    assert.equal(
      dbMod
        .getDb()
        .prepare("SELECT COUNT(*) c FROM fish_inventory WHERE name = 'Expired Fish'")
        .get().c,
      0
    );
  });

  it('handles concurrent sales without overselling and covers all report, export, config & receipt endpoints', async () => {
    await ipc.invoke('inventory-pin-setup', senderEvent, { pin: '482917', confirmPin: '482917' });
    const supId = (await ipc.invoke('add-supplier', senderEvent, { name: 'Sea Co' })).data.id;
    const fishId = (await ipc.invoke('add-fish', senderEvent, { name: 'Mori' })).data.id;
    const unusedFishId = (await ipc.invoke('add-fish', senderEvent, { name: 'Unused' })).data.id;
    const unusedSupId = (await ipc.invoke('add-supplier', senderEvent, { name: 'Unused Sup' })).data
      .id;

    await ipc.invoke('restock-fish', senderEvent, fishId, 5, 400, supId, 'rst-conc-1');

    // Concurrent sales each requesting 4kg when only 5kg exists -> exactly 1 succeeds, 1 fails
    const [r1, r2] = await Promise.all([
      ipc.invoke('record-transaction', senderEvent, {
        items: [{ fish_id: fishId, quantity: 4, selling_price: 600 }],
        isOnlinePayment: false,
        discount: 0,
        requestId: 'conc-sale-001'
      }),
      ipc.invoke('record-transaction', senderEvent, {
        items: [{ fish_id: fishId, quantity: 4, selling_price: 600 }],
        isOnlinePayment: false,
        discount: 0,
        requestId: 'conc-sale-002'
      })
    ]);
    assert.equal([r1.success, r2.success].filter(Boolean).length, 1);
    assert.equal(
      dbMod.getDb().prepare('SELECT quantity FROM fish_inventory WHERE id = ?').get(fishId)
        .quantity,
      1
    );

    // Exercise all dashboard, sales, report, analytics, delete, update, export & receipt handlers
    assert.equal((await ipc.invoke('get-low-stock-items', senderEvent)).success, true);
    assert.equal((await ipc.invoke('get-recent-activity', senderEvent)).success, true);
    assert.equal((await ipc.invoke('get-today-sales', senderEvent)).data.sales.length, 1);
    assert.equal((await ipc.invoke('check-stock', senderEvent, fishId)).data.quantity, 1);
    assert.equal(
      (await ipc.invoke('check-stock', senderEvent, 9999)).code,
      ERROR_CODES.FISH_NOT_FOUND
    );
    assert.equal(
      (await ipc.invoke('update-fish', senderEvent, fishId, { name: 'Mori Fresh' })).success,
      true
    );
    assert.equal(
      (await ipc.invoke('delete-fish', senderEvent, fishId)).code,
      ERROR_CODES.FISH_HAS_SALES
    );
    assert.equal((await ipc.invoke('delete-fish', senderEvent, unusedFishId)).success, true);
    assert.equal(
      (await ipc.invoke('delete-supplier', senderEvent, supId)).code,
      ERROR_CODES.SUPPLIER_HAS_RESTOCKS
    );
    assert.equal((await ipc.invoke('delete-supplier', senderEvent, unusedSupId)).success, true);

    for (const f of ['all', 'week', 'month', 'year']) {
      assert.equal((await ipc.invoke('get-sales-report', senderEvent, f)).success, true);
      assert.equal((await ipc.invoke('get-supplier-report', senderEvent, f)).success, true);
      assert.equal((await ipc.invoke('get-product-performance', senderEvent, f)).success, true);
    }
    for (const p of ['7', '30', '90', '365']) {
      assert.equal((await ipc.invoke('get-sales-trends', senderEvent, p)).success, true);
    }

    // Export all types + OS openPath error + canceled dialog
    const todayStr = getBusinessDateString(new Date(nowMs));
    for (const [type, dt, flt] of [
      ['daily', todayStr, null],
      ['supplier', null, 'week'],
      ['lifetime', null, 'month'],
      ['performance', null, 'year']
    ]) {
      const exp = await ipc.invoke('export-csv', senderEvent, type, dt, flt);
      assert.equal(exp.success, true, `export ${type} failed`);
    }
    const lastExp = await ipc.invoke('export-csv', senderEvent, 'inventory', null, null);
    openPathReturn = 'Access denied by OS';
    const openFail = await ipc.invoke('open-file', senderEvent, lastExp.data.exportId);
    assert.equal(openFail.success, false);
    assert.equal(openFail.code, ERROR_CODES.FILE_OPEN_FAILED);

    saveDialogResult = { canceled: true, filePath: '' };
    const canceled = await ipc.invoke('export-csv', senderEvent, 'inventory', null, null);
    assert.equal(canceled.code, ERROR_CODES.EXPORT_CANCELLED);

    // Receipt handlers validation & printer checks
    const printers = await ipc.invoke('get-receipt-printers', senderEvent);
    assert.equal(printers.success, true);
    assert.equal(
      (
        await ipc.invoke('save-receipt-printer', senderEvent, {
          deviceName: 'XP-80',
          paperWidth: 80,
          printableWidth: 70
        })
      ).success,
      true
    );
    assert.equal(
      (
        await ipc.invoke('save-receipt-printer', senderEvent, {
          deviceName: 'MissingPrinter',
          paperWidth: 80,
          printableWidth: 70
        })
      ).code,
      'printerUnavailable'
    );
    assert.equal(
      (
        await ipc.invoke('save-receipt-printer', senderEvent, {
          deviceName: 'XP-80',
          paperWidth: 80,
          printableWidth: 999
        })
      ).code,
      'invalidSettings'
    );
    assert.equal((await ipc.invoke('print-receipt', senderEvent, -1)).code, 'receiptNotFound');
    assert.equal((await ipc.invoke('print-receipt', senderEvent, 99999)).code, 'receiptNotFound');
    assert.equal((await ipc.invoke('save-receipt-pdf', senderEvent, 0)).code, 'receiptNotFound');

    // Verify internal SQL/OS errors are redacted without leaking sensitive strings
    const sqlErr = Object.assign(new Error('SQLITE_ERROR: no such table /var/secret/fish.db'), {
      code: 'SQLITE_ERROR'
    });
    const mappedSql = mapInternalError(sqlErr, 'test sql error');
    assert.equal(mappedSql.code, ERROR_CODES.DATABASE_ERROR);
    assert.equal(mappedSql.error.includes('/var/secret'), false);
    assert.equal(mappedSql.error.includes('SQLITE'), false);

    const genericErr = mapInternalError(new Error('EACCES: /root/private'), 'test generic');
    assert.equal(genericErr.code, ERROR_CODES.INTERNAL_ERROR);
    assert.equal(genericErr.error.includes('/root/private'), false);
  });

  it('preserves last valid config when disk write fails during updateConfigSafe', () => {
    const validBefore = configMod.getConfig();
    const roSub = path.join(tmpDir, 'ro-cfg');
    fs.mkdirSync(roSub);
    const roCfg = path.join(roSub, 'config.json');
    fs.writeFileSync(roCfg, JSON.stringify(validBefore, null, 2), 'utf8');
    configMod._setConfigPathForTesting(roCfg);
    configMod.loadConfig();

    fs.chmodSync(roSub, 0o555);
    try {
      const fail = configMod.updateConfigSafe(
        { shop: { name: 'Should Not Persist' } },
        { rendererEditableOnly: true }
      );
      assert.equal(fail.success, false);
      assert.equal(fail.code, ERROR_CODES.CONFIG_SAVE_FAILED);
      assert.equal(configMod.getConfig().shop.name, validBefore.shop.name);
    } finally {
      fs.chmodSync(roSub, 0o755);
    }
  });
});
