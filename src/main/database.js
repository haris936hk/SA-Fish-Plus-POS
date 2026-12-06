// Hardened SQLite database module with PRAGMA foreign_keys = ON, backup-verified
// versioned migrations, non-destructive phone/orphan cleanup, and maintenance-mode safety.

const Database = require('better-sqlite3');
const fs = require('node:fs');
const path = require('node:path');
const { logInfo, logWarning, logError } = require('./logger');
const {
  normalizePhone,
  normalizeCanonicalNameKey,
  multiplyUnitsByPaisa,
  toPaisa,
  toQuantityUnits
} = require('../shared/validation/index.mjs');

const TARGET_SCHEMA_VERSION = 4;

let db = null;
let maintenanceMode = false;
let healthReport = {
  foreignKeysEnabled: false,
  integrityOk: true,
  unresolvedForeignKeyIssues: [],
  duplicateNameCollisions: [],
  legacyUnparseablePhones: [],
  backupCreated: null,
  schemaVersion: 0
};

function resolveDefaultDbPath() {
  if (process.env.NODE_ENV === 'development') {
    return path.join(__dirname, '../../database/fish.db');
  }
  const { app } = require('electron');
  return path.join(app.getPath('userData'), 'fish.db');
}

function createBaseSchema(conn) {
  conn.exec(`
    CREATE TABLE IF NOT EXISTS fish_inventory (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL UNIQUE,
      purchase_price REAL DEFAULT 0 CHECK(purchase_price >= 0),
      legacy_purchase_price REAL CHECK(legacy_purchase_price >= 0),
      quantity REAL DEFAULT 0 CHECK(quantity >= 0),
      unit_type TEXT DEFAULT 'kg',
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS suppliers (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      mobile TEXT,
      shop_name TEXT,
      address TEXT,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS restock_history (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      supplier_id INTEGER,
      fish_id INTEGER NOT NULL,
      fish_name TEXT NOT NULL,
      quantity REAL NOT NULL CHECK(quantity > 0),
      remaining_quantity REAL NOT NULL CHECK(remaining_quantity >= 0),
      purchase_price REAL NOT NULL CHECK(purchase_price >= 0),
      total_amount REAL NOT NULL CHECK(total_amount >= 0),
      restock_date DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (supplier_id) REFERENCES suppliers(id) ON DELETE SET NULL,
      FOREIGN KEY (fish_id) REFERENCES fish_inventory(id)
    );

    CREATE TABLE IF NOT EXISTS invoices (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      invoice_number TEXT NOT NULL UNIQUE,
      total_amount REAL NOT NULL,
      total_profit REAL NOT NULL,
      is_online_payment INTEGER DEFAULT 0,
      discount REAL DEFAULT 0,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS sales (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      invoice_id INTEGER NOT NULL,
      fish_id INTEGER NOT NULL,
      fish_name TEXT NOT NULL,
      quantity REAL NOT NULL CHECK(quantity > 0),
      unit_price REAL NOT NULL CHECK(unit_price > 0),
      purchase_price REAL NOT NULL,
      total_amount REAL NOT NULL,
      profit REAL NOT NULL,
      FOREIGN KEY (invoice_id) REFERENCES invoices(id) ON DELETE CASCADE,
      FOREIGN KEY (fish_id) REFERENCES fish_inventory(id)
    );

    CREATE TABLE IF NOT EXISTS activity_log (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      action TEXT NOT NULL,
      description TEXT NOT NULL,
      entity_type TEXT,
      entity_id INTEGER,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS idempotency_keys (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      operation TEXT NOT NULL,
      request_key TEXT NOT NULL,
      payload_hash TEXT NOT NULL,
      response_json TEXT NOT NULL,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      UNIQUE(operation, request_key)
    );

    CREATE INDEX IF NOT EXISTS idx_invoices_date ON invoices(created_at);
    CREATE INDEX IF NOT EXISTS idx_sales_invoice ON sales(invoice_id);
    CREATE INDEX IF NOT EXISTS idx_sales_fish ON sales(fish_id);
    CREATE INDEX IF NOT EXISTS idx_activity_date ON activity_log(created_at);
    CREATE INDEX IF NOT EXISTS idx_fish_name ON fish_inventory(name);
    CREATE INDEX IF NOT EXISTS idx_restock_fish_remaining
      ON restock_history(fish_id, remaining_quantity)
      WHERE remaining_quantity > 0;
    CREATE INDEX IF NOT EXISTS idx_restock_supplier ON restock_history(supplier_id);
    CREATE INDEX IF NOT EXISTS idx_restock_date ON restock_history(restock_date);
    CREATE INDEX IF NOT EXISTS idx_idempotency_created ON idempotency_keys(created_at);
  `);
}

function hasColumn(conn, table, column) {
  const cols = conn.prepare(`PRAGMA table_info(${table})`).all();
  return cols.some((c) => c.name === column);
}

async function createVerifiedBackup(conn, dbPath, currentVersion) {
  if (!dbPath || dbPath === ':memory:') return null;
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const backupPath = `${dbPath}.pre-migration-v${currentVersion}-${stamp}.bak`;
  await conn.backup(backupPath);

  // Verify backup integrity before proceeding with any schema/data migration
  const verifyDb = new Database(backupPath, { readonly: true });
  try {
    const check = verifyDb.pragma('integrity_check');
    const ok = Array.isArray(check) && check.length === 1 && check[0].integrity_check === 'ok';
    if (!ok) {
      throw new Error('Pre-migration SQLite backup failed integrity_check');
    }
  } finally {
    verifyDb.close();
  }

  logInfo('Verified pre-migration database backup created', {
    backupFile: path.basename(backupPath)
  });
  return backupPath;
}

function runMigrationV1(conn) {
  const tx = conn.transaction(() => {
    // Legacy fish_inventory column cleanup (safe idempotent)
    for (const legacyCol of ['barcode', 'selling_price', 'name_urdu']) {
      if (hasColumn(conn, 'fish_inventory', legacyCol)) {
        try {
          conn.exec(`ALTER TABLE fish_inventory DROP COLUMN ${legacyCol}`);
          logInfo(`Migration v1: Dropped legacy column fish_inventory.${legacyCol}`);
        } catch (err) {
          logWarning(`Migration v1: Could not drop fish_inventory.${legacyCol}`, err);
        }
      }
    }

    // Ensure invoice columns exist
    if (!hasColumn(conn, 'invoices', 'is_online_payment')) {
      conn.exec('ALTER TABLE invoices ADD COLUMN is_online_payment INTEGER DEFAULT 0');
    }
    if (!hasColumn(conn, 'invoices', 'discount')) {
      conn.exec('ALTER TABLE invoices ADD COLUMN discount REAL DEFAULT 0');
    }

    // Add suppliers.updated_at cleanly to fix update-supplier SQL mismatch
    if (!hasColumn(conn, 'suppliers', 'updated_at')) {
      conn.exec('ALTER TABLE suppliers ADD COLUMN updated_at DATETIME');
      conn.exec('UPDATE suppliers SET updated_at = created_at WHERE updated_at IS NULL');
      logInfo('Migration v1: Added updated_at column to suppliers and backfilled timestamps');
    }

    conn.pragma('user_version = 1');
  });
  tx();
}

function runMigrationV2(conn) {
  const tx = conn.transaction(() => {
    conn.exec(`
      CREATE TABLE IF NOT EXISTS idempotency_keys (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        operation TEXT NOT NULL,
        request_key TEXT NOT NULL,
        payload_hash TEXT NOT NULL,
        response_json TEXT NOT NULL,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        UNIQUE(operation, request_key)
      );
      CREATE INDEX IF NOT EXISTS idx_idempotency_created ON idempotency_keys(created_at);
    `);
    conn.pragma('user_version = 2');
  });
  tx();
}

function runMigrationV3(conn) {
  const legacyUnparseablePhones = [];

  const tx = conn.transaction(() => {
    // 1. Non-destructive phone normalization: normalize valid values, preserve & flag invalid ones
    const suppliers = conn
      .prepare("SELECT id, name, mobile FROM suppliers WHERE mobile IS NOT NULL AND mobile != ''")
      .all();
    const updatePhone = conn.prepare('UPDATE suppliers SET mobile = ? WHERE id = ?');

    for (const sup of suppliers) {
      const normalized = normalizePhone(sup.mobile, { required: false });
      if (normalized.ok && normalized.value !== null) {
        if (normalized.value !== sup.mobile) {
          updatePhone.run(normalized.value, sup.id);
        }
      } else {
        legacyUnparseablePhones.push({ id: sup.id, name: sup.name });
        logWarning('Migration v3: Preserved unparseable legacy supplier phone number untouched', {
          supplierId: sup.id
        });
      }
    }

    // 2. Non-destructive orphan repair ONLY for nullable restock_history.supplier_id
    const orphanSuppliers = conn
      .prepare(
        `UPDATE restock_history
         SET supplier_id = NULL
         WHERE supplier_id IS NOT NULL
           AND supplier_id NOT IN (SELECT id FROM suppliers)`
      )
      .run();
    if (orphanSuppliers.changes > 0) {
      logWarning('Migration v3: Nulled dangling supplier_id references in restock_history', {
        repairedRows: orphanSuppliers.changes
      });
    }

    conn.pragma('user_version = 3');
  });
  tx();

  return { legacyUnparseablePhones };
}

function auditDuplicateFishNames(conn) {
  const rows = conn.prepare('SELECT id, name FROM fish_inventory ORDER BY id ASC').all();
  const buckets = new Map();
  for (const row of rows) {
    const key = normalizeCanonicalNameKey(row.name);
    if (!buckets.has(key)) buckets.set(key, []);
    buckets.get(key).push({ id: row.id, name: row.name });
  }
  const collisions = [];
  for (const [key, items] of buckets.entries()) {
    if (items.length > 1) {
      collisions.push({ canonicalKey: key, items });
    }
  }
  if (collisions.length > 0) {
    logWarning('Detected existing normalized fish-name collisions (preserved untouched)', {
      collisionCount: collisions.length
    });
  }
  return collisions;
}

function runMigrationV4(conn) {
  conn.transaction(() => {
    if (!hasColumn(conn, 'fish_inventory', 'legacy_purchase_price')) {
      conn.exec(
        'ALTER TABLE fish_inventory ADD COLUMN legacy_purchase_price REAL CHECK(legacy_purchase_price >= 0)'
      );
    }
    conn.pragma('user_version = 4');
  })();
}

async function initializeDatabase(customDbPath = null) {
  try {
    const dbPath = customDbPath || resolveDefaultDbPath();
    maintenanceMode = false;

    const isFileDb = dbPath !== ':memory:';
    const existedBefore = isFileDb && fs.existsSync(dbPath) && fs.statSync(dbPath).size > 0;

    if (isFileDb) {
      const dbDir = path.dirname(dbPath);
      if (!fs.existsSync(dbDir)) {
        fs.mkdirSync(dbDir, { recursive: true });
      }
    }

    db = new Database(dbPath);
    db.function('stock_value_paisa', { deterministic: true }, (quantity, price, unitType) =>
      multiplyUnitsByPaisa(toQuantityUnits(quantity, unitType), toPaisa(price), unitType)
    );
    db.function(
      'line_adjustment_paisa',
      { deterministic: true },
      (adjustment, gross, runningGross, subtotal, firstLine) => {
        if (adjustment === 0) return 0;
        if (subtotal === 0) return firstLine ? adjustment : 0;

        // Subtract cumulative shares so even a one-paisa adjustment is allocated in full.
        const numerator = 2n * BigInt(Math.abs(adjustment));
        const denominator = BigInt(subtotal);
        const after = (numerator * BigInt(runningGross) + denominator) / (2n * denominator);
        const before =
          (numerator * BigInt(runningGross - gross) + denominator) / (2n * denominator);
        return Math.sign(adjustment) * Number(after - before);
      }
    );

    // Enable and verify foreign key enforcement immediately
    db.pragma('foreign_keys = ON');
    const fkActive = db.pragma('foreign_keys', { simple: true });
    if (fkActive !== 1) {
      throw new Error('Failed to enable SQLite foreign key enforcement');
    }

    if (isFileDb) {
      db.pragma('journal_mode = WAL');
    }
    db.pragma('cache_size = -8000');
    db.pragma('temp_store = MEMORY');
    db.pragma('mmap_size = 30000000');
    db.pragma('synchronous = NORMAL');

    // Inspect existing schema version before creating tables
    const initialVersion = db.pragma('user_version', { simple: true });
    let backupCreated = null;
    let legacyUnparseablePhones = [];

    if (!existedBefore) {
      createBaseSchema(db);
      db.pragma(`user_version = ${TARGET_SCHEMA_VERSION}`);
    } else if (initialVersion < TARGET_SCHEMA_VERSION) {
      backupCreated = await createVerifiedBackup(db, dbPath, initialVersion);
      createBaseSchema(db);
      if (initialVersion < 1) runMigrationV1(db);
      if (initialVersion < 2) runMigrationV2(db);
      if (initialVersion < 3) {
        const res = runMigrationV3(db);
        legacyUnparseablePhones = res.legacyUnparseablePhones;
      }
      if (initialVersion < 4) runMigrationV4(db);
    } else {
      createBaseSchema(db);
    }

    // Post-migration quick integrity & foreign key checks
    const quickCheck = db.pragma('quick_check');
    const integrityOk =
      Array.isArray(quickCheck) && quickCheck.length === 1 && quickCheck[0].quick_check === 'ok';
    const fkIssues = db.pragma('foreign_key_check');
    const duplicateNameCollisions = auditDuplicateFishNames(db);

    if (!integrityOk || fkIssues.length > 0) {
      maintenanceMode = true;
      logError(
        'Database integrity or foreign-key check failed; entering maintenance read-only mode',
        {
          integrityOk,
          fkIssueCount: fkIssues.length
        }
      );
    }

    healthReport = {
      foreignKeysEnabled: fkActive === 1,
      integrityOk,
      unresolvedForeignKeyIssues: fkIssues,
      duplicateNameCollisions,
      legacyUnparseablePhones,
      backupCreated,
      schemaVersion: db.pragma('user_version', { simple: true })
    };

    logInfo('Database initialized', {
      schemaVersion: healthReport.schemaVersion,
      maintenanceMode,
      fkIssues: fkIssues.length
    });

    return healthReport;
  } catch (error) {
    if (db) {
      try {
        db.close();
      } catch {
        // Ignore close failure during error cleanup
      }
      db = null;
    }
    maintenanceMode = false;
    logError('Failed to initialize database', error);
    throw error;
  }
}

function getDb() {
  if (!db) {
    throw new Error('Database not initialized');
  }
  return db;
}

function isMaintenanceMode() {
  return maintenanceMode;
}

function getDatabaseHealth() {
  return { ...healthReport, maintenanceMode };
}

function closeDatabase() {
  if (db) {
    db.close();
    db = null;
    maintenanceMode = false;
    logInfo('Database closed');
  }
}

// Post-commit safe activity logging helper — never throws into caller
function logActivityToDb(action, description, entityType = null, entityId = null) {
  try {
    if (!db || maintenanceMode) return;
    const stmt = db.prepare(`
      INSERT INTO activity_log (action, description, entity_type, entity_id)
      VALUES (?, ?, ?, ?)
    `);
    stmt.run(action, description, entityType, entityId);
  } catch (error) {
    logError('Failed to log activity', error);
  }
}

module.exports = {
  TARGET_SCHEMA_VERSION,
  initializeDatabase,
  getDb,
  isMaintenanceMode,
  getDatabaseHealth,
  closeDatabase,
  logActivityToDb
};
