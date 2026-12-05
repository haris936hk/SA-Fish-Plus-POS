// Sandboxed preload script for SA Fish Plus
// Exposes ONLY explicit, allowlisted IPC methods via contextBridge (no Node built-ins, no generic invoke).

const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('electron', {
  // ==================== CONFIG ====================
  getConfig: () => ipcRenderer.invoke('get-config'),
  updateConfig: (config) => ipcRenderer.invoke('update-config', config),

  // ==================== INVENTORY AUTH ====================
  getInventoryAuthStatus: () => ipcRenderer.invoke('inventory-auth-status'),
  setupInventoryPin: (payload) => ipcRenderer.invoke('inventory-pin-setup', payload),
  verifyInventoryPin: (pin) => ipcRenderer.invoke('inventory-pin-verify', pin),
  changeInventoryPin: (payload) => ipcRenderer.invoke('inventory-pin-change', payload),
  recoverInventoryPin: (payload) => ipcRenderer.invoke('inventory-pin-recover', payload),
  lockInventory: () => ipcRenderer.invoke('inventory-pin-lock'),

  // ==================== DASHBOARD ====================
  getDashboardStats: () => ipcRenderer.invoke('get-dashboard-stats'),
  getLowStockItems: () => ipcRenderer.invoke('get-low-stock-items'),
  getRecentActivity: () => ipcRenderer.invoke('get-recent-activity'),

  // ==================== INVENTORY ====================
  getAllFish: (page, pageSize) => ipcRenderer.invoke('get-all-fish', page, pageSize),
  searchFish: (query, page, pageSize) => ipcRenderer.invoke('search-fish', query, page, pageSize),
  addFish: (data) => ipcRenderer.invoke('add-fish', data),
  updateFish: (id, data) => ipcRenderer.invoke('update-fish', id, data),
  restockFish: (id, amount, purchasePrice, supplierId, requestId) =>
    ipcRenderer.invoke('restock-fish', id, amount, purchasePrice, supplierId, requestId),
  deleteFish: (id) => ipcRenderer.invoke('delete-fish', id),
  getSuppliers: () => ipcRenderer.invoke('get-suppliers'),
  addSupplier: (data) => ipcRenderer.invoke('add-supplier', data),
  updateSupplier: (id, data) => ipcRenderer.invoke('update-supplier', id, data),
  deleteSupplier: (id) => ipcRenderer.invoke('delete-supplier', id),

  // ==================== SALES ====================
  getFishList: () => ipcRenderer.invoke('get-fish-list'),
  checkStock: (fishId) => ipcRenderer.invoke('check-stock', fishId),
  recordTransaction: (data) => ipcRenderer.invoke('record-transaction', data),
  getTodaySales: () => ipcRenderer.invoke('get-today-sales'),

  // ==================== REPORTS ====================
  getDailyReport: (date) => ipcRenderer.invoke('get-daily-report', date),
  getSalesReport: (filter) => ipcRenderer.invoke('get-sales-report', filter),
  getInventoryReport: () => ipcRenderer.invoke('get-inventory-report'),
  getSupplierReport: (filter) => ipcRenderer.invoke('get-supplier-report', filter),
  exportCsv: (type, date, filter) => ipcRenderer.invoke('export-csv', type, date, filter),

  // ==================== PRINTING ====================
  getReceiptPrinters: () => ipcRenderer.invoke('get-receipt-printers'),
  saveReceiptPrinter: (settings) => ipcRenderer.invoke('save-receipt-printer', settings),
  printReceipt: (invoiceId) => ipcRenderer.invoke('print-receipt', invoiceId),
  saveReceiptPdf: (invoiceId) => ipcRenderer.invoke('save-receipt-pdf', invoiceId),

  // ==================== ANALYTICS ====================
  getProductPerformance: (filter) => ipcRenderer.invoke('get-product-performance', filter),
  getSalesTrends: (period) => ipcRenderer.invoke('get-sales-trends', period),

  // ==================== UTILITY ====================
  openFile: (fileRef) => ipcRenderer.invoke('open-file', fileRef)
});
