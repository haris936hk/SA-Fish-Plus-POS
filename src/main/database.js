// Enhanced database module for SA Fish Plus
// Implements FR-6.1 to FR-6.10

const Database = require('better-sqlite3');
const path = require('path');
const { app } = require('electron');
const { logInfo, logError } = require('./logger');

let db;

function initializeDatabase() {
  try {
    const dbPath =
      process.env.NODE_ENV === 'development'
        ? path.join(__dirname, '../../database/fish.db')
        : path.join(app.getPath('userData'), 'fish.db');

    // Ensure directory exists
    const fs = require('fs');
    const dbDir = path.dirname(dbPath);
    if (!fs.existsSync(dbDir)) {
      fs.mkdirSync(dbDir, { recursive: true });
    }

    db = new Database(dbPath);

    // Enable WAL mode for better performance
    db.pragma('journal_mode = WAL');
    // Performance PRAGMAs
    db.pragma('cache_size = -8000'); // 8 MB page cache
    db.pragma('temp_store = MEMORY'); // temp tables in RAM
    db.pragma('mmap_size = 30000000'); // 30 MB memory-mapped I/O
    db.pragma('synchronous = NORMAL'); // Safe with WAL, faster writes

    // Create tables if they don't exist
    db.exec(`
            -- Fish inventory table (enhanced with barcode support)
            CREATE TABLE IF NOT EXISTS fish_inventory (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                name TEXT NOT NULL UNIQUE,
                purchase_price REAL DEFAULT 0 CHECK(purchase_price >= 0),
                quantity REAL DEFAULT 0 CHECK(quantity >= 0),
                unit_type TEXT DEFAULT 'kg',
                created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
                updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
            );

            -- Suppliers table
            CREATE TABLE IF NOT EXISTS suppliers (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                name TEXT NOT NULL,
                mobile TEXT,
                shop_name TEXT,
                address TEXT,
                created_at DATETIME DEFAULT CURRENT_TIMESTAMP
            );

            -- Restock History table (Now tracks active stock batches for FIFO)
            CREATE TABLE IF NOT EXISTS restock_history (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                supplier_id INTEGER, -- Nullable to allow restocking without supplier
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
        `);

    // Migration: Drop barcode column if it exists (feature removed)
    const columns = db.prepare('PRAGMA table_info(fish_inventory)').all();
    const hasBarcodeColumn = columns.some((col) => col.name === 'barcode');
    if (hasBarcodeColumn) {
      try {
        db.exec('ALTER TABLE fish_inventory DROP COLUMN barcode');
        logInfo('Migration: Dropped barcode column from fish_inventory');
      } catch (err) {
        logError(
          'Migration: Failed to drop barcode column - ignoring if SQLite version does not support DROP COLUMN',
          err
        );
      }
    }

    // Migration: Drop selling_price column (pricing is now dynamic per sale)
    const hasSellingPriceColumn = columns.some((col) => col.name === 'selling_price');
    if (hasSellingPriceColumn) {
      try {
        db.exec('ALTER TABLE fish_inventory DROP COLUMN selling_price');
        logInfo('Migration: Dropped selling_price column from fish_inventory (dynamic pricing)');
      } catch (err) {
        logError(
          'Migration: Failed to drop selling_price column - ignoring if SQLite version does not support DROP COLUMN',
          err
        );
      }
    }

    // Migration: Drop name_urdu column (single name field — accepts English or Urdu)
    const hasUrduNameColumn = columns.some((col) => col.name === 'name_urdu');
    if (hasUrduNameColumn) {
      try {
        db.exec('ALTER TABLE fish_inventory DROP COLUMN name_urdu');
        logInfo('Migration: Dropped name_urdu column from fish_inventory (single name field)');
      } catch (err) {
        logError(
          'Migration: Failed to drop name_urdu column - ignoring if SQLite version does not support DROP COLUMN',
          err
        );
      }
    }

    // Continue with remaining table definitions
    db.exec(`

            -- Invoices table for serialization
            CREATE TABLE IF NOT EXISTS invoices (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                invoice_number TEXT NOT NULL UNIQUE,
                total_amount REAL NOT NULL,
                total_profit REAL NOT NULL,
                created_at DATETIME DEFAULT CURRENT_TIMESTAMP
            );

            -- Sales table (Dropped and recreated to link with invoices)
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

            -- Activity log table for dashboard feed
            CREATE TABLE IF NOT EXISTS activity_log (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                action TEXT NOT NULL,
                description TEXT NOT NULL,
                entity_type TEXT,
                entity_id INTEGER,
                created_at DATETIME DEFAULT CURRENT_TIMESTAMP
            );

            -- Create indexes for performance
            CREATE INDEX IF NOT EXISTS idx_invoices_date ON invoices(created_at);
            CREATE INDEX IF NOT EXISTS idx_sales_invoice ON sales(invoice_id);
            CREATE INDEX IF NOT EXISTS idx_sales_fish ON sales(fish_id);
            CREATE INDEX IF NOT EXISTS idx_activity_date ON activity_log(created_at);
            CREATE INDEX IF NOT EXISTS idx_fish_name ON fish_inventory(name);

            -- Restock history indexes for FIFO and supplier lookups
            CREATE INDEX IF NOT EXISTS idx_restock_fish_remaining
                ON restock_history(fish_id, remaining_quantity)
                WHERE remaining_quantity > 0;
            CREATE INDEX IF NOT EXISTS idx_restock_supplier
                ON restock_history(supplier_id);
            CREATE INDEX IF NOT EXISTS idx_restock_date
                ON restock_history(restock_date);
        `);

    // Migration: Add is_online_payment column to invoices for online payment tracking
    const invoiceColumns = db.prepare('PRAGMA table_info(invoices)').all();
    const hasOnlinePaymentColumn = invoiceColumns.some((col) => col.name === 'is_online_payment');
    if (!hasOnlinePaymentColumn) {
      db.exec('ALTER TABLE invoices ADD COLUMN is_online_payment INTEGER DEFAULT 0');
      logInfo('Migration: Added is_online_payment column to invoices');
    }

    // Migration: Add discount column to invoices for per-invoice discount support
    const hasDiscountColumn = invoiceColumns.some((col) => col.name === 'discount');
    if (!hasDiscountColumn) {
      db.exec('ALTER TABLE invoices ADD COLUMN discount REAL DEFAULT 0');
      logInfo('Migration: Added discount column to invoices');
    }

    logInfo('Database initialized at ' + dbPath);
    console.log('Database initialized at', dbPath);
  } catch (error) {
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

function closeDatabase() {
  if (db) {
    db.close();
    db = null;
    logInfo('Database closed');
  }
}

// Activity logging helper
function logActivityToDb(action, description, entityType = null, entityId = null) {
  try {
    const stmt = getDb().prepare(`
            INSERT INTO activity_log (action, description, entity_type, entity_id)
            VALUES (?, ?, ?, ?)
        `);
    stmt.run(action, description, entityType, entityId);
  } catch (error) {
    logError('Failed to log activity', error);
  }
}

module.exports = {
  initializeDatabase,
  getDb,
  closeDatabase,
  logActivityToDb
};
