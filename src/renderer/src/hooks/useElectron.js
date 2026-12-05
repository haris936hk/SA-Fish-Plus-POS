// Custom hook for Electron IPC communication
// Wraps all window.electron methods with proper error handling

export function useElectron() {
  const api = window.electron;

  if (!api) {
    console.warn('Electron API not available. Running in browser mode.');
    return getMockApi();
  }

  return {
    // Config
    getConfig: api.getConfig,
    updateConfig: api.updateConfig,

    // Dashboard
    getDashboardStats: api.getDashboardStats,
    getLowStockItems: api.getLowStockItems,
    getRecentActivity: api.getRecentActivity,

    // Inventory
    getAllFish: api.getAllFish,
    searchFish: api.searchFish,
    addFish: api.addFish,
    updateFish: api.updateFish,
    restockFish: api.restockFish,
    deleteFish: api.deleteFish,
    getSuppliers: api.getSuppliers,
    addSupplier: api.addSupplier,
    updateSupplier: api.updateSupplier,
    deleteSupplier: api.deleteSupplier,

    // Sales
    getFishList: api.getFishList,
    checkStock: api.checkStock,
    recordSale: api.recordSale,
    recordTransaction: api.recordTransaction,
    getTodaySales: api.getTodaySales,

    // Reports
    getDailyReport: api.getDailyReport,
    getSalesReport: api.getSalesReport,
    getInventoryReport: api.getInventoryReport,
    getSupplierReport: api.getSupplierReport,
    exportCsv: api.exportCsv,

    // Printing
    getReceiptPrinters: api.getReceiptPrinters,
    saveReceiptPrinter: api.saveReceiptPrinter,
    printReceipt: api.printReceipt,
    saveReceiptPdf: api.saveReceiptPdf,

    // Utility
    openFile: api.openFile,

    // Analytics
    getProductPerformance: api.getProductPerformance,
    getSalesTrends: api.getSalesTrends
  };
}

// Mock API for browser development
function getMockApi() {
  const mockResponse = (data) => Promise.resolve({ success: true, data });
  const mockError = (error) => Promise.resolve({ success: false, error });

  return {
    getConfig: () => mockResponse({}),
    updateConfig: () => mockResponse({}),
    getDashboardStats: () =>
      mockResponse({
        fishTypeCount: 0,
        inventoryValue: 0,
        todayRevenue: 0,
        todayTransactions: 0
      }),
    getLowStockItems: () => mockResponse([]),
    getRecentActivity: () => mockResponse([]),
    getAllFish: () =>
      mockResponse({
        items: [],
        pagination: { page: 1, totalPages: 1, totalItems: 0 },
        totalValue: 0
      }),
    searchFish: () =>
      mockResponse({ items: [], pagination: { page: 1, totalPages: 1, totalItems: 0 } }),
    addFish: () => mockError('Not available in browser mode'),
    updateFish: () => mockError('Not available in browser mode'),
    restockFish: () => mockError('Not available in browser mode'),
    deleteFish: () => mockError('Not available in browser mode'),
    getSuppliers: () => mockResponse([]),
    addSupplier: () => mockError('Not available in browser mode'),
    updateSupplier: () => mockError('Not available in browser mode'),
    deleteSupplier: () => mockError('Not available in browser mode'),
    getFishList: () => mockResponse([]),
    checkStock: () => mockResponse({ quantity: 0 }),
    recordSale: () => mockError('Not available in browser mode'),
    recordTransaction: () => mockError('Not available in browser mode'),
    getTodaySales: () => mockResponse({ sales: [], totalRevenue: 0, totalProfit: 0 }),
    getDailyReport: () =>
      mockResponse({ totalRevenue: 0, transactionCount: 0, totalProfit: 0, fishBreakdown: [] }),
    getSalesReport: () =>
      mockResponse({ totalRevenue: 0, transactionCount: 0, totalProfit: 0, sales: [] }),
    getInventoryReport: () =>
      mockResponse({ totalValue: 0, totalQuantity: 0, items: [], lowStockItems: [] }),
    getSupplierReport: () => mockResponse({ totalSpend: 0, restockCount: 0, restocks: [] }),
    exportCsv: () => mockError('Not available in browser mode'),
    getReceiptPrinters: () => mockError('Not available in browser mode'),
    saveReceiptPrinter: () => mockError('Not available in browser mode'),
    printReceipt: () => mockError('Not available in browser mode'),
    saveReceiptPdf: () => mockError('Not available in browser mode'),
    getProductPerformance: () => mockResponse({ summary: {}, products: [] }),
    getSalesTrends: () => mockResponse({ currentPeriod: {}, dailyTrends: [], topProducts: [] })
  };
}

export default useElectron;
