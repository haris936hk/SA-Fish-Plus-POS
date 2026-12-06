// Hardened IPC handlers for SA Fish Plus POS
// Enforces centralized validation, fixed-point precision, idempotency, Asia/Karachi timezone,
// authorization matrix, CSV/SQL sanitization, and safe error redaction.

const crypto = require('node:crypto');
const path = require('node:path');
const fs = require('node:fs');
const { Worker } = require('node:worker_threads');
const { getDb, isMaintenanceMode, logActivityToDb } = require('./database');
const { logInfo, logError, logInventory, logSale } = require('./logger');
const { getPublicConfig, updateConfigSafe, getStockThresholds } = require('./config');
const { registerReceiptHandlers } = require('./receipt-printing');
const defaultAuth = require('./inventory-auth');
const defaultFileAccess = require('./file-access');
const { registerSecureHandle, setDatabaseMaintenanceChecker } = require('./ipc-security');
const {
  ERROR_CODES,
  ERROR_CATEGORIES,
  RESOURCE_LIMITS,
  createFailure,
  validateFishData,
  validateSupplierData,
  validateRestockData,
  validateTransactionData,
  validateId,
  validatePagination,
  validateSearchQuery,
  validateReportFilter,
  validateTrendsPeriod,
  validateDailyReportDate,
  validateExportCsvArgs,
  escapeSqlLike,
  normalizeCanonicalNameKey,
  toPaisa,
  fromPaisa,
  toQuantityUnits,
  fromQuantityUnits,
  getUnitQuantitySpec,
  multiplyUnitsByPaisa,
  calculateWeightedAverageCostPaisa,
  getBusinessDateString,
  getBusinessDateCompact,
  getBusinessDayUtcRange,
  getFilterUtcRange,
  getRollingPeriodUtcRange,
  getPreviousRollingPeriodUtcRange
} = require('./validation');

const stmtCache = new Map();
let cachedDbRef = null;

function getStmt(key, sql) {
  const db = getDb();
  if (db !== cachedDbRef) {
    stmtCache.clear();
    cachedDbRef = db;
  }
  if (!stmtCache.has(key)) {
    stmtCache.set(key, db.prepare(sql));
  }
  return stmtCache.get(key);
}

function hashCanonicalPayload(obj) {
  return crypto.createHash('sha256').update(JSON.stringify(obj)).digest('hex');
}

class AbortTransaction extends Error {
  constructor(response) {
    super(response?.error || 'Transaction aborted');
    this.response = response;
  }
}

function runAtomicResult(db, fn) {
  const tx = db.transaction(fn);
  try {
    return tx();
  } catch (err) {
    if (err instanceof AbortTransaction) {
      return err.response;
    }
    throw err;
  }
}

function generateInvoiceNumber(db, now = new Date()) {
  const datePrefix = getBusinessDateCompact(now);
  const prefix = `INV-${datePrefix}-`;
  const lastInvoice = db
    .prepare(
      `SELECT invoice_number
       FROM invoices
       WHERE invoice_number LIKE ? ESCAPE '\\'
       ORDER BY id DESC LIMIT 1`
    )
    .get(`${escapeSqlLike(prefix)}%`);

  let sequence = 1;
  if (lastInvoice && lastInvoice.invoice_number) {
    const lastSequenceStr = lastInvoice.invoice_number.split('-').pop();
    const lastSequence = parseInt(lastSequenceStr, 10);
    if (Number.isSafeInteger(lastSequence) && lastSequence > 0) {
      sequence = lastSequence + 1;
    }
  }

  return `${prefix}${String(sequence).padStart(4, '0')}`;
}

function findDuplicateFishByCanonicalName(db, canonicalKey, excludeId = null) {
  const rows = excludeId
    ? db.prepare('SELECT id, name FROM fish_inventory WHERE id != ?').all(excludeId)
    : db.prepare('SELECT id, name FROM fish_inventory').all();
  return rows.find((row) => normalizeCanonicalNameKey(row.name) === canonicalKey) || null;
}

const EXPORT_NUMERIC_COLUMNS = Object.freeze({
  daily: [
    'Qty (KG)',
    'Unit Price',
    'Line Total',
    'Line Profit',
    'Cost Price',
    'Invoice Total',
    'Invoice Profit',
    'Discount'
  ],
  inventory: ['Quantity', 'Purchase Price', 'Stock Value'],
  supplier: ['Quantity (KG)', 'Unit Price', 'Total Amount'],
  lifetime: [
    'Qty (KG)',
    'Unit Price',
    'Line Total',
    'Line Profit',
    'Cost Price',
    'Invoice Total',
    'Invoice Profit',
    'Discount'
  ],
  performance: [
    'Total Qty Sold',
    'Total Revenue',
    'Total Profit',
    'Transactions',
    'Avg Qty/Sale',
    'Avg Unit Price'
  ]
});

function runCsvWorker(data, numericColumns) {
  return new Promise((resolve) => {
    const workerPath = path.join(__dirname, 'workers', 'export-worker.js');
    const worker = new Worker(workerPath);
    let settled = false;

    const finish = (result) => {
      if (settled) return;
      settled = true;
      try {
        worker.terminate();
      } catch {
        // Ignore terminate error
      }
      resolve(result);
    };

    worker.on('message', (result) => finish(result));
    worker.on('error', (error) => {
      logError('CSV export worker error', error);
      finish({ success: false, error: 'Export worker failed' });
    });
    worker.postMessage({ data, numericColumns });
  });
}

function registerIpcHandlers(deps = {}) {
  const electron =
    deps.ipcMain && deps.dialog && deps.app && deps.shell ? null : require('electron');
  const ipcMain = deps.ipcMain || electron.ipcMain;
  const dialog = deps.dialog || electron.dialog;
  const app = deps.app || electron.app;
  const shell = deps.shell || electron.shell;
  const auth = deps.authManager || defaultAuth;
  const fileAccess = deps.fileAccessManager || defaultFileAccess;
  const verifySender = deps.verifySender !== false;
  const nowFn = deps.now || (() => new Date());

  setDatabaseMaintenanceChecker(isMaintenanceMode);

  const authChecker = (senderId) => auth.requireAuthorized(senderId);
  const handle = (channel, opts, fn) =>
    registerSecureHandle(ipcMain, channel, { verifySender, authChecker, ...opts }, fn);

  // ==================== INVENTORY AUTH HANDLERS ====================

  handle('inventory-auth-status', { requireAuth: false }, (event) => {
    return auth.getAuthStatus(event?.sender?.id ?? null);
  });

  handle('inventory-pin-setup', { requireAuth: false }, async (event, payload) => {
    return auth.setupPin(event?.sender?.id ?? null, payload);
  });

  handle('inventory-pin-verify', { requireAuth: false }, async (event, pin) => {
    return auth.verifyPin(event?.sender?.id ?? null, pin);
  });

  handle('inventory-pin-change', { requireAuth: true }, async (event, payload) => {
    return auth.changePin(event?.sender?.id ?? null, payload);
  });

  handle('inventory-pin-recover', { requireAuth: false }, async (event, payload) => {
    return auth.recoverPin(event?.sender?.id ?? null, payload);
  });

  handle('inventory-pin-lock', { requireAuth: false }, (event) => {
    auth.invalidateSession(event?.sender?.id ?? null);
    return { success: true };
  });

  // ==================== UTILITY HANDLERS ====================

  handle('open-file', { requireAuth: false }, async (event, fileRef) => {
    const senderId = event?.sender?.id ?? null;
    const resolved = fileAccess.resolveAuthorizedFile(fileRef, { senderId });
    if (!resolved.success) return resolved;

    const openErr = await shell.openPath(resolved.data.canonicalPath);
    if (typeof openErr === 'string' && openErr.length > 0) {
      logError('shell.openPath returned OS error', { openErr });
      return createFailure(ERROR_CODES.FILE_OPEN_FAILED, {
        category: ERROR_CATEGORIES.OPERATIONAL
      });
    }
    return { success: true };
  });

  // ==================== CONFIG HANDLERS ====================

  handle('get-config', { requireAuth: false }, () => {
    return { success: true, data: getPublicConfig() };
  });

  handle('update-config', { requireAuth: true }, (_, newConfig) => {
    return updateConfigSafe(newConfig, { rendererEditableOnly: true });
  });

  // ==================== DASHBOARD HANDLERS ====================

  handle('get-dashboard-stats', { requireAuth: false }, () => {
    const fishCount = getStmt(
      'dashboard_fish_count',
      'SELECT COUNT(*) as count FROM fish_inventory'
    ).get();

    const inventoryValue = getStmt(
      'dashboard_inv_value',
      `SELECT COALESCE(SUM(remaining_quantity * purchase_price), 0) as value
       FROM restock_history`
    ).get();

    const todayStr = getBusinessDateString(nowFn());
    const { startUtc, endUtc } = getBusinessDayUtcRange(todayStr);

    const todayTotals = getStmt(
      'dashboard_today_totals',
      `SELECT COALESCE(SUM(total_amount), 0) as revenue, COUNT(*) as count
       FROM invoices
       WHERE created_at >= ? AND created_at < ?`
    ).get(startUtc, endUtc);

    return {
      success: true,
      data: {
        fishTypeCount: fishCount.count,
        inventoryValue: fromPaisa(toPaisa(inventoryValue.value)),
        todayRevenue: fromPaisa(toPaisa(todayTotals.revenue)),
        todayTransactions: todayTotals.count
      }
    };
  });

  handle('get-recent-activity', { requireAuth: false }, () => {
    const activities = getStmt(
      'recent_activity',
      `SELECT * FROM activity_log
       ORDER BY created_at DESC, id DESC
       LIMIT 20`
    ).all();
    return { success: true, data: activities };
  });

  handle('get-low-stock-items', { requireAuth: false }, () => {
    const thresholds = getStockThresholds();
    const items = getDb()
      .prepare(
        `SELECT id, name, ROUND(quantity, 3) as quantity, unit_type,
                CASE
                  WHEN quantity <= ? THEN 'critical'
                  WHEN quantity <= ? THEN 'warning'
                  ELSE 'ok'
                END as alert_level
         FROM fish_inventory
         WHERE quantity <= ?
         ORDER BY quantity ASC, id ASC`
      )
      .all(thresholds.criticalThreshold, thresholds.warningThreshold, thresholds.warningThreshold);
    return { success: true, data: items, thresholds };
  });

  // ==================== INVENTORY HANDLERS (PROTECTED) ====================

  handle('get-all-fish', { requireAuth: true }, (_, page, pageSize) => {
    const pg = validatePagination(page, pageSize);
    if (!pg.success) return pg;

    const db = getDb();
    const offset = (pg.data.page - 1) * pg.data.pageSize;

    const items = db
      .prepare(
        `SELECT fi.*, ROUND(fi.quantity, 3) as quantity,
                COALESCE(rv.fifo_value, 0) as fifo_value
         FROM fish_inventory fi
         LEFT JOIN (
           SELECT fish_id, SUM(remaining_quantity * purchase_price) as fifo_value
           FROM restock_history
           GROUP BY fish_id
         ) rv ON rv.fish_id = fi.id
         ORDER BY fi.name ASC, fi.id ASC
         LIMIT ? OFFSET ?`
      )
      .all(pg.data.pageSize, offset);

    const totalCount = db.prepare('SELECT COUNT(*) as count FROM fish_inventory').get();
    const totalValue = db
      .prepare(
        `SELECT COALESCE(SUM(remaining_quantity * purchase_price), 0) as value
         FROM restock_history`
      )
      .get();

    return {
      success: true,
      data: {
        items,
        pagination: {
          page: pg.data.page,
          pageSize: pg.data.pageSize,
          totalItems: totalCount.count,
          totalPages: Math.ceil(totalCount.count / pg.data.pageSize)
        },
        totalValue: fromPaisa(toPaisa(totalValue.value))
      }
    };
  });

  handle('search-fish', { requireAuth: true }, (_, query, page, pageSize) => {
    const qRes = validateSearchQuery(query);
    if (!qRes.success) return qRes;
    const pg = validatePagination(page, pageSize);
    if (!pg.success) return pg;

    const db = getDb();
    const offset = (pg.data.page - 1) * pg.data.pageSize;
    const searchPattern = `%${escapeSqlLike(qRes.data)}%`;

    const items = db
      .prepare(
        `SELECT fi.*, ROUND(fi.quantity, 3) as quantity,
                COALESCE(rv.fifo_value, 0) as fifo_value
         FROM fish_inventory fi
         LEFT JOIN (
           SELECT fish_id, SUM(remaining_quantity * purchase_price) as fifo_value
           FROM restock_history
           GROUP BY fish_id
         ) rv ON rv.fish_id = fi.id
         WHERE fi.name LIKE ? ESCAPE '\\' COLLATE NOCASE
         ORDER BY fi.name ASC, fi.id ASC
         LIMIT ? OFFSET ?`
      )
      .all(searchPattern, pg.data.pageSize, offset);

    const totalCount = db
      .prepare(
        `SELECT COUNT(*) as count FROM fish_inventory
         WHERE name LIKE ? ESCAPE '\\' COLLATE NOCASE`
      )
      .get(searchPattern);

    const totalValue = db
      .prepare(
        `SELECT COALESCE(SUM(r.remaining_quantity * r.purchase_price), 0) as value
         FROM restock_history r
         JOIN fish_inventory f ON r.fish_id = f.id
         WHERE f.name LIKE ? ESCAPE '\\' COLLATE NOCASE`
      )
      .get(searchPattern);

    return {
      success: true,
      data: {
        items,
        pagination: {
          page: pg.data.page,
          pageSize: pg.data.pageSize,
          totalItems: totalCount.count,
          totalPages: Math.ceil(totalCount.count / pg.data.pageSize)
        },
        totalValue: fromPaisa(toPaisa(totalValue.value))
      }
    };
  });

  handle('add-fish', { requireAuth: true, isWrite: true }, (_, fishData) => {
    const validated = validateFishData(fishData);
    if (!validated.success) return validated;

    const db = getDb();
    const { name, canonicalNameKey } = validated.data;

    const tx = db.transaction(() => {
      const dup = findDuplicateFishByCanonicalName(db, canonicalNameKey);
      if (dup) {
        return createFailure(ERROR_CODES.DUPLICATE_FISH_NAME, {
          category: ERROR_CATEGORIES.BUSINESS,
          fieldErrors: {
            name: {
              code: ERROR_CODES.DUPLICATE_FISH_NAME,
              error: 'A fish with this name already exists.'
            }
          }
        });
      }

      const result = db
        .prepare(
          `INSERT INTO fish_inventory (name, quantity, unit_type, purchase_price)
           VALUES (?, 0, 'kg', 0)`
        )
        .run(name);

      return { success: true, data: { id: Number(result.lastInsertRowid) } };
    });

    const outcome = tx();
    if (!outcome.success) return outcome;

    try {
      logInventory('ADD', { id: outcome.data.id, name });
      logActivityToDb(
        'ADD_FISH',
        JSON.stringify({ key: 'activity.addFish', params: { name } }),
        'fish',
        outcome.data.id
      );
    } catch (postErr) {
      logError('Post-commit logging failed for add-fish', postErr);
    }

    return outcome;
  });

  handle('update-fish', { requireAuth: true, isWrite: true }, (_, id, fishData) => {
    const idRes = validateId(id, 'Fish ID');
    if (!idRes.success) return idRes;
    const validated = validateFishData(fishData);
    if (!validated.success) return validated;

    const db = getDb();
    const fishId = idRes.data;
    const { name, canonicalNameKey } = validated.data;

    const tx = db.transaction(() => {
      const existingFish = db.prepare('SELECT id FROM fish_inventory WHERE id = ?').get(fishId);
      if (!existingFish) {
        return createFailure(ERROR_CODES.FISH_NOT_FOUND, { category: ERROR_CATEGORIES.BUSINESS });
      }
      const dup = findDuplicateFishByCanonicalName(db, canonicalNameKey, fishId);
      if (dup) {
        return createFailure(ERROR_CODES.DUPLICATE_FISH_NAME, {
          category: ERROR_CATEGORIES.BUSINESS,
          fieldErrors: {
            name: {
              code: ERROR_CODES.DUPLICATE_FISH_NAME,
              error: 'A fish with this name already exists.'
            }
          }
        });
      }

      db.prepare(
        `UPDATE fish_inventory
         SET name = ?, updated_at = CURRENT_TIMESTAMP
         WHERE id = ?`
      ).run(name, fishId);

      return { success: true };
    });

    const outcome = tx();
    if (!outcome.success) return outcome;

    try {
      logInventory('UPDATE', { id: fishId, name });
      logActivityToDb(
        'UPDATE_FISH',
        JSON.stringify({ key: 'activity.updateFish', params: { name } }),
        'fish',
        fishId
      );
    } catch (postErr) {
      logError('Post-commit logging failed for update-fish', postErr);
    }

    return outcome;
  });

  handle(
    'restock-fish',
    { requireAuth: true, isWrite: true },
    (_, id, amount, purchasePrice, supplierId, requestId) => {
      const db = getDb();
      // Read fish unit_type first for unit-aware precision validation (still re-checked inside txn)
      const idPre = validateId(id, 'Fish ID');
      const preFish = idPre.success
        ? db.prepare('SELECT unit_type FROM fish_inventory WHERE id = ?').get(idPre.data)
        : null;

      const validated = validateRestockData(
        { fishId: id, supplierId, amount, purchasePrice, requestId },
        { unitType: preFish?.unit_type || 'kg' }
      );
      if (!validated.success) return validated;

      const v = validated.data;
      const payloadHash = v.requestId
        ? hashCanonicalPayload({
            fishId: v.fishId,
            supplierId: v.supplierId,
            amountUnits: v.amountUnits,
            purchasePricePaisa: v.purchasePricePaisa
          })
        : null;

      const tx = db.transaction(() => {
        // 1. Idempotency check inside transaction
        if (v.requestId) {
          const existingKey = db
            .prepare(
              'SELECT payload_hash, response_json FROM idempotency_keys WHERE operation = ? AND request_key = ?'
            )
            .get('restock-fish', v.requestId);
          if (existingKey) {
            if (existingKey.payload_hash !== payloadHash) {
              return createFailure(ERROR_CODES.IDEMPOTENCY_CONFLICT, {
                category: ERROR_CATEGORIES.VALIDATION
              });
            }
            return { ...JSON.parse(existingKey.response_json), _replayed: true };
          }
        }

        // 2. Authoritative existence checks inside transaction
        const fish = db.prepare('SELECT * FROM fish_inventory WHERE id = ?').get(v.fishId);
        if (!fish) {
          return createFailure(ERROR_CODES.FISH_NOT_FOUND, { category: ERROR_CATEGORIES.BUSINESS });
        }

        // Re-validate unit-specific precision against authoritative fish.unit_type
        const unitCheck = validateRestockData(
          {
            fishId: v.fishId,
            supplierId: v.supplierId,
            amount: v.amount,
            purchasePrice: v.purchasePrice,
            requestId: v.requestId
          },
          { unitType: fish.unit_type || 'kg' }
        );
        if (!unitCheck.success) return unitCheck;

        const supplier = db
          .prepare('SELECT id, name FROM suppliers WHERE id = ?')
          .get(v.supplierId);
        if (!supplier) {
          return createFailure(ERROR_CODES.SUPPLIER_NOT_FOUND, {
            category: ERROR_CATEGORIES.BUSINESS,
            fieldErrors: {
              supplierId: {
                code: ERROR_CODES.SUPPLIER_NOT_FOUND,
                error: 'Selected supplier was not found.'
              }
            }
          });
        }

        const unitType = fish.unit_type || 'kg';
        const existingUnits = toQuantityUnits(fish.quantity, unitType);
        const existingPricePaisa = toPaisa(fish.purchase_price);
        const newUnits = existingUnits + v.amountUnits;
        const newQuantity = fromQuantityUnits(newUnits, unitType);

        // Compute WAC from authoritative remaining FIFO batches (falling back to fish.purchase_price
        // only for any legacy stock not backed by restock_history rows) so prior sales never drift cost.
        const remainingBatches = db
          .prepare(
            `SELECT remaining_quantity, purchase_price
             FROM restock_history
             WHERE fish_id = ? AND remaining_quantity > 0`
          )
          .all(v.fishId);
        let trackedUnits = 0n;
        let trackedNumerator = 0n;
        for (const batch of remainingBatches) {
          const bUnits = BigInt(toQuantityUnits(batch.remaining_quantity, unitType));
          if (bUnits > 0n) {
            trackedUnits += bUnits;
            trackedNumerator += bUnits * BigInt(toPaisa(batch.purchase_price));
          }
        }
        let newWacPaisa;
        if (trackedUnits > 0n) {
          const untrackedUnits =
            BigInt(existingUnits) > trackedUnits ? BigInt(existingUnits) - trackedUnits : 0n;
          const totalNumerator =
            trackedNumerator +
            untrackedUnits * BigInt(existingPricePaisa) +
            BigInt(v.amountUnits) * BigInt(v.purchasePricePaisa);
          const totalDenom = BigInt(newUnits);
          newWacPaisa =
            totalDenom > 0n ? Number((totalNumerator * 2n + totalDenom) / (totalDenom * 2n)) : 0;
        } else {
          newWacPaisa = calculateWeightedAverageCostPaisa(
            existingUnits,
            existingPricePaisa,
            v.amountUnits,
            v.purchasePricePaisa
          );
        }
        const newPurchasePrice = fromPaisa(newWacPaisa);
        const batchTotalAmount = fromPaisa(v.totalPaisa);

        db.prepare(
          `UPDATE fish_inventory
           SET quantity = ?, purchase_price = ?, updated_at = CURRENT_TIMESTAMP
           WHERE id = ?`
        ).run(newQuantity, newPurchasePrice, v.fishId);

        const historyRes = db
          .prepare(
            `INSERT INTO restock_history (supplier_id, fish_id, fish_name, quantity, remaining_quantity, purchase_price, total_amount)
             VALUES (?, ?, ?, ?, ?, ?, ?)`
          )
          .run(
            v.supplierId,
            v.fishId,
            fish.name,
            v.amount,
            v.amount,
            v.purchasePrice,
            batchTotalAmount
          );

        const response = {
          success: true,
          data: {
            restockId: Number(historyRes.lastInsertRowid),
            newQuantity,
            newPurchasePrice
          }
        };

        if (v.requestId) {
          db.prepare(
            `INSERT INTO idempotency_keys (operation, request_key, payload_hash, response_json)
             VALUES (?, ?, ?, ?)`
          ).run('restock-fish', v.requestId, payloadHash, JSON.stringify(response));
        }

        return { ...response, _meta: { fishName: fish.name } };
      });

      const outcome = tx();
      if (!outcome.success) return outcome;

      if (!outcome._replayed) {
        try {
          const fishName = outcome._meta?.fishName || '';
          logInventory('RESTOCK', {
            id: v.fishId,
            name: fishName,
            added: v.amount,
            newQuantity: outcome.data.newQuantity,
            newPurchasePrice: outcome.data.newPurchasePrice
          });
          const formattedAmount =
            v.amount % 1 === 0 ? v.amount.toFixed(0) : Number(v.amount.toFixed(3)).toString();
          logActivityToDb(
            'RESTOCK',
            JSON.stringify({
              key: 'activity.restockLog',
              params: { quantity: formattedAmount, name: fishName, price: v.purchasePrice }
            }),
            'fish',
            v.fishId
          );
        } catch (postErr) {
          logError('Post-commit logging failed for restock-fish', postErr);
        }
      }

      return { success: true, data: outcome.data };
    }
  );

  handle('delete-fish', { requireAuth: true, isWrite: true }, (_, id) => {
    const idRes = validateId(id, 'Fish ID');
    if (!idRes.success) return idRes;

    const db = getDb();
    const fishId = idRes.data;

    const tx = db.transaction(() => {
      const fish = db.prepare('SELECT id, name FROM fish_inventory WHERE id = ?').get(fishId);
      if (!fish) {
        return createFailure(ERROR_CODES.FISH_NOT_FOUND, { category: ERROR_CATEGORIES.BUSINESS });
      }

      const salesCount = db
        .prepare('SELECT COUNT(*) as count FROM sales WHERE fish_id = ?')
        .get(fishId);
      if (salesCount.count > 0) {
        return createFailure(ERROR_CODES.FISH_HAS_SALES, { category: ERROR_CATEGORIES.BUSINESS });
      }

      const restockCount = db
        .prepare('SELECT COUNT(*) as count FROM restock_history WHERE fish_id = ?')
        .get(fishId);
      if (restockCount.count > 0) {
        return createFailure(ERROR_CODES.FISH_HAS_RESTOCKS, {
          category: ERROR_CATEGORIES.BUSINESS
        });
      }

      db.prepare('DELETE FROM fish_inventory WHERE id = ?').run(fishId);
      return { success: true, _name: fish.name };
    });

    const outcome = tx();
    if (!outcome.success) return outcome;

    try {
      logInventory('DELETE', { id: fishId, name: outcome._name });
      logActivityToDb(
        'DELETE_FISH',
        JSON.stringify({ key: 'activity.deleteFish', params: { name: outcome._name } }),
        'fish',
        fishId
      );
    } catch (postErr) {
      logError('Post-commit logging failed for delete-fish', postErr);
    }

    return { success: true };
  });

  // ==================== SUPPLIER HANDLERS ====================

  handle('get-suppliers', { requireAuth: false }, (event) => {
    const db = getDb();
    const senderId = event?.sender?.id ?? null;
    const isAuthed = authChecker(senderId).success;

    if (isAuthed) {
      const suppliers = db
        .prepare(
          `SELECT s.id, s.name, s.mobile, s.shop_name, s.address, s.created_at, s.updated_at,
                  COUNT(rh.id) as total_restocks,
                  COALESCE(SUM(rh.total_amount), 0) as total_spent,
                  MAX(rh.restock_date) as last_restock_date
           FROM suppliers s
           LEFT JOIN restock_history rh ON s.id = rh.supplier_id
           GROUP BY s.id
           ORDER BY s.name ASC, s.id ASC`
        )
        .all();
      return { success: true, data: suppliers };
    }

    // Unauthenticated callers receive contact directory fields only (no wholesale spend totals)
    const suppliers = db
      .prepare(
        `SELECT s.id, s.name, s.mobile, s.shop_name, s.address
         FROM suppliers s
         ORDER BY s.name ASC, s.id ASC`
      )
      .all()
      .map((row) => ({
        ...row,
        total_restocks: null,
        total_spent: null,
        last_restock_date: null
      }));
    return { success: true, data: suppliers };
  });

  handle('add-supplier', { requireAuth: true, isWrite: true }, (_, data) => {
    const validated = validateSupplierData(data);
    if (!validated.success) return validated;

    const db = getDb();
    const s = validated.data;
    const result = db
      .prepare(
        `INSERT INTO suppliers (name, mobile, shop_name, address, updated_at)
         VALUES (?, ?, ?, ?, CURRENT_TIMESTAMP)`
      )
      .run(s.name, s.mobile, s.shop_name, s.address);

    const supplierId = Number(result.lastInsertRowid);
    try {
      logActivityToDb(
        'ADD_SUPPLIER',
        JSON.stringify({ key: 'activity.addSupplier', params: { name: s.name } }),
        'supplier',
        supplierId
      );
    } catch (postErr) {
      logError('Post-commit logging failed for add-supplier', postErr);
    }

    return { success: true, data: { id: supplierId } };
  });

  handle('update-supplier', { requireAuth: true, isWrite: true }, (_, id, data) => {
    const idRes = validateId(id, 'Supplier ID');
    if (!idRes.success) return idRes;
    const validated = validateSupplierData(data);
    if (!validated.success) return validated;

    const db = getDb();
    const supplierId = idRes.data;
    const s = validated.data;

    const existing = db.prepare('SELECT id FROM suppliers WHERE id = ?').get(supplierId);
    if (!existing) {
      return createFailure(ERROR_CODES.SUPPLIER_NOT_FOUND, {
        category: ERROR_CATEGORIES.BUSINESS
      });
    }

    db.prepare(
      `UPDATE suppliers
       SET name = ?, mobile = ?, shop_name = ?, address = ?, updated_at = CURRENT_TIMESTAMP
       WHERE id = ?`
    ).run(s.name, s.mobile, s.shop_name, s.address, supplierId);

    try {
      logActivityToDb(
        'UPDATE_SUPPLIER',
        JSON.stringify({ key: 'activity.updateSupplier', params: { name: s.name } }),
        'supplier',
        supplierId
      );
    } catch (postErr) {
      logError('Post-commit logging failed for update-supplier', postErr);
    }

    return { success: true };
  });

  handle('delete-supplier', { requireAuth: true, isWrite: true }, (_, id) => {
    const idRes = validateId(id, 'Supplier ID');
    if (!idRes.success) return idRes;

    const db = getDb();
    const supplierId = idRes.data;

    const tx = db.transaction(() => {
      const supplier = db.prepare('SELECT id, name FROM suppliers WHERE id = ?').get(supplierId);
      if (!supplier) {
        return createFailure(ERROR_CODES.SUPPLIER_NOT_FOUND, {
          category: ERROR_CATEGORIES.BUSINESS
        });
      }

      const restockCount = db
        .prepare('SELECT COUNT(*) as count FROM restock_history WHERE supplier_id = ?')
        .get(supplierId);
      if (restockCount.count > 0) {
        return createFailure(ERROR_CODES.SUPPLIER_HAS_RESTOCKS, {
          category: ERROR_CATEGORIES.BUSINESS
        });
      }

      db.prepare('DELETE FROM suppliers WHERE id = ?').run(supplierId);
      return { success: true, _name: supplier.name };
    });

    const outcome = tx();
    if (!outcome.success) return outcome;

    try {
      logActivityToDb(
        'DELETE_SUPPLIER',
        JSON.stringify({ key: 'activity.deleteSupplier', params: { name: outcome._name } }),
        'supplier',
        supplierId
      );
    } catch (postErr) {
      logError('Post-commit logging failed for delete-supplier', postErr);
    }

    return { success: true };
  });

  // ==================== SALES HANDLERS (POS PUBLIC) ====================

  handle('get-fish-list', { requireAuth: false }, () => {
    // Minimal catalog fields required for dynamic-price POS selling (strips timestamps/batch metadata)
    const items = getStmt(
      'fish_list',
      `SELECT id, name, ROUND(quantity, 3) as quantity, unit_type, purchase_price
       FROM fish_inventory
       ORDER BY name ASC, id ASC`
    ).all();
    return { success: true, data: items };
  });

  handle('check-stock', { requireAuth: false }, (_, fishId) => {
    const idRes = validateId(fishId, 'Fish ID');
    if (!idRes.success) return idRes;

    const fish = getDb()
      .prepare(
        'SELECT id, name, ROUND(quantity, 3) as quantity, unit_type FROM fish_inventory WHERE id = ?'
      )
      .get(idRes.data);
    if (!fish) {
      return createFailure(ERROR_CODES.FISH_NOT_FOUND, { category: ERROR_CATEGORIES.BUSINESS });
    }
    return { success: true, data: fish };
  });

  handle('record-transaction', { requireAuth: false, isWrite: true }, (_, data) => {
    const db = getDb();

    // Look up unit types for referenced fish IDs so precision rules match each product's unit_type
    const unitTypesByFishId = new Map();
    if (data && Array.isArray(data.items)) {
      const lookupStmt = db.prepare('SELECT id, unit_type FROM fish_inventory WHERE id = ?');
      for (const item of data.items) {
        if (item && Number.isSafeInteger(item.fish_id) && item.fish_id > 0) {
          const row = lookupStmt.get(item.fish_id);
          if (row) unitTypesByFishId.set(row.id, row.unit_type || 'kg');
        }
      }
    }

    const validated = validateTransactionData(data, { unitTypesByFishId });
    if (!validated.success) return validated;

    const v = validated.data;
    const payloadHash = v.requestId
      ? hashCanonicalPayload({
          items: v.items.map((it) => ({
            fish_id: it.fish_id,
            quantityUnits: it.quantityUnits,
            sellingPricePaisa: it.sellingPricePaisa
          })),
          isOnlinePayment: v.isOnlinePayment,
          discountPaisa: v.discountPaisa
        })
      : null;

    const outcome = runAtomicResult(db, () => {
      // 1. Idempotency enforcement inside transaction
      if (v.requestId) {
        const existingKey = db
          .prepare(
            'SELECT payload_hash, response_json FROM idempotency_keys WHERE operation = ? AND request_key = ?'
          )
          .get('record-transaction', v.requestId);
        if (existingKey) {
          if (existingKey.payload_hash !== payloadHash) {
            throw new AbortTransaction(
              createFailure(ERROR_CODES.IDEMPOTENCY_CONFLICT, {
                category: ERROR_CATEGORIES.VALIDATION
              })
            );
          }
          return { ...JSON.parse(existingKey.response_json), _replayed: true };
        }
      }

      const selectFish = db.prepare('SELECT * FROM fish_inventory WHERE id = ?');
      const selectBatches = db.prepare(
        `SELECT id, remaining_quantity, purchase_price
         FROM restock_history
         WHERE fish_id = ? AND remaining_quantity > 0
         ORDER BY restock_date ASC, id ASC`
      );
      const updateBatch = db.prepare(
        'UPDATE restock_history SET remaining_quantity = ? WHERE id = ?'
      );
      const updateFishStock = db.prepare(
        'UPDATE fish_inventory SET quantity = ?, purchase_price = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?'
      );

      // 2. Authoritative existence & stock verification for ALL items BEFORE mutating any row
      const resolvedItems = [];
      for (const item of v.items) {
        const fish = selectFish.get(item.fish_id);
        if (!fish) {
          throw new AbortTransaction(
            createFailure(ERROR_CODES.FISH_NOT_FOUND, {
              category: ERROR_CATEGORIES.BUSINESS,
              params: { id: item.fish_id }
            })
          );
        }

        const unitType = fish.unit_type || 'kg';
        const availableUnits = toQuantityUnits(fish.quantity, unitType);
        const itemQtyUnits = toQuantityUnits(item.quantity, unitType);
        if (itemQtyUnits > availableUnits) {
          throw new AbortTransaction(
            createFailure(ERROR_CODES.INSUFFICIENT_STOCK, {
              category: ERROR_CATEGORIES.BUSINESS,
              params: {
                name: fish.name,
                available: fromQuantityUnits(availableUnits, unitType)
              }
            })
          );
        }
        resolvedItems.push({ item, fish, unitType, availableUnits, itemQtyUnits });
      }

      // 3. Apply FIFO batch deductions and stock updates atomically
      let subtotalPaisa = 0;
      let totalLineProfitPaisa = 0;
      const saleItemsData = [];

      for (const { item, fish, unitType, availableUnits, itemQtyUnits } of resolvedItems) {
        let remainingToDeductUnits = itemQtyUnits;
        let exactCostPaisa = 0;
        let remainingBatchUnits = 0n;
        let remainingBatchNumerator = 0n;
        const batches = selectBatches.all(item.fish_id);

        for (const batch of batches) {
          const batchRemUnits = toQuantityUnits(batch.remaining_quantity, unitType);
          const batchPricePaisa = toPaisa(batch.purchase_price);
          let nextBatchRemUnits = batchRemUnits;
          if (remainingToDeductUnits > 0) {
            const deductUnits = Math.min(batchRemUnits, remainingToDeductUnits);
            exactCostPaisa += multiplyUnitsByPaisa(deductUnits, batchPricePaisa, unitType);
            remainingToDeductUnits -= deductUnits;
            nextBatchRemUnits = batchRemUnits - deductUnits;
            const nextBatchQty = fromQuantityUnits(nextBatchRemUnits, unitType);
            updateBatch.run(nextBatchQty, batch.id);
          }
          if (nextBatchRemUnits > 0) {
            remainingBatchUnits += BigInt(nextBatchRemUnits);
            remainingBatchNumerator += BigInt(nextBatchRemUnits) * BigInt(batchPricePaisa);
          }
        }

        const fallbackCostPaisa = toPaisa(fish.purchase_price);
        if (remainingToDeductUnits > 0) {
          exactCostPaisa += multiplyUnitsByPaisa(
            remainingToDeductUnits,
            fallbackCostPaisa,
            unitType
          );
        }

        const lineTotalPaisa = multiplyUnitsByPaisa(itemQtyUnits, item.sellingPricePaisa, unitType);
        const lineProfitPaisa = lineTotalPaisa - exactCostPaisa;
        const nextStockUnits = availableUnits - itemQtyUnits;
        const nextStockQty = fromQuantityUnits(nextStockUnits, unitType);

        // Recalculate remaining average purchase price from remaining FIFO batches
        let nextPurchasePricePaisa = 0;
        if (nextStockUnits > 0) {
          if (remainingBatchUnits > 0n) {
            const untrackedUnits =
              BigInt(nextStockUnits) > remainingBatchUnits
                ? BigInt(nextStockUnits) - remainingBatchUnits
                : 0n;
            const num = remainingBatchNumerator + untrackedUnits * BigInt(fallbackCostPaisa);
            const den = BigInt(nextStockUnits);
            nextPurchasePricePaisa = Number((num * 2n + den) / (den * 2n));
          } else {
            nextPurchasePricePaisa = fallbackCostPaisa;
          }
        }
        updateFishStock.run(nextStockQty, fromPaisa(nextPurchasePricePaisa), item.fish_id);

        // Store realized FIFO unit cost on the sale line so Cost Price reconciles with Line Profit
        const qtySpec = getUnitQuantitySpec(unitType);
        const unitCostNum = BigInt(exactCostPaisa) * BigInt(qtySpec.scale);
        const unitCostDen = BigInt(itemQtyUnits);
        const realizedUnitCostPaisa = Number((unitCostNum * 2n + unitCostDen) / (unitCostDen * 2n));

        subtotalPaisa += lineTotalPaisa;
        totalLineProfitPaisa += lineProfitPaisa;

        saleItemsData.push({
          fish_id: item.fish_id,
          fish_name: fish.name,
          quantity: item.quantity,
          unit_price: item.selling_price,
          purchase_price: fromPaisa(realizedUnitCostPaisa),
          total_amount: fromPaisa(lineTotalPaisa),
          profit: fromPaisa(lineProfitPaisa)
        });
      }

      if (v.discountPaisa > subtotalPaisa) {
        throw new AbortTransaction(
          createFailure(ERROR_CODES.DISCOUNT_EXCEEDS_SUBTOTAL, {
            category: ERROR_CATEGORIES.VALIDATION,
            params: { max: fromPaisa(subtotalPaisa) }
          })
        );
      }

      const invoiceTotalPaisa = subtotalPaisa - v.discountPaisa;
      const invoiceProfitPaisa = totalLineProfitPaisa - v.discountPaisa;
      const invoiceTotalAmount = fromPaisa(invoiceTotalPaisa);
      const invoiceTotalProfit = fromPaisa(invoiceProfitPaisa);
      const discountAmount = fromPaisa(v.discountPaisa);

      const invoiceNumber = generateInvoiceNumber(db, nowFn());
      const invoiceResult = db
        .prepare(
          `INSERT INTO invoices (invoice_number, total_amount, total_profit, is_online_payment, discount)
           VALUES (?, ?, ?, ?, ?)`
        )
        .run(
          invoiceNumber,
          invoiceTotalAmount,
          invoiceTotalProfit,
          v.isOnlinePayment ? 1 : 0,
          discountAmount
        );
      const invoiceId = Number(invoiceResult.lastInsertRowid);

      const insertSale = db.prepare(
        `INSERT INTO sales (invoice_id, fish_id, fish_name, quantity, unit_price, purchase_price, total_amount, profit)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      );
      for (const sale of saleItemsData) {
        insertSale.run(
          invoiceId,
          sale.fish_id,
          sale.fish_name,
          sale.quantity,
          sale.unit_price,
          sale.purchase_price,
          sale.total_amount,
          sale.profit
        );
      }

      const response = {
        success: true,
        data: {
          invoiceId,
          totalRecall: invoiceTotalAmount,
          invoiceNumber,
          discount: discountAmount
        }
      };

      if (v.requestId) {
        db.prepare(
          `INSERT INTO idempotency_keys (operation, request_key, payload_hash, response_json)
           VALUES (?, ?, ?, ?)`
        ).run('record-transaction', v.requestId, payloadHash, JSON.stringify(response));
      }

      return response;
    });
    if (!outcome.success) return outcome;

    // Post-commit side effects isolated so failures never fail a committed sale
    if (!outcome._replayed) {
      try {
        logActivityToDb(
          'SALE',
          JSON.stringify({
            key: 'activity.saleInvoice',
            params: { num: outcome.data.invoiceNumber, count: v.items.length }
          }),
          'invoice',
          outcome.data.invoiceId
        );
        logSale({
          invoiceNumber: outcome.data.invoiceNumber,
          itemCount: v.items.length,
          totalAmount: outcome.data.totalRecall,
          discount: outcome.data.discount
        });
      } catch (postErr) {
        logError('Post-commit logging failed for record-transaction', postErr);
      }
    }

    return { success: true, data: outcome.data };
  });

  handle('get-today-sales', { requireAuth: false }, () => {
    const todayStr = getBusinessDateString(nowFn());
    const { startUtc, endUtc } = getBusinessDayUtcRange(todayStr);
    const db = getDb();

    const sales = db
      .prepare(
        `SELECT s.*, fi.unit_type, i.invoice_number, i.created_at as sale_date
         FROM sales s
         JOIN invoices i ON s.invoice_id = i.id
         LEFT JOIN fish_inventory fi ON s.fish_id = fi.id
         WHERE i.created_at >= ? AND i.created_at < ?
         ORDER BY i.created_at DESC, s.id DESC`
      )
      .all(startUtc, endUtc);

    const totals = db
      .prepare(
        `SELECT COALESCE(SUM(total_amount), 0) as totalRevenue,
                COALESCE(SUM(total_profit), 0) as totalProfit
         FROM invoices
         WHERE created_at >= ? AND created_at < ?`
      )
      .get(startUtc, endUtc);

    return {
      success: true,
      data: {
        sales,
        totalRevenue: fromPaisa(toPaisa(totals.totalRevenue)),
        totalProfit: fromPaisa(toPaisa(totals.totalProfit))
      }
    };
  });

  // ==================== REPORTS & ANALYTICS HANDLERS ====================

  // Daily report remains accessible for POS end-of-shift checks
  handle('get-daily-report', { requireAuth: false }, (_, date) => {
    const dateRes = validateDailyReportDate(date, { now: nowFn() });
    if (!dateRes.success) return dateRes;

    const validDate = dateRes.data;
    const { startUtc, endUtc } = getBusinessDayUtcRange(validDate);
    const db = getDb();

    const summary = db
      .prepare(
        `SELECT COALESCE(SUM(total_amount), 0) as totalRevenue,
                COALESCE(SUM(total_profit), 0) as totalProfit,
                COUNT(*) as transactionCount
         FROM invoices
         WHERE created_at >= ? AND created_at < ?`
      )
      .get(startUtc, endUtc);

    const invoices = db
      .prepare(
        `SELECT id, invoice_number, created_at, total_amount, total_profit,
                is_online_payment, COALESCE(discount, 0) as discount
         FROM invoices
         WHERE created_at >= ? AND created_at < ?
         ORDER BY created_at DESC, id DESC`
      )
      .all(startUtc, endUtc);

    return {
      success: true,
      data: {
        date: validDate,
        totalRevenue: fromPaisa(toPaisa(summary.totalRevenue)),
        transactionCount: summary.transactionCount,
        totalProfit: fromPaisa(toPaisa(summary.totalProfit)),
        invoices
      }
    };
  });

  handle('get-sales-report', { requireAuth: true }, (_, filter) => {
    const filterRes = validateReportFilter(filter);
    if (!filterRes.success) return filterRes;

    const validFilter = filterRes.data;
    const range = getFilterUtcRange(validFilter, nowFn());
    const db = getDb();

    const stats = range
      ? db
          .prepare(
            `SELECT COALESCE(SUM(total_amount), 0) as totalRevenue,
                    COALESCE(SUM(total_profit), 0) as totalProfit,
                    COUNT(*) as transactionCount
             FROM invoices
             WHERE created_at >= ? AND created_at < ?`
          )
          .get(range.startUtc, range.endUtc)
      : db
          .prepare(
            `SELECT COALESCE(SUM(total_amount), 0) as totalRevenue,
                    COALESCE(SUM(total_profit), 0) as totalProfit,
                    COUNT(*) as transactionCount
             FROM invoices`
          )
          .get();

    const sales = range
      ? db
          .prepare(
            `SELECT id, invoice_number, total_amount, total_profit as profit,
                    created_at as sale_date, is_online_payment, COALESCE(discount, 0) as discount
             FROM invoices
             WHERE created_at >= ? AND created_at < ?
             ORDER BY created_at DESC, id DESC`
          )
          .all(range.startUtc, range.endUtc)
      : db
          .prepare(
            `SELECT id, invoice_number, total_amount, total_profit as profit,
                    created_at as sale_date, is_online_payment, COALESCE(discount, 0) as discount
             FROM invoices
             ORDER BY created_at DESC, id DESC`
          )
          .all();

    return {
      success: true,
      data: {
        filter: validFilter,
        totalRevenue: fromPaisa(toPaisa(stats.totalRevenue)),
        totalProfit: fromPaisa(toPaisa(stats.totalProfit)),
        transactionCount: stats.transactionCount,
        sales
      }
    };
  });

  handle('get-inventory-report', { requireAuth: true }, () => {
    const db = getDb();
    const thresholds = getStockThresholds();

    const totalValue = db
      .prepare(
        `SELECT COALESCE(SUM(
                  CASE
                    WHEN rv.fifo_qty IS NOT NULL AND rv.fifo_qty > 0
                      THEN rv.fifo_value + MAX(0, fi.quantity - rv.fifo_qty) * fi.purchase_price
                    ELSE fi.quantity * fi.purchase_price
                  END
                ), 0) as value
         FROM fish_inventory fi
         LEFT JOIN (
           SELECT fish_id,
                  SUM(remaining_quantity) as fifo_qty,
                  SUM(remaining_quantity * purchase_price) as fifo_value
           FROM restock_history
           WHERE remaining_quantity > 0
           GROUP BY fish_id
         ) rv ON rv.fish_id = fi.id`
      )
      .get();

    const totalQuantity = db
      .prepare('SELECT ROUND(COALESCE(SUM(quantity), 0), 3) as total FROM fish_inventory')
      .get();

    const items = db
      .prepare(
        `SELECT fi.*, ROUND(fi.quantity, 3) as quantity,
                CASE
                  WHEN rv.fifo_qty IS NOT NULL AND rv.fifo_qty > 0
                    THEN rv.fifo_value + MAX(0, fi.quantity - rv.fifo_qty) * fi.purchase_price
                  ELSE fi.quantity * fi.purchase_price
                END as item_value,
                CASE
                  WHEN fi.quantity = 0 THEN 'out_of_stock'
                  WHEN fi.quantity <= ? THEN 'critical'
                  WHEN fi.quantity <= ? THEN 'low'
                  WHEN fi.quantity < 50 THEN 'adequate'
                  ELSE 'good'
                END as stock_status
         FROM fish_inventory fi
         LEFT JOIN (
           SELECT fish_id,
                  SUM(remaining_quantity) as fifo_qty,
                  SUM(remaining_quantity * purchase_price) as fifo_value
           FROM restock_history
           WHERE remaining_quantity > 0
           GROUP BY fish_id
         ) rv ON rv.fish_id = fi.id
         ORDER BY fi.name ASC, fi.id ASC`
      )
      .all(thresholds.criticalThreshold, thresholds.warningThreshold);

    const lowStockItems = items.filter(
      (item) =>
        item.stock_status === 'critical' ||
        item.stock_status === 'low' ||
        item.stock_status === 'out_of_stock'
    );

    return {
      success: true,
      data: {
        totalValue: fromPaisa(toPaisa(totalValue.value)),
        totalQuantity: totalQuantity.total,
        itemCount: items.length,
        items,
        lowStockItems
      }
    };
  });

  handle('get-supplier-report', { requireAuth: true }, (_, filter) => {
    const filterRes = validateReportFilter(filter);
    if (!filterRes.success) return filterRes;

    const validFilter = filterRes.data;
    const range = getFilterUtcRange(validFilter, nowFn());
    const db = getDb();

    const stats = range
      ? db
          .prepare(
            `SELECT COALESCE(SUM(rh.total_amount), 0) as totalSpend, COUNT(*) as restockCount
             FROM restock_history rh
             WHERE rh.restock_date >= ? AND rh.restock_date < ?`
          )
          .get(range.startUtc, range.endUtc)
      : db
          .prepare(
            `SELECT COALESCE(SUM(rh.total_amount), 0) as totalSpend, COUNT(*) as restockCount
             FROM restock_history rh`
          )
          .get();

    const restocks = range
      ? db
          .prepare(
            `SELECT rh.id, rh.restock_date, s.name as supplier_name, rh.fish_name,
                    ROUND(rh.quantity, 3) as quantity, rh.purchase_price, rh.total_amount
             FROM restock_history rh
             LEFT JOIN suppliers s ON rh.supplier_id = s.id
             WHERE rh.restock_date >= ? AND rh.restock_date < ?
             ORDER BY rh.restock_date DESC, rh.id DESC`
          )
          .all(range.startUtc, range.endUtc)
      : db
          .prepare(
            `SELECT rh.id, rh.restock_date, s.name as supplier_name, rh.fish_name,
                    ROUND(rh.quantity, 3) as quantity, rh.purchase_price, rh.total_amount
             FROM restock_history rh
             LEFT JOIN suppliers s ON rh.supplier_id = s.id
             ORDER BY rh.restock_date DESC, rh.id DESC`
          )
          .all();

    return {
      success: true,
      data: {
        filter: validFilter,
        totalSpend: fromPaisa(toPaisa(stats.totalSpend)),
        restockCount: stats.restockCount,
        restocks
      }
    };
  });

  handle('get-product-performance', { requireAuth: true }, (_, filter) => {
    const filterRes = validateReportFilter(filter);
    if (!filterRes.success) return filterRes;

    const validFilter = filterRes.data;
    const range = getFilterUtcRange(validFilter, nowFn());
    const db = getDb();

    const products = range
      ? db
          .prepare(
            `SELECT s.fish_id,
                    COALESCE(fi.name, MAX(s.fish_name)) as fish_name,
                    SUM(s.quantity) as total_quantity_sold,
                    SUM(s.total_amount) as total_revenue,
                    SUM(s.profit) as total_profit,
                    COUNT(DISTINCT s.invoice_id) as transaction_count,
                    AVG(s.quantity) as avg_quantity_per_sale,
                    AVG(s.total_amount) as avg_sale_amount
             FROM sales s
             JOIN invoices i ON s.invoice_id = i.id
             LEFT JOIN fish_inventory fi ON s.fish_id = fi.id
             WHERE i.created_at >= ? AND i.created_at < ?
             GROUP BY s.fish_id
             ORDER BY total_revenue DESC, s.fish_id ASC`
          )
          .all(range.startUtc, range.endUtc)
      : db
          .prepare(
            `SELECT s.fish_id,
                    COALESCE(fi.name, MAX(s.fish_name)) as fish_name,
                    SUM(s.quantity) as total_quantity_sold,
                    SUM(s.total_amount) as total_revenue,
                    SUM(s.profit) as total_profit,
                    COUNT(DISTINCT s.invoice_id) as transaction_count,
                    AVG(s.quantity) as avg_quantity_per_sale,
                    AVG(s.total_amount) as avg_sale_amount
             FROM sales s
             JOIN invoices i ON s.invoice_id = i.id
             LEFT JOIN fish_inventory fi ON s.fish_id = fi.id
             GROUP BY s.fish_id
             ORDER BY total_revenue DESC, s.fish_id ASC`
          )
          .all();

    const summary = range
      ? db
          .prepare(
            `SELECT (SELECT COUNT(DISTINCT s.fish_id)
                     FROM sales s
                     JOIN invoices i2 ON s.invoice_id = i2.id
                     WHERE i2.created_at >= ? AND i2.created_at < ?) as unique_products_sold,
                    COALESCE(SUM(i.total_amount), 0) as total_revenue,
                    COALESCE(SUM(i.total_profit), 0) as total_profit,
                    COUNT(*) as total_transactions
             FROM invoices i
             WHERE i.created_at >= ? AND i.created_at < ?`
          )
          .get(range.startUtc, range.endUtc, range.startUtc, range.endUtc)
      : db
          .prepare(
            `SELECT (SELECT COUNT(DISTINCT s.fish_id) FROM sales s) as unique_products_sold,
                    COALESCE(SUM(i.total_amount), 0) as total_revenue,
                    COALESCE(SUM(i.total_profit), 0) as total_profit,
                    COUNT(*) as total_transactions
             FROM invoices i`
          )
          .get();

    return {
      success: true,
      data: {
        filter: validFilter,
        products,
        summary: {
          ...summary,
          total_revenue: fromPaisa(toPaisa(summary.total_revenue)),
          total_profit: fromPaisa(toPaisa(summary.total_profit))
        }
      }
    };
  });

  handle('get-sales-trends', { requireAuth: true }, (_, period) => {
    const periodRes = validateTrendsPeriod(period);
    if (!periodRes.success) return periodRes;

    const validPeriod = periodRes.data;
    const days = Number(validPeriod);
    const now = nowFn();
    const currentRange = getRollingPeriodUtcRange(days, now);
    const previousRange = getPreviousRollingPeriodUtcRange(days, now);
    const db = getDb();

    // Group by explicit Asia/Karachi (+5 hours) business calendar day using post-discount invoices
    const dailyTrends = db
      .prepare(
        `SELECT date(datetime(i.created_at, '+5 hours')) as date,
                COALESCE(SUM(i.total_amount), 0) as revenue,
                COALESCE(SUM(i.total_profit), 0) as profit,
                COUNT(*) as transactions,
                COALESCE(SUM(si.items_sold), 0) as items_sold
         FROM invoices i
         LEFT JOIN (
           SELECT invoice_id, SUM(quantity) as items_sold
           FROM sales
           GROUP BY invoice_id
         ) si ON si.invoice_id = i.id
         WHERE i.created_at >= ? AND i.created_at < ?
         GROUP BY date(datetime(i.created_at, '+5 hours'))
         ORDER BY date ASC`
      )
      .all(currentRange.startUtc, currentRange.endUtc)
      .map((row) => ({
        ...row,
        revenue: fromPaisa(toPaisa(row.revenue)),
        profit: fromPaisa(toPaisa(row.profit))
      }));

    const weeklyTrends = db
      .prepare(
        `SELECT strftime('%Y-W%W', datetime(i.created_at, '+5 hours')) as week,
                MIN(date(datetime(i.created_at, '+5 hours'))) as week_start,
                COALESCE(SUM(i.total_amount), 0) as revenue,
                COALESCE(SUM(i.total_profit), 0) as profit,
                COUNT(*) as transactions
         FROM invoices i
         WHERE i.created_at >= ? AND i.created_at < ?
         GROUP BY strftime('%Y-W%W', datetime(i.created_at, '+5 hours'))
         ORDER BY week ASC`
      )
      .all(currentRange.startUtc, currentRange.endUtc)
      .map((row) => ({
        ...row,
        revenue: fromPaisa(toPaisa(row.revenue)),
        profit: fromPaisa(toPaisa(row.profit))
      }));

    const topProducts = db
      .prepare(
        `SELECT COALESCE(fi.name, MAX(s.fish_name)) as fish_name,
                SUM(s.total_amount) as revenue,
                SUM(s.quantity) as quantity_sold
         FROM sales s
         JOIN invoices i ON s.invoice_id = i.id
         LEFT JOIN fish_inventory fi ON s.fish_id = fi.id
         WHERE i.created_at >= ? AND i.created_at < ?
         GROUP BY s.fish_id
         ORDER BY revenue DESC, s.fish_id ASC
         LIMIT 5`
      )
      .all(currentRange.startUtc, currentRange.endUtc);

    const currentPeriod = db
      .prepare(
        `SELECT COALESCE(SUM(total_amount), 0) as revenue,
                COALESCE(SUM(total_profit), 0) as profit,
                COUNT(*) as transactions
         FROM invoices
         WHERE created_at >= ? AND created_at < ?`
      )
      .get(currentRange.startUtc, currentRange.endUtc);

    const previousPeriod = db
      .prepare(
        `SELECT COALESCE(SUM(total_amount), 0) as revenue,
                COALESCE(SUM(total_profit), 0) as profit,
                COUNT(*) as transactions
         FROM invoices
         WHERE created_at >= ? AND created_at < ?`
      )
      .get(previousRange.startUtc, previousRange.endUtc);

    return {
      success: true,
      data: {
        period: validPeriod,
        dailyTrends,
        weeklyTrends,
        topProducts,
        currentPeriod,
        previousPeriod
      }
    };
  });

  // ==================== CSV EXPORT HANDLER ====================

  handle('export-csv', { requireAuth: false }, async (event, type, date, filter) => {
    const now = nowFn();
    const validated = validateExportCsvArgs(type, date, filter, { now });
    if (!validated.success) return validated;

    const { type: validType, date: validDate, filter: validFilter } = validated.data;
    const senderId = event?.sender?.id ?? null;

    // Authorization check by export sensitivity (daily is public POS; others require Inventory PIN)
    if (validType !== 'daily') {
      const authRes = authChecker(senderId);
      if (!authRes.success) return authRes;
    }

    const db = getDb();
    const todayStr = getBusinessDateString(now);
    let defaultFileName = '';
    let exportData = [];

    if (validType === 'daily') {
      const { startUtc, endUtc } = getBusinessDayUtcRange(validDate);
      exportData = db
        .prepare(
          `SELECT i.invoice_number as "Invoice #",
                  datetime(i.created_at, '+5 hours') as "Date/Time",
                  s.fish_name as "Fish Name",
                  ROUND(s.quantity, 3) as "Qty (KG)",
                  ROUND(s.unit_price, 2) as "Unit Price",
                  ROUND(s.total_amount, 2) as "Line Total",
                  ROUND(s.profit, 2) as "Line Profit",
                  ROUND(s.purchase_price, 2) as "Cost Price",
                  ROUND(i.total_amount, 2) as "Invoice Total",
                  ROUND(i.total_profit, 2) as "Invoice Profit",
                  CASE WHEN i.is_online_payment = 1 THEN 'Yes' ELSE 'No' END as "Online Payment",
                  ROUND(COALESCE(i.discount, 0), 2) as "Discount"
           FROM sales s
           JOIN invoices i ON s.invoice_id = i.id
           WHERE i.created_at >= ? AND i.created_at < ?
           ORDER BY i.created_at DESC, s.id ASC
           LIMIT ?`
        )
        .all(startUtc, endUtc, RESOURCE_LIMITS.MAX_EXPORT_ROWS + 1);
      defaultFileName = `FishShop_DailySales_${validDate}.csv`;
    } else if (validType === 'inventory') {
      const thresholds = getStockThresholds();
      exportData = db
        .prepare(
          `SELECT fi.name as "Fish Name",
                  ROUND(fi.quantity, 3) as "Quantity",
                  fi.unit_type as "Unit",
                  ROUND(fi.purchase_price, 2) as "Purchase Price",
                  ROUND(
                    CASE
                      WHEN rv.fifo_qty IS NOT NULL AND rv.fifo_qty > 0
                        THEN rv.fifo_value + MAX(0, fi.quantity - rv.fifo_qty) * fi.purchase_price
                      ELSE fi.quantity * fi.purchase_price
                    END,
                    2
                  ) as "Stock Value",
                  CASE
                    WHEN fi.quantity = 0 THEN 'Out of Stock'
                    WHEN fi.quantity <= ? THEN 'Critical'
                    WHEN fi.quantity <= ? THEN 'Low'
                    WHEN fi.quantity < 50 THEN 'Adequate'
                    ELSE 'Good'
                  END as "Stock Status",
                  datetime(fi.created_at, '+5 hours') as "Date Added",
                  datetime(fi.updated_at, '+5 hours') as "Last Updated"
           FROM fish_inventory fi
           LEFT JOIN (
             SELECT fish_id,
                    SUM(remaining_quantity) as fifo_qty,
                    SUM(remaining_quantity * purchase_price) as fifo_value
             FROM restock_history
             WHERE remaining_quantity > 0
             GROUP BY fish_id
           ) rv ON rv.fish_id = fi.id
           ORDER BY fi.name ASC, fi.id ASC
           LIMIT ?`
        )
        .all(
          thresholds.criticalThreshold,
          thresholds.warningThreshold,
          RESOURCE_LIMITS.MAX_EXPORT_ROWS + 1
        );
      defaultFileName = `FishShop_Inventory_${todayStr}.csv`;
    } else if (validType === 'supplier') {
      const range = getFilterUtcRange(validFilter, now);
      exportData = range
        ? db
            .prepare(
              `SELECT datetime(rh.restock_date, '+5 hours') as "Restock Date",
                      COALESCE(s.name, 'N/A') as "Supplier Name",
                      rh.fish_name as "Fish Name",
                      ROUND(rh.quantity, 3) as "Quantity (KG)",
                      ROUND(rh.purchase_price, 2) as "Unit Price",
                      ROUND(rh.total_amount, 2) as "Total Amount"
               FROM restock_history rh
               LEFT JOIN suppliers s ON rh.supplier_id = s.id
               WHERE rh.restock_date >= ? AND rh.restock_date < ?
               ORDER BY rh.restock_date DESC, rh.id DESC
               LIMIT ?`
            )
            .all(range.startUtc, range.endUtc, RESOURCE_LIMITS.MAX_EXPORT_ROWS + 1)
        : db
            .prepare(
              `SELECT datetime(rh.restock_date, '+5 hours') as "Restock Date",
                      COALESCE(s.name, 'N/A') as "Supplier Name",
                      rh.fish_name as "Fish Name",
                      ROUND(rh.quantity, 3) as "Quantity (KG)",
                      ROUND(rh.purchase_price, 2) as "Unit Price",
                      ROUND(rh.total_amount, 2) as "Total Amount"
               FROM restock_history rh
               LEFT JOIN suppliers s ON rh.supplier_id = s.id
               ORDER BY rh.restock_date DESC, rh.id DESC
               LIMIT ?`
            )
            .all(RESOURCE_LIMITS.MAX_EXPORT_ROWS + 1);
      defaultFileName = `FishShop_SupplierReport_${validFilter === 'all' ? 'AllTime' : validFilter}_${todayStr}.csv`;
    } else if (validType === 'lifetime') {
      const range = getFilterUtcRange(validFilter, now);
      exportData = range
        ? db
            .prepare(
              `SELECT i.invoice_number as "Invoice #",
                      datetime(i.created_at, '+5 hours') as "Date/Time",
                      s.fish_name as "Fish Name",
                      ROUND(s.quantity, 3) as "Qty (KG)",
                      ROUND(s.unit_price, 2) as "Unit Price",
                      ROUND(s.total_amount, 2) as "Line Total",
                      ROUND(s.profit, 2) as "Line Profit",
                      ROUND(s.purchase_price, 2) as "Cost Price",
                      ROUND(i.total_amount, 2) as "Invoice Total",
                      ROUND(i.total_profit, 2) as "Invoice Profit",
                      CASE WHEN i.is_online_payment = 1 THEN 'Yes' ELSE 'No' END as "Online Payment",
                      ROUND(COALESCE(i.discount, 0), 2) as "Discount"
               FROM sales s
               JOIN invoices i ON s.invoice_id = i.id
               WHERE i.created_at >= ? AND i.created_at < ?
               ORDER BY i.created_at DESC, s.id ASC
               LIMIT ?`
            )
            .all(range.startUtc, range.endUtc, RESOURCE_LIMITS.MAX_EXPORT_ROWS + 1)
        : db
            .prepare(
              `SELECT i.invoice_number as "Invoice #",
                      datetime(i.created_at, '+5 hours') as "Date/Time",
                      s.fish_name as "Fish Name",
                      ROUND(s.quantity, 3) as "Qty (KG)",
                      ROUND(s.unit_price, 2) as "Unit Price",
                      ROUND(s.total_amount, 2) as "Line Total",
                      ROUND(s.profit, 2) as "Line Profit",
                      ROUND(s.purchase_price, 2) as "Cost Price",
                      ROUND(i.total_amount, 2) as "Invoice Total",
                      ROUND(i.total_profit, 2) as "Invoice Profit",
                      CASE WHEN i.is_online_payment = 1 THEN 'Yes' ELSE 'No' END as "Online Payment",
                      ROUND(COALESCE(i.discount, 0), 2) as "Discount"
               FROM sales s
               JOIN invoices i ON s.invoice_id = i.id
               ORDER BY i.created_at DESC, s.id ASC
               LIMIT ?`
            )
            .all(RESOURCE_LIMITS.MAX_EXPORT_ROWS + 1);
      defaultFileName = `FishShop_SalesHistory_${validFilter === 'all' ? 'AllTime' : validFilter}_${todayStr}.csv`;
    } else if (validType === 'performance') {
      const range = getFilterUtcRange(validFilter, now);
      exportData = range
        ? db
            .prepare(
              `SELECT COALESCE(fi.name, MAX(s.fish_name)) as "Fish Name",
                      ROUND(SUM(s.quantity), 3) as "Total Qty Sold",
                      ROUND(SUM(s.total_amount), 2) as "Total Revenue",
                      ROUND(SUM(s.profit), 2) as "Total Profit",
                      COUNT(DISTINCT s.invoice_id) as "Transactions",
                      ROUND(AVG(s.quantity), 3) as "Avg Qty/Sale",
                      ROUND(AVG(s.unit_price), 2) as "Avg Unit Price"
               FROM sales s
               JOIN invoices i ON s.invoice_id = i.id
               LEFT JOIN fish_inventory fi ON s.fish_id = fi.id
               WHERE i.created_at >= ? AND i.created_at < ?
               GROUP BY s.fish_id
               ORDER BY SUM(s.total_amount) DESC, s.fish_id ASC
               LIMIT ?`
            )
            .all(range.startUtc, range.endUtc, RESOURCE_LIMITS.MAX_EXPORT_ROWS + 1)
        : db
            .prepare(
              `SELECT COALESCE(fi.name, MAX(s.fish_name)) as "Fish Name",
                      ROUND(SUM(s.quantity), 3) as "Total Qty Sold",
                      ROUND(SUM(s.total_amount), 2) as "Total Revenue",
                      ROUND(SUM(s.profit), 2) as "Total Profit",
                      COUNT(DISTINCT s.invoice_id) as "Transactions",
                      ROUND(AVG(s.quantity), 3) as "Avg Qty/Sale",
                      ROUND(AVG(s.unit_price), 2) as "Avg Unit Price"
               FROM sales s
               JOIN invoices i ON s.invoice_id = i.id
               LEFT JOIN fish_inventory fi ON s.fish_id = fi.id
               GROUP BY s.fish_id
               ORDER BY SUM(s.total_amount) DESC, s.fish_id ASC
               LIMIT ?`
            )
            .all(RESOURCE_LIMITS.MAX_EXPORT_ROWS + 1);
      defaultFileName = `FishShop_ProductPerformance_${validFilter === 'all' ? 'AllTime' : validFilter}_${todayStr}.csv`;
    }

    if (exportData.length === 0) {
      return createFailure(ERROR_CODES.NO_EXPORT_DATA, { category: ERROR_CATEGORIES.BUSINESS });
    }
    if (exportData.length > RESOURCE_LIMITS.MAX_EXPORT_ROWS) {
      return createFailure(ERROR_CODES.EXPORT_TOO_LARGE, {
        category: ERROR_CATEGORIES.BUSINESS,
        params: { max: RESOURCE_LIMITS.MAX_EXPORT_ROWS }
      });
    }

    const workerResult = await runCsvWorker(exportData, EXPORT_NUMERIC_COLUMNS[validType] || []);
    if (!workerResult.success) {
      return createFailure(ERROR_CODES.EXPORT_FAILED, { category: ERROR_CATEGORIES.OPERATIONAL });
    }

    const { filePath, canceled } = await dialog.showSaveDialog({
      title: 'Export Report',
      defaultPath: path.join(app.getPath('documents'), defaultFileName),
      filters: [{ name: 'CSV Files', extensions: ['csv'] }]
    });

    if (canceled || !filePath) {
      return createFailure(ERROR_CODES.EXPORT_CANCELLED, {
        category: ERROR_CATEGORIES.BUSINESS
      });
    }

    fs.writeFileSync(filePath, '\uFEFF' + workerResult.csvContent, 'utf8');
    const reg = fileAccess.registerExportedFile(filePath, { senderId });
    const fileName = path.basename(filePath);

    try {
      logInfo(`Exported ${validType} report`, { fileName });
      logActivityToDb(
        'EXPORT',
        JSON.stringify({
          key: 'activity.exportReport',
          params: { type: validType, fileName }
        }),
        'report',
        null
      );
    } catch (postErr) {
      logError('Post-commit logging failed for export-csv', postErr);
    }

    return {
      success: true,
      data: {
        exportId: reg.success ? reg.data.exportId : null,
        filePath: reg.success ? reg.data.canonicalPath : filePath,
        fileName
      }
    };
  });

  if (!deps.skipReceiptHandlers) {
    registerReceiptHandlers({ ipcMain, verifySender });
  }

  logInfo('IPC handlers registered');
}

module.exports = {
  registerIpcHandlers
};
