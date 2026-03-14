// Comprehensive IPC handlers for SA Fish Plus
// Implements all database operations exposed to renderer

const { ipcMain, dialog, app, BrowserWindow, shell } = require('electron');
const path = require('path');
const fs = require('fs');
const { Worker } = require('worker_threads');
const { getDb, logActivityToDb } = require('./database');
const { logInfo, logError, logInventory, logSale } = require('./logger');
const { getConfig, updateConfig, getStockThresholds } = require('./config');
const { generateReceiptHtml } = require('./receipt-template');
const {
  validateFishData,
  validateSupplierData,
  validateTransactionData,
  validateId,
  validateDate
} = require('./validation');

// Prepared statement cache — eliminates SQL parsing on repeated calls
const stmtCache = new Map();
let cachedDbRef = null;

/**
 * Get or create a cached prepared statement.
 * Automatically clears cache if the db instance changes.
 */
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

// Generate invoice number format: INV-YYYYMMDD-XXXX (resets daily)
function generateInvoiceNumber(db) {
  const today = new Date();
  // Use local time for YYYYMMDD
  const yyyy = today.getFullYear();
  const mm = String(today.getMonth() + 1).padStart(2, '0');
  const dd = String(today.getDate()).padStart(2, '0');
  const datePrefix = `${yyyy}${mm}${dd}`;

  // Get the highest invoice number for today using LIKE
  const prefix = `INV-${datePrefix}-`;
  const lastInvoice = db
    .prepare(
      `
        SELECT invoice_number 
        FROM invoices 
        WHERE invoice_number LIKE ? 
        ORDER BY id DESC LIMIT 1
    `
    )
    .get(`${prefix}%`);

  let sequence = 1;
  if (lastInvoice && lastInvoice.invoice_number) {
    // Extract the last 4 digits
    const lastSequenceStr = lastInvoice.invoice_number.split('-').pop();
    const lastSequence = parseInt(lastSequenceStr, 10);
    if (!isNaN(lastSequence)) {
      sequence = lastSequence + 1;
    }
  }

  const sequenceStr = String(sequence).padStart(4, '0');
  return `${prefix}${sequenceStr}`;
}

function registerIpcHandlers() {
  // ==================== UTILITY HANDLERS ====================

  // Open a file in the system's default application
  ipcMain.handle('open-file', async (_, filePath) => {
    try {
      if (!filePath || typeof filePath !== 'string' || filePath.trim() === '') {
        return { success: false, error: 'File path is required.' };
      }
      const result = await shell.openPath(filePath);
      if (result) {
        return { success: false, error: result };
      }
      return { success: true };
    } catch (error) {
      return { success: false, error: error.message };
    }
  });

  // ==================== CONFIG HANDLERS ====================

  ipcMain.handle('get-config', () => {
    try {
      return { success: true, data: getConfig() };
    } catch (error) {
      logError('Failed to get config', error);
      return { success: false, error: error.message };
    }
  });

  ipcMain.handle('update-config', (_, newConfig) => {
    try {
      const updated = updateConfig(newConfig);
      return { success: true, data: updated };
    } catch (error) {
      logError('Failed to update config', error);
      return { success: false, error: error.message };
    }
  });

  // ==================== DASHBOARD HANDLERS ====================

  // FR-1.1 to FR-1.4: Dashboard statistics
  ipcMain.handle('get-dashboard-stats', () => {
    try {
      // FR-1.1: Total fish types count
      const fishCount = getStmt(
        'dashboard_fish_count',
        'SELECT COUNT(*) as count FROM fish_inventory'
      ).get();

      // FR-1.2: Total inventory value (Exact value from active FIFO batches)
      const inventoryValue = getStmt(
        'dashboard_inv_value',
        `SELECT COALESCE(SUM(remaining_quantity * purchase_price), 0) as value
                FROM restock_history`
      ).get();

      // FR-1.3: Today's revenue
      const today = new Date().toISOString().split('T')[0];
      const todayRevenue = getStmt(
        'dashboard_today_rev',
        `SELECT COALESCE(SUM(total_amount), 0) as revenue
                FROM invoices
                WHERE date(created_at) = date(?)`
      ).get(today);

      // FR-1.4: Today's transaction count
      const todayTransactions = getStmt(
        'dashboard_today_txn',
        `SELECT COUNT(*) as count
                FROM invoices
                WHERE date(created_at) = date(?)`
      ).get(today);

      return {
        success: true,
        data: {
          fishTypeCount: fishCount.count,
          inventoryValue: inventoryValue.value,
          todayRevenue: todayRevenue.revenue,
          todayTransactions: todayTransactions.count
        }
      };
    } catch (error) {
      logError('Failed to get dashboard stats', error);
      return { success: false, error: error.message };
    }
  });

  // FR-1.5: Recent activity feed
  ipcMain.handle('get-recent-activity', () => {
    try {
      const activities = getStmt(
        'recent_activity',
        `SELECT * FROM activity_log
                ORDER BY created_at DESC
                LIMIT 20`
      ).all();
      return { success: true, data: activities };
    } catch (error) {
      logError('Failed to get recent activity', error);
      return { success: false, error: error.message };
    }
  });

  // FR-1.6 to FR-1.8: Low stock items
  ipcMain.handle('get-low-stock-items', () => {
    try {
      const thresholds = getStockThresholds();
      const items = getDb()
        .prepare(
          `
                SELECT *, ROUND(quantity, 2) as quantity,
                    CASE 
                        WHEN quantity <= ? THEN 'critical'
                        WHEN quantity <= ? THEN 'warning'
                        ELSE 'ok'
                    END as alert_level
                FROM fish_inventory 
                WHERE quantity <= ?
                ORDER BY quantity ASC
            `
        )
        .all(
          thresholds.criticalThreshold,
          thresholds.warningThreshold,
          thresholds.warningThreshold
        );
      return { success: true, data: items, thresholds };
    } catch (error) {
      logError('Failed to get low stock items', error);
      return { success: false, error: error.message };
    }
  });

  // ==================== INVENTORY HANDLERS ====================

  // FR-2.8, FR-2.9: Get all fish with pagination
  ipcMain.handle('get-all-fish', (_, page = 1, pageSize = 50) => {
    try {
      page = Math.max(1, Math.floor(Number(page) || 1));
      pageSize = Math.min(200, Math.max(1, Math.floor(Number(pageSize) || 50)));
      const db = getDb();
      const offset = (page - 1) * pageSize;

      const items = db
        .prepare(
          `
                SELECT fi.*, ROUND(fi.quantity, 2) as quantity,
                    COALESCE(rv.fifo_value, 0) as fifo_value
                FROM fish_inventory fi
                LEFT JOIN (
                    SELECT fish_id, SUM(remaining_quantity * purchase_price) as fifo_value
                    FROM restock_history
                    GROUP BY fish_id
                ) rv ON rv.fish_id = fi.id
                ORDER BY fi.name ASC
                LIMIT ? OFFSET ?
            `
        )
        .all(pageSize, offset);

      const totalCount = db.prepare('SELECT COUNT(*) as count FROM fish_inventory').get();

      // FR-2.18: Total inventory value (Exact value from active FIFO batches)
      const totalValue = db
        .prepare(
          `
                SELECT COALESCE(SUM(remaining_quantity * purchase_price), 0) as value
                FROM restock_history
            `
        )
        .get();

      return {
        success: true,
        data: {
          items,
          pagination: {
            page,
            pageSize,
            totalItems: totalCount.count,
            totalPages: Math.ceil(totalCount.count / pageSize)
          },
          totalValue: totalValue.value
        }
      };
    } catch (error) {
      logError('Failed to get all fish', error);
      return { success: false, error: error.message };
    }
  });

  // FR-2.10 to FR-2.12: Search fish by name (supports English and Urdu)
  ipcMain.handle('search-fish', (_, query, page = 1, pageSize = 50) => {
    try {
      if (!query || typeof query !== 'string') {
        return { success: false, error: 'Search query must be a non-empty string.' };
      }
      page = Math.max(1, Math.floor(Number(page) || 1));
      pageSize = Math.min(200, Math.max(1, Math.floor(Number(pageSize) || 50)));
      const db = getDb();
      const offset = (page - 1) * pageSize;
      const searchQuery = `%${query}%`;

      const items = db
        .prepare(
          `
                SELECT fi.*, ROUND(fi.quantity, 2) as quantity,
                    COALESCE(rv.fifo_value, 0) as fifo_value
                FROM fish_inventory fi
                LEFT JOIN (
                    SELECT fish_id, SUM(remaining_quantity * purchase_price) as fifo_value
                    FROM restock_history
                    GROUP BY fish_id
                ) rv ON rv.fish_id = fi.id
                WHERE fi.name LIKE ? COLLATE NOCASE
                ORDER BY fi.name ASC
                LIMIT ? OFFSET ?
            `
        )
        .all(searchQuery, pageSize, offset);

      const totalCount = db
        .prepare(
          `
                SELECT COUNT(*) as count FROM fish_inventory
                WHERE name LIKE ? COLLATE NOCASE
            `
        )
        .get(searchQuery);

      const totalValue = db
        .prepare(
          `
                SELECT COALESCE(SUM(r.remaining_quantity * r.purchase_price), 0) as value
                FROM restock_history r
                JOIN fish_inventory f ON r.fish_id = f.id
                WHERE f.name LIKE ? COLLATE NOCASE
            `
        )
        .get(searchQuery);

      return {
        success: true,
        data: {
          items,
          pagination: {
            page,
            pageSize,
            totalItems: totalCount.count,
            totalPages: Math.ceil(totalCount.count / pageSize)
          },
          totalValue: totalValue.value
        }
      };
    } catch (error) {
      logError('Failed to search fish', error);
      return { success: false, error: error.message };
    }
  });

  // FR-2.1, FR-2.2, FR-2.7: Add new fish (name only — pricing is dynamic)
  ipcMain.handle('add-fish', async (event, fishData) => {
    try {
      const validationError = await validateFishData(fishData);
      if (validationError) {
        return { success: false, error: validationError };
      }

      const db = getDb();

      // FR-2.7: Check for duplicate names
      const existing = db
        .prepare('SELECT id FROM fish_inventory WHERE name = ? COLLATE NOCASE')
        .get(fishData.name.trim());
      if (existing) {
        return { success: false, error: 'A fish with this name already exists' };
      }

      const stmt = db.prepare(`
                INSERT INTO fish_inventory (name, quantity, unit_type, purchase_price)
                VALUES (?, ?, ?, ?)
            `);
      // Initialize with 0 quantity and 0 purchase price. Unit type is always 'kg'
      const result = stmt.run(
        fishData.name.trim(),
        0, // quantity
        'kg', // unit_type
        0 // purchase_price
      );

      logInventory('ADD', { id: result.lastInsertRowid, ...fishData });
      logActivityToDb(
        'ADD_FISH',
        JSON.stringify({ key: 'activity.addFish', params: { name: fishData.name } }),
        'fish',
        result.lastInsertRowid
      );

      return { success: true, data: { id: result.lastInsertRowid } };
    } catch (error) {
      logError('Failed to add fish', error);
      return { success: false, error: error.message };
    }
  });

  // FR-2.4: Update fish (name only — pricing is dynamic)
  ipcMain.handle('update-fish', async (event, id, fishData) => {
    try {
      const idErr = validateId(id, 'Fish ID');
      if (idErr) return { success: false, error: idErr };

      const validationError = await validateFishData(fishData);
      if (validationError) {
        return { success: false, error: validationError };
      }

      const db = getDb();

      // Check for duplicate names (excluding current item)
      const existing = db
        .prepare('SELECT id FROM fish_inventory WHERE name = ? COLLATE NOCASE AND id != ?')
        .get(fishData.name.trim(), id);
      if (existing) {
        return { success: false, error: 'A fish with this name already exists' };
      }

      const stmt = db.prepare(`
                UPDATE fish_inventory 
                SET name = ?, updated_at = CURRENT_TIMESTAMP
                WHERE id = ?
            `);
      // Only update name
      stmt.run(fishData.name.trim(), id);

      logInventory('UPDATE', { id, ...fishData });
      logActivityToDb(
        'UPDATE_FISH',
        JSON.stringify({ key: 'activity.updateFish', params: { name: fishData.name } }),
        'fish',
        id
      );

      return { success: true };
    } catch (error) {
      logError('Failed to update fish', error);
      return { success: false, error: error.message };
    }
  });

  // New Feature: Supplier Management with Aggregated Metrics
  ipcMain.handle('get-suppliers', () => {
    try {
      const db = getDb();
      const suppliers = db
        .prepare(
          `
                SELECT 
                    s.*,
                    COUNT(rh.id) as total_restocks,
                    COALESCE(SUM(rh.total_amount), 0) as total_spent,
                    MAX(rh.restock_date) as last_restock_date
                FROM suppliers s
                LEFT JOIN restock_history rh ON s.id = rh.supplier_id
                GROUP BY s.id
                ORDER BY s.name ASC
            `
        )
        .all();
      return { success: true, data: suppliers };
    } catch (error) {
      logError('Failed to get suppliers', error);
      return { success: false, error: error.message };
    }
  });

  ipcMain.handle('add-supplier', (event, data) => {
    try {
      const validationError = validateSupplierData(data);
      if (validationError) {
        return { success: false, error: validationError };
      }

      const db = getDb();

      const stmt = db.prepare(`
                INSERT INTO suppliers (name, mobile, shop_name, address)
                VALUES (?, ?, ?, ?)
            `);
      const result = stmt.run(
        data.name.trim(),
        data.mobile || null,
        data.shop_name || null,
        data.address || null
      );

      logActivityToDb(
        'ADD_SUPPLIER',
        JSON.stringify({ key: 'activity.addSupplier', params: { name: data.name } }),
        'supplier',
        result.lastInsertRowid
      );
      return { success: true, data: { id: result.lastInsertRowid } };
    } catch (error) {
      logError('Failed to add supplier', error);
      return { success: false, error: error.message };
    }
  });

  ipcMain.handle('update-supplier', async (event, id, data) => {
    try {
      const idErr = validateId(id, 'Supplier ID');
      if (idErr) return { success: false, error: idErr };

      const validationError = validateSupplierData(data);
      if (validationError) {
        return { success: false, error: validationError };
      }

      const db = getDb();
      if (!data.name || data.name.trim() === '') {
        return { success: false, error: 'Supplier name is required' };
      }

      const stmt = db.prepare(`
                UPDATE suppliers 
                SET name = ?, mobile = ?, shop_name = ?, address = ?, updated_at = CURRENT_TIMESTAMP
                WHERE id = ?
            `);
      stmt.run(
        data.name.trim(),
        data.mobile || null,
        data.shop_name || null,
        data.address || null,
        id
      );

      logActivityToDb(
        'UPDATE_SUPPLIER',
        JSON.stringify({ key: 'activity.updateSupplier', params: { name: data.name } }),
        'supplier',
        id
      );
      return { success: true };
    } catch (error) {
      logError('Failed to update supplier', error);
      return { success: false, error: error.message };
    }
  });

  ipcMain.handle('delete-supplier', (_, id) => {
    try {
      const idErr = validateId(id, 'Supplier ID');
      if (idErr) return { success: false, error: idErr };

      const db = getDb();

      // Check if supplier has any restock history
      const restockCount = db
        .prepare('SELECT COUNT(*) as count FROM restock_history WHERE supplier_id = ?')
        .get(id);
      if (restockCount.count > 0) {
        return { success: false, error: 'Cannot delete supplier with associated restock records.' };
      }

      const supplier = db.prepare('SELECT name FROM suppliers WHERE id = ?').get(id);
      if (!supplier) {
        return { success: false, error: 'Supplier not found' };
      }

      db.prepare('DELETE FROM suppliers WHERE id = ?').run(id);

      logActivityToDb(
        'DELETE_SUPPLIER',
        JSON.stringify({ key: 'activity.deleteSupplier', params: { name: supplier.name } }),
        'supplier',
        id
      );
      return { success: true };
    } catch (error) {
      logError('Failed to delete supplier', error);
      return { success: false, error: error.message };
    }
  });

  // New Feature: Restock Fish (Specific Activity Log)
  ipcMain.handle('restock-fish', async (event, id, amount, purchasePrice, supplierId) => {
    try {
      const idErr = validateId(id, 'Fish ID');
      if (idErr) return { success: false, error: idErr };

      if (!amount || amount <= 0)
        return { success: false, error: 'Restock amount must be greater than 0' };
      if (!purchasePrice || purchasePrice <= 0)
        return { success: false, error: 'Purchase price must be greater than 0' };

      const db = getDb();

      const fish = db.prepare('SELECT * FROM fish_inventory WHERE id = ?').get(id);
      if (!fish) {
        return { success: false, error: 'Fish not found' };
      }

      const newQuantity = fish.quantity + amount;

      // Calculate Weighted Average Cost (WAC)
      const currentTotalValue = fish.quantity * fish.purchase_price;
      const restockTotalValue = amount * purchasePrice;
      const newTotalValue = currentTotalValue + restockTotalValue;
      let newPurchasePrice = newQuantity > 0 ? newTotalValue / newQuantity : 0;
      // Round to whole numbers (0 decimals)
      newPurchasePrice = Math.round(newPurchasePrice);

      const stmt = db.prepare(`
                UPDATE fish_inventory 
                SET quantity = ?, purchase_price = ?, updated_at = CURRENT_TIMESTAMP
                WHERE id = ?
            `);
      stmt.run(newQuantity, newPurchasePrice, id);

      logInventory('RESTOCK', {
        id,
        name: fish.name,
        added: amount,
        newQuantity,
        newPurchasePrice
      });

      // Format amount to remove decimals if whole number, or max 2 if float
      const formattedAmount =
        Number(amount) % 1 === 0 ? Number(amount).toFixed(0) : Number(amount).toFixed(2);

      logActivityToDb(
        'RESTOCK',
        JSON.stringify({
          key: 'activity.restockLog',
          params: { quantity: formattedAmount, name: fish.name, price: Math.round(purchasePrice) }
        }),
        'fish',
        id
      );

      // Always record into restock_history as a FIFO cost batch
      const totalAmount = Math.round(amount * purchasePrice);
      const historyStmt = db.prepare(`
                INSERT INTO restock_history (supplier_id, fish_id, fish_name, quantity, remaining_quantity, purchase_price, total_amount)
                VALUES (?, ?, ?, ?, ?, ?, ?)
            `);
      historyStmt.run(
        supplierId || null,
        id,
        fish.name,
        amount,
        amount,
        purchasePrice,
        totalAmount
      );

      return { success: true, data: { newQuantity } };
    } catch (error) {
      logError('Failed to restock fish', error);
      return { success: false, error: error.message };
    }
  });

  // FR-2.5, FR-2.6: Delete fish
  ipcMain.handle('delete-fish', (_, id) => {
    try {
      const idErr = validateId(id, 'Fish ID');
      if (idErr) return { success: false, error: idErr };

      const db = getDb();

      // FR-2.6: Check for associated sales
      const salesCount = db
        .prepare('SELECT COUNT(*) as count FROM sales WHERE fish_id = ?')
        .get(id);
      if (salesCount.count > 0) {
        return {
          success: false,
          error: 'Cannot delete fish with associated sales records. This fish has been sold before.'
        };
      }

      // Get fish name for activity log
      const fish = db.prepare('SELECT name FROM fish_inventory WHERE id = ?').get(id);
      if (!fish) {
        return { success: false, error: 'Fish not found' };
      }

      db.prepare('DELETE FROM fish_inventory WHERE id = ?').run(id);

      logInventory('DELETE', { id, name: fish.name });
      logActivityToDb(
        'DELETE_FISH',
        JSON.stringify({ key: 'activity.deleteFish', params: { name: fish.name } }),
        'fish',
        id
      );

      return { success: true };
    } catch (error) {
      logError('Failed to delete fish', error);
      return { success: false, error: error.message };
    }
  });

  // ==================== SALES HANDLERS ====================

  // FR-3.8, FR-3.10: Check stock availability
  ipcMain.handle('check-stock', (_, fishId) => {
    try {
      const idErr = validateId(fishId, 'Fish ID');
      if (idErr) return { success: false, error: idErr };

      const fish = getDb()
        .prepare('SELECT id, name, quantity, unit_type FROM fish_inventory WHERE id = ?')
        .get(fishId);
      if (!fish) {
        return { success: false, error: 'Fish not found' };
      }
      return { success: true, data: fish };
    } catch (error) {
      logError('Failed to check stock', error);
      return { success: false, error: error.message };
    }
  });

  // FR-3.1 to FR-3.9: Advanced Transaction Processing with FIFO limits
  ipcMain.handle('record-transaction', async (event, data) => {
    try {
      const validationError = await validateTransactionData(data);
      if (validationError) {
        return { success: false, error: validationError };
      }

      logSale(`Processing transaction with ${data.items.length} items`);
      const db = getDb();

      if (!data.items || !Array.isArray(data.items) || data.items.length === 0) {
        return { success: false, error: 'No items in transaction' };
      }

      // 1. Pre-validation loop
      for (const item of data.items) {
        const fish = db
          .prepare('SELECT quantity, unit_type, name FROM fish_inventory WHERE id = ?')
          .get(item.fish_id);
        if (!fish) {
          return { success: false, error: `Fish ID ${item.fish_id} not found` };
        }
        if (item.quantity > fish.quantity) {
          return {
            success: false,
            error: `Insufficient stock for ${fish.name}. Available: ${fish.quantity}`
          };
        }
      }

      // 2. Atomic Transaction
      const transaction = db.transaction(() => {
        let totalRecall = 0;
        let totalTransactionProfit = 0;
        let saleItemsData = [];

        // First pass: calculate everything
        for (const item of data.items) {
          const fish = db.prepare('SELECT * FROM fish_inventory WHERE id = ?').get(item.fish_id);
          // Sale price is dynamic — comes from the cart payload
          const salePrice = Number(item.selling_price) || 0;
          const totalAmount = item.quantity * salePrice;

          // FIFO exact profit calculation
          let remainingQty = item.quantity;
          let exactTotalCost = 0;

          const batches = db
            .prepare(
              'SELECT id, remaining_quantity, purchase_price FROM restock_history WHERE fish_id = ? AND remaining_quantity > 0 ORDER BY restock_date ASC'
            )
            .all(item.fish_id);
          for (const batch of batches) {
            if (remainingQty <= 0) break;
            const deductAmount = Math.min(batch.remaining_quantity, remainingQty);
            exactTotalCost += deductAmount * batch.purchase_price;
            remainingQty -= deductAmount;
            db.prepare(
              'UPDATE restock_history SET remaining_quantity = remaining_quantity - ? WHERE id = ?'
            ).run(deductAmount, batch.id);
          }
          if (remainingQty > 0) exactTotalCost += remainingQty * fish.purchase_price;
          const profit = totalAmount - exactTotalCost;

          // Update Stock
          db.prepare(
            'UPDATE fish_inventory SET quantity = quantity - ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?'
          ).run(item.quantity, item.fish_id);

          saleItemsData.push({
            fish_id: item.fish_id,
            fish_name: fish.name,
            quantity: item.quantity,
            unit_price: salePrice,
            purchase_price: fish.purchase_price,
            total_amount: totalAmount,
            profit: profit
          });

          totalRecall += totalAmount;
          totalTransactionProfit += profit;
        }

        // Apply per-invoice discount
        const discount = Math.max(0, Number(data.discount) || 0);
        const invoiceTotalAmount = totalRecall - discount;
        const invoiceTotalProfit = totalTransactionProfit - discount;

        // Create Invoice
        const invoiceNumber = generateInvoiceNumber(db);
        const invoiceResult = db
          .prepare(
            `
                    INSERT INTO invoices (invoice_number, total_amount, total_profit, is_online_payment, discount)
                    VALUES (?, ?, ?, ?, ?)
                `
          )
          .run(
            invoiceNumber,
            invoiceTotalAmount,
            invoiceTotalProfit,
            data.isOnlinePayment ? 1 : 0,
            discount
          );
        const invoiceId = invoiceResult.lastInsertRowid;

        // Insert into sales table
        const insertSale = db.prepare(`
                    INSERT INTO sales (invoice_id, fish_id, fish_name, quantity, unit_price, purchase_price, total_amount, profit)
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                `);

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

        return { invoiceId, totalRecall: invoiceTotalAmount, invoiceNumber, discount };
      });

      const result = transaction();

      // FIX: Log activity for dashboard
      logActivityToDb(
        'SALE',
        JSON.stringify({
          key: 'activity.saleInvoice',
          params: { num: result.invoiceNumber, count: data.items.length }
        }),
        'invoice',
        result.invoiceId
      );

      logInfo(
        `Transaction recorded: ${data.items.length} items, Total: ${result.totalRecall}, Invoice: ${result.invoiceNumber}`
      );

      return { success: true, data: result };
    } catch (error) {
      logError('Failed to record transaction', error);
      return { success: false, error: error.message };
    }
  });

  // FR-3.12 to FR-3.14: Get today's sales
  ipcMain.handle('get-today-sales', () => {
    try {
      const now = new Date();
      const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
      const db = getDb();

      const sales = db
        .prepare(
          `
                SELECT s.*, fi.unit_type, i.invoice_number, i.created_at as sale_date
                FROM sales s
                JOIN invoices i ON s.invoice_id = i.id
                LEFT JOIN fish_inventory fi ON s.fish_id = fi.id
                WHERE date(i.created_at, 'localtime') = date(?)
                ORDER BY i.created_at DESC
            `
        )
        .all(today);

      // Consolidated revenue + profit query (was 2 separate queries)
      const totals = db
        .prepare(
          `
                SELECT
                    COALESCE(SUM(total_amount), 0) as totalRevenue,
                    COALESCE(SUM(total_profit), 0) as totalProfit
                FROM invoices
                WHERE date(created_at, 'localtime') = date(?)
            `
        )
        .get(today);

      return {
        success: true,
        data: {
          sales,
          totalRevenue: totals.totalRevenue,
          totalProfit: totals.totalProfit
        }
      };
    } catch (error) {
      logError('Failed to get today sales', error);
      return { success: false, error: error.message };
    }
  });

  // ==================== REPORTS HANDLERS ====================

  // FR-4.1 to FR-4.7: Daily sales report
  ipcMain.handle('get-daily-report', (_, date) => {
    try {
      const dateErr = validateDate(date, 'Report date');
      if (dateErr) return { success: false, error: dateErr };

      const db = getDb();

      // FR-4.2: Total revenue
      const revenue = db
        .prepare(
          `
                SELECT COALESCE(SUM(total_amount), 0) as total 
                FROM invoices 
                WHERE date(created_at, 'localtime') = date(?)
            `
        )
        .get(date);

      // FR-4.3: Transaction count
      const transactionCount = db
        .prepare(
          `
                SELECT COUNT(*) as count 
                FROM invoices 
                WHERE date(created_at, 'localtime') = date(?)
            `
        )
        .get(date);

      // FR-4.4: Total profit
      const profit = db
        .prepare(
          `
                SELECT COALESCE(SUM(total_profit), 0) as total 
                FROM invoices 
                WHERE date(created_at, 'localtime') = date(?)
            `
        )
        .get(date);

      // Invoice-wise details instead of fish-wise
      const invoices = db
        .prepare(
          `
                SELECT 
                    id,
                    invoice_number,
                    created_at,
                    total_amount,
                    total_profit,
                    is_online_payment,
                    COALESCE(discount, 0) as discount
                FROM invoices
                WHERE date(created_at, 'localtime') = date(?)
                ORDER BY created_at DESC
            `
        )
        .all(date);

      return {
        success: true,
        data: {
          date,
          totalRevenue: revenue.total,
          transactionCount: transactionCount.count,
          totalProfit: profit.total,
          invoices
        }
      };
    } catch (error) {
      logError('Failed to get daily report', error);
      return { success: false, error: error.message };
    }
  });

  // New Feature: Lifetime Sales Report
  ipcMain.handle('get-sales-report', (_, filter = 'all') => {
    try {
      const validFilters = ['all', 'week', 'month', 'year'];
      if (!validFilters.includes(filter)) filter = 'all';

      const db = getDb();
      let dateCondition = '';

      // Calculate date condition based on filter
      if (filter === 'week') {
        dateCondition = "WHERE created_at >= date('now', '-7 days')";
      } else if (filter === 'month') {
        dateCondition = "WHERE created_at >= date('now', '-1 month')";
      } else if (filter === 'year') {
        dateCondition = "WHERE created_at >= date('now', '-1 year')";
      }
      // 'all' implies no WHERE clause (or WHERE 1=1 technically, but empty string works if we prepend WHERE only when needed)

      // Query for summary stats
      const statsQuery = `
                SELECT 
                    COALESCE(SUM(total_amount), 0) as totalRevenue,
                    COALESCE(SUM(total_profit), 0) as totalProfit,
                    COUNT(*) as transactionCount
                FROM invoices 
                ${dateCondition}
            `;
      const stats = db.prepare(statsQuery).get();

      // Query for sales list (Now fetching invoices)
      const salesQuery = `
                SELECT 
                    id,
                    invoice_number,
                    total_amount,
                    total_profit as profit,
                    created_at as sale_date,
                    is_online_payment,
                    COALESCE(discount, 0) as discount
                FROM invoices 
                ${dateCondition}
                ORDER BY created_at DESC
            `;
      const sales = db.prepare(salesQuery).all();

      return {
        success: true,
        data: {
          filter,
          totalRevenue: stats.totalRevenue,
          totalProfit: stats.totalProfit,
          transactionCount: stats.transactionCount,
          sales
        }
      };
    } catch (error) {
      logError('Failed to get sales report', error);
      return { success: false, error: error.message };
    }
  });

  // FR-4.8 to FR-4.11: Inventory report
  ipcMain.handle('get-inventory-report', () => {
    try {
      const db = getDb();
      const thresholds = getStockThresholds();

      // FR-4.9: Total inventory value (based on purchase price / cost)
      const totalValue = db
        .prepare(
          `
                SELECT COALESCE(SUM(quantity * purchase_price), 0) as value 
                FROM fish_inventory
            `
        )
        .get();

      // FR-4.10: Total quantity
      const totalQuantity = db
        .prepare(
          `
                SELECT ROUND(COALESCE(SUM(quantity), 0), 2) as total 
                FROM fish_inventory
            `
        )
        .get();

      // All items with valuation (based on purchase price / cost)
      const items = db
        .prepare(
          `
                SELECT *, ROUND(quantity, 2) as quantity, (quantity * purchase_price) as item_value,
                    CASE 
                        WHEN quantity = 0 THEN 'out_of_stock'
                        WHEN quantity <= ? THEN 'critical'
                        WHEN quantity <= ? THEN 'low'
                        WHEN quantity < 50 THEN 'adequate'
                        ELSE 'good'
                    END as stock_status
                FROM fish_inventory 
                ORDER BY name ASC
            `
        )
        .all(thresholds.criticalThreshold, thresholds.warningThreshold);

      // FR-4.11: Low stock items
      const lowStockItems = items.filter(
        (item) =>
          item.stock_status === 'critical' ||
          item.stock_status === 'low' ||
          item.stock_status === 'out_of_stock'
      );

      return {
        success: true,
        data: {
          totalValue: totalValue.value,
          totalQuantity: totalQuantity.total,
          itemCount: items.length,
          items,
          lowStockItems
        }
      };
    } catch (error) {
      logError('Failed to get inventory report', error);
      return { success: false, error: error.message };
    }
  });

  // New Feature: Supplier Restock Report
  ipcMain.handle('get-supplier-report', (_, filter = 'all') => {
    try {
      const validFilters = ['all', 'week', 'month', 'year'];
      if (!validFilters.includes(filter)) filter = 'all';

      const db = getDb();
      let dateCondition = '';

      if (filter === 'week') {
        dateCondition = "WHERE rh.restock_date >= date('now', '-7 days')";
      } else if (filter === 'month') {
        dateCondition = "WHERE rh.restock_date >= date('now', '-1 month')";
      } else if (filter === 'year') {
        dateCondition = "WHERE rh.restock_date >= date('now', '-1 year')";
      }

      // Summary Stats
      const statsQuery = `
                SELECT 
                    COALESCE(SUM(rh.total_amount), 0) as totalSpend,
                    COUNT(*) as restockCount
                FROM restock_history rh
                ${dateCondition}
            `;
      const stats = db.prepare(statsQuery).get();

      // Detailed List
      const restocksQuery = `
                SELECT 
                    rh.id,
                    rh.restock_date,
                    s.name as supplier_name,
                    rh.fish_name,
                    ROUND(rh.quantity, 2) as quantity,
                    rh.purchase_price,
                    rh.total_amount
                FROM restock_history rh
                LEFT JOIN suppliers s ON rh.supplier_id = s.id
                ${dateCondition}
                ORDER BY rh.restock_date DESC
            `;
      const restocks = db.prepare(restocksQuery).all();

      return {
        success: true,
        data: {
          filter,
          totalSpend: stats.totalSpend,
          restockCount: stats.restockCount,
          restocks
        }
      };
    } catch (error) {
      logError('Failed to get supplier report', error);
      return { success: false, error: error.message };
    }
  });

  // FR-4.12 to FR-4.14: Export to CSV
  ipcMain.handle('export-csv', async (event, type, date, filter) => {
    try {
      const db = getDb();
      let defaultFileName = '';
      let exportData = [];

      if (type === 'daily') {
        // Daily sales report — line-item detail per invoice
        const sales = db
          .prepare(
            `
                    SELECT 
                        i.invoice_number as "Invoice #",
                        datetime(i.created_at, 'localtime') as "Date/Time",
                        s.fish_name as "Fish Name",
                        ROUND(s.quantity, 2) as "Qty (KG)",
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
                    WHERE date(i.created_at, 'localtime') = date(?)
                    ORDER BY i.created_at DESC, s.id ASC
                `
          )
          .all(date);

        if (sales.length === 0) {
          return { success: false, error: 'No sales data for this date' };
        }

        exportData = sales;
        defaultFileName = `FishShop_DailySales_${date}.csv`;
      } else if (type === 'inventory') {
        // Inventory report — with stock status and timestamps
        const thresholds = getStockThresholds();
        const items = db
          .prepare(
            `
                    SELECT 
                        name as "Fish Name",
                        ROUND(quantity, 2) as "Quantity",
                        unit_type as "Unit",
                        ROUND(purchase_price, 2) as "Purchase Price",
                        ROUND(quantity * purchase_price, 2) as "Stock Value",
                        CASE 
                            WHEN quantity = 0 THEN 'Out of Stock'
                            WHEN quantity <= ? THEN 'Critical'
                            WHEN quantity <= ? THEN 'Low'
                            WHEN quantity < 50 THEN 'Adequate'
                            ELSE 'Good'
                        END as "Stock Status",
                        datetime(created_at, 'localtime') as "Date Added",
                        datetime(updated_at, 'localtime') as "Last Updated"
                    FROM fish_inventory 
                    ORDER BY name ASC
                `
          )
          .all(thresholds.criticalThreshold, thresholds.warningThreshold);

        if (items.length === 0) {
          return { success: false, error: 'No inventory data' };
        }

        exportData = items;
        const today = new Date().toISOString().split('T')[0];
        defaultFileName = `FishShop_Inventory_${today}.csv`;
      } else if (type === 'supplier') {
        // Supplier Restock Report — respects date filter
        let dateCondition = '';
        if (filter === 'week') {
          dateCondition = "WHERE rh.restock_date >= date('now', '-7 days')";
        } else if (filter === 'month') {
          dateCondition = "WHERE rh.restock_date >= date('now', '-1 month')";
        } else if (filter === 'year') {
          dateCondition = "WHERE rh.restock_date >= date('now', '-1 year')";
        }

        const restocks = db
          .prepare(
            `
                    SELECT 
                        datetime(rh.restock_date, 'localtime') as "Restock Date",
                        COALESCE(s.name, 'N/A') as "Supplier Name",
                        rh.fish_name as "Fish Name",
                        ROUND(rh.quantity, 2) as "Quantity (KG)",
                        ROUND(rh.purchase_price, 2) as "Unit Price",
                        ROUND(rh.total_amount, 2) as "Total Amount"
                    FROM restock_history rh
                    LEFT JOIN suppliers s ON rh.supplier_id = s.id
                    ${dateCondition}
                    ORDER BY rh.restock_date DESC
                `
          )
          .all();

        if (restocks.length === 0) {
          return { success: false, error: 'No supplier restock data' };
        }

        exportData = restocks;
        const today = new Date().toISOString().split('T')[0];
        defaultFileName = `FishShop_SupplierReport_${today}.csv`;
      } else if (type === 'lifetime') {
        // Sales History — line-item detail with date filter
        let dateCondition = '';
        if (filter === 'week') {
          dateCondition = "WHERE i.created_at >= date('now', '-7 days')";
        } else if (filter === 'month') {
          dateCondition = "WHERE i.created_at >= date('now', '-1 month')";
        } else if (filter === 'year') {
          dateCondition = "WHERE i.created_at >= date('now', '-1 year')";
        }

        const sales = db
          .prepare(
            `
                    SELECT 
                        i.invoice_number as "Invoice #",
                        datetime(i.created_at, 'localtime') as "Date/Time",
                        s.fish_name as "Fish Name",
                        ROUND(s.quantity, 2) as "Qty (KG)",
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
                    ${dateCondition}
                    ORDER BY i.created_at DESC, s.id ASC
                `
          )
          .all();

        if (sales.length === 0) {
          return { success: false, error: 'No sales history data for selected period' };
        }

        exportData = sales;
        const today = new Date().toISOString().split('T')[0];
        const filterLabel = filter === 'all' ? 'AllTime' : filter;
        defaultFileName = `FishShop_SalesHistory_${filterLabel}_${today}.csv`;
      } else if (type === 'performance') {
        // Product Performance — aggregated stats per fish
        let dateCondition = '';
        if (filter === 'week') {
          dateCondition = "WHERE i.created_at >= date('now', '-7 days')";
        } else if (filter === 'month') {
          dateCondition = "WHERE i.created_at >= date('now', '-1 month')";
        } else if (filter === 'year') {
          dateCondition = "WHERE i.created_at >= date('now', '-1 year')";
        }

        const products = db
          .prepare(
            `
                    SELECT 
                        s.fish_name as "Fish Name",
                        ROUND(SUM(s.quantity), 2) as "Total Qty Sold",
                        ROUND(SUM(s.total_amount), 2) as "Total Revenue",
                        ROUND(SUM(s.profit), 2) as "Total Profit",
                        COUNT(DISTINCT s.invoice_id) as "Transactions",
                        ROUND(AVG(s.quantity), 2) as "Avg Qty/Sale",
                        ROUND(AVG(s.unit_price), 2) as "Avg Unit Price"
                    FROM sales s
                    JOIN invoices i ON s.invoice_id = i.id
                    ${dateCondition}
                    GROUP BY s.fish_id, s.fish_name
                    ORDER BY SUM(s.total_amount) DESC
                `
          )
          .all();

        if (products.length === 0) {
          return { success: false, error: 'No product performance data for selected period' };
        }

        exportData = products;
        const today = new Date().toISOString().split('T')[0];
        const filterLabel = filter === 'all' ? 'AllTime' : filter;
        defaultFileName = `FishShop_ProductPerformance_${filterLabel}_${today}.csv`;
      } else {
        return { success: false, error: 'Invalid export type' };
      }

      // Using worker threads to build the CSV string to avoid blocking the UI thread
      return new Promise((resolve) => {
        const workerPath = path.join(__dirname, 'workers', 'export-worker.js');
        const worker = new Worker(workerPath);

        worker.postMessage({ type, data: exportData, date });

        worker.on('message', async (result) => {
          if (result.success) {
            try {
              const { filePath, canceled } = await dialog.showSaveDialog({
                title: 'Export Report',
                defaultPath: path.join(app.getPath('documents'), defaultFileName),
                filters: [{ name: 'CSV Files', extensions: ['csv'] }]
              });

              if (canceled || !filePath) {
                resolve({ success: false, error: 'Export cancelled' });
                return;
              }

              fs.writeFileSync(filePath, '\uFEFF' + result.csvContent, 'utf8');
              logInfo(`Exported ${type} report to ${filePath}`);
              logActivityToDb(
                'EXPORT',
                JSON.stringify({
                  key: 'activity.exportReport',
                  params: { type, fileName: path.basename(filePath) }
                }),
                'report',
                null
              );

              resolve({ success: true, data: { filePath } });
            } catch (err) {
              resolve({ success: false, error: err.message });
            }
          } else {
            resolve({ success: false, error: result.error });
          }
        });

        worker.on('error', (error) => {
          logError('Worker error', error);
          resolve({ success: false, error: 'Export process encountered a fatal error' });
        });
      });
    } catch (error) {
      logError('Failed to export CSV', error);
      return { success: false, error: error.message };
    }
  });

  // ==================== PRINTING HANDLERS ====================

  // Print receipt using system printer
  ipcMain.handle('print-receipt', async (event, invoiceId, opts) => {
    try {
      if (!invoiceId) {
        return { success: false, error: 'Invoice ID is required' };
      }

      const db = getDb();
      const invoiceData = db.prepare('SELECT * FROM invoices WHERE id = ?').get(invoiceId);

      if (!invoiceData) {
        return { success: false, error: `Invoice not found for ID: ${invoiceId}` };
      }

      const items = db
        .prepare(
          `
                SELECT s.* 
                FROM sales s 
                WHERE s.invoice_id = ?
            `
        )
        .all(invoiceId);

      if (!items || items.length === 0) {
        return { success: false, error: `No items found for invoice: ${invoiceId}` };
      }

      // Merge shop config with opts
      const config = getConfig();
      const printOpts = {
        ...opts,
        shop: opts.shop || config.shop || {}
      };

      // Generate receipt HTML
      const html = generateReceiptHtml(invoiceData, items, printOpts);

      // Generate PDF and open in system viewer for preview + print
      await printReceiptHtml(html, items.length, invoiceData.invoice_number);

      logInfo(`Receipt printed for invoice: ${invoiceData.invoice_number}`);
      return { success: true };
    } catch (error) {
      logError('Failed to print receipt', error);
      return { success: false, error: error.message };
    }
  });

  // ==================== ANALYTICS HANDLERS ====================

  // Product performance report
  ipcMain.handle('get-product-performance', (_, filter = 'all') => {
    try {
      const validFilters = ['all', 'week', 'month', 'year'];
      if (!validFilters.includes(filter)) filter = 'all';

      const db = getDb();
      let dateCondition = '';

      if (filter === 'week') {
        dateCondition = "WHERE i.created_at >= date('now', '-7 days')";
      } else if (filter === 'month') {
        dateCondition = "WHERE i.created_at >= date('now', '-1 month')";
      } else if (filter === 'year') {
        dateCondition = "WHERE i.created_at >= date('now', '-1 year')";
      }

      const products = db
        .prepare(
          `
                SELECT 
                    s.fish_id,
                    s.fish_name,
                    SUM(s.quantity) as total_quantity_sold,
                    SUM(s.total_amount) as total_revenue,
                    SUM(s.profit) as total_profit,
                    COUNT(DISTINCT s.invoice_id) as transaction_count,
                    AVG(s.quantity) as avg_quantity_per_sale,
                    AVG(s.total_amount) as avg_sale_amount
                FROM sales s
                JOIN invoices i ON s.invoice_id = i.id
                ${dateCondition}
                GROUP BY s.fish_id, s.fish_name
                ORDER BY total_revenue DESC
            `
        )
        .all();

      // Summary stats
      const summary = db
        .prepare(
          `
                SELECT 
                    COUNT(DISTINCT s.fish_id) as unique_products_sold,
                    COALESCE(SUM(s.total_amount), 0) as total_revenue,
                    COALESCE(SUM(s.profit), 0) as total_profit,
                    COUNT(DISTINCT s.invoice_id) as total_transactions
                FROM sales s
                JOIN invoices i ON s.invoice_id = i.id
                ${dateCondition}
            `
        )
        .get();

      return {
        success: true,
        data: {
          filter,
          products,
          summary
        }
      };
    } catch (error) {
      logError('Failed to get product performance', error);
      return { success: false, error: error.message };
    }
  });

  // Sales trends report
  ipcMain.handle('get-sales-trends', (_, period = '30') => {
    try {
      const db = getDb();

      // Whitelist valid periods to prevent SQL injection via template literal
      const validPeriods = ['7', '30', '90', '365'];
      if (!validPeriods.includes(String(period))) {
        period = '30';
      }

      // Daily aggregation for the specified period
      const dailyTrends = db
        .prepare(
          `
                SELECT 
                    date(i.created_at) as date,
                    SUM(s.total_amount) as revenue,
                    SUM(s.profit) as profit,
                    COUNT(DISTINCT s.invoice_id) as transactions,
                    SUM(s.quantity) as items_sold
                FROM sales s
                JOIN invoices i ON s.invoice_id = i.id
                WHERE i.created_at >= date('now', '-${period} days')
                GROUP BY date(i.created_at)
                ORDER BY date ASC
            `
        )
        .all();

      // Weekly aggregation
      const weeklyTrends = db
        .prepare(
          `
                SELECT 
                    strftime('%Y-W%W', i.created_at) as week,
                    MIN(date(i.created_at)) as week_start,
                    SUM(s.total_amount) as revenue,
                    SUM(s.profit) as profit,
                    COUNT(DISTINCT s.invoice_id) as transactions
                FROM sales s
                JOIN invoices i ON s.invoice_id = i.id
                WHERE i.created_at >= date('now', '-${period} days')
                GROUP BY strftime('%Y-W%W', i.created_at)
                ORDER BY week ASC
            `
        )
        .all();

      // Top products in period
      const topProducts = db
        .prepare(
          `
                SELECT 
                    s.fish_name,
                    SUM(s.total_amount) as revenue,
                    SUM(s.quantity) as quantity_sold
                FROM sales s
                JOIN invoices i ON s.invoice_id = i.id
                WHERE i.created_at >= date('now', '-${period} days')
                GROUP BY s.fish_id, s.fish_name
                ORDER BY revenue DESC
                LIMIT 5
            `
        )
        .all();

      // Summary comparison (current vs previous period)
      const currentPeriod = db
        .prepare(
          `
                SELECT 
                    COALESCE(SUM(total_amount), 0) as revenue,
                    COALESCE(SUM(total_profit), 0) as profit,
                    COUNT(*) as transactions
                FROM invoices
                WHERE created_at >= date('now', '-${period} days')
            `
        )
        .get();

      const previousPeriod = db
        .prepare(
          `
                SELECT 
                    COALESCE(SUM(total_amount), 0) as revenue,
                    COALESCE(SUM(total_profit), 0) as profit,
                    COUNT(*) as transactions
                FROM invoices
                WHERE created_at >= date('now', '-${period * 2} days')
                  AND created_at < date('now', '-${period} days')
            `
        )
        .get();

      return {
        success: true,
        data: {
          period,
          dailyTrends,
          weeklyTrends,
          topProducts,
          currentPeriod,
          previousPeriod
        }
      };
    } catch (error) {
      logError('Failed to get sales trends', error);
      return { success: false, error: error.message };
    }
  });

  // Get fish list for dropdown (sales form)
  ipcMain.handle('get-fish-list', () => {
    try {
      const items = getStmt(
        'fish_list',
        `SELECT id, name, ROUND(quantity, 2) as quantity, unit_type, purchase_price
                FROM fish_inventory
                ORDER BY name ASC`
      ).all();
      return { success: true, data: items };
    } catch (error) {
      logError('Failed to get fish list', error);
      return { success: false, error: error.message };
    }
  });

  console.log('IPC handlers registered');
  logInfo('IPC handlers registered');
}

/**
 * Generate a PDF from HTML content, save to Documents, and open in system viewer.
 * Uses printToPDF for full preview support — the user prints from their PDF reader.
 *
 * @param {string} html - Complete HTML document string
 * @param {number} itemCount - Number of item rows (for page height calculation)
 * @param {string} invoiceNumber - Invoice number used as PDF filename
 * @returns {Promise<void>}
 */
function printReceiptHtml(html, _itemCount = 1, invoiceNumber = 'receipt') {
  return new Promise((resolve, reject) => {
    const printWindow = new BrowserWindow({
      show: false,
      width: 300,
      height: 600,
      webPreferences: {
        nodeIntegration: false,
        contextIsolation: true
      }
    });

    // Load the HTML string directly via data URL — no temp file needed
    printWindow.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(html)}`);

    printWindow.webContents.on('did-finish-load', async () => {
      try {
        // Small delay to ensure content is fully rendered before PDF capture
        await new Promise((r) => setTimeout(r, 500));

        // Generate PDF — page size is defined in the CSS @page rule
        const pdfBuffer = await printWindow.webContents.printToPDF({
          printBackground: true,
          preferCSSPageSize: true,
          margins: { top: 0, bottom: 0, left: 0, right: 0 }
        });

        // Save to Documents folder with invoice number as filename
        const pdfPath = path.join(app.getPath('documents'), `${invoiceNumber}.pdf`);
        fs.writeFileSync(pdfPath, pdfBuffer);

        // Open PDF in default system viewer for preview + print
        await shell.openPath(pdfPath);

        resolve();
      } catch (err) {
        reject(new Error(`Failed to generate PDF: ${err.message}`));
      } finally {
        if (!printWindow.isDestroyed()) {
          printWindow.close();
        }
      }
    });

    // Handle load errors
    printWindow.webContents.on('did-fail-load', (event, errorCode, errorDescription) => {
      if (!printWindow.isDestroyed()) {
        printWindow.close();
      }
      reject(new Error(`Failed to load receipt: ${errorDescription}`));
    });

    // Safety timeout — close the window if PDF generation takes too long
    setTimeout(() => {
      if (!printWindow.isDestroyed()) {
        printWindow.close();
        reject(new Error('PDF generation timed out'));
      }
    }, 30000);
  });
}

module.exports = {
  registerIpcHandlers
};
