// Preload script for SA Fish Plus
// Exposes secure IPC methods to renderer via contextBridge

const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('electron', {
  // ==================== CONFIG ====================
  getConfig: () => ipcRenderer.invoke('get-config'),
  updateConfig: (config) => ipcRenderer.invoke('update-config', config),

  // ==================== DASHBOARD ====================
  getDashboardStats: () => ipcRenderer.invoke('get-dashboard-stats'),
  getLowStockItems: () => ipcRenderer.invoke('get-low-stock-items'),
  getRecentActivity: () => ipcRenderer.invoke('get-recent-activity'),

  // ==================== INVENTORY ====================
  getAllFish: (page, pageSize) => ipcRenderer.invoke('get-all-fish', page, pageSize),
  searchFish: (query, page, pageSize) => ipcRenderer.invoke('search-fish', query, page, pageSize),
  addFish: (data) => ipcRenderer.invoke('add-fish', data),
  updateFish: (id, data) => ipcRenderer.invoke('update-fish', id, data),
  restockFish: (id, amount, purchasePrice, supplierId) =>
    ipcRenderer.invoke('restock-fish', id, amount, purchasePrice, supplierId),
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
  openFile: (filePath) => ipcRenderer.invoke('open-file', filePath)
});
