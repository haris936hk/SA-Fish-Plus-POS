// Custom hook for Electron IPC communication
// Synchronized 1:1 with src/main/preload.js and referentially stable across renders.

let cachedApiRef = null;
let cachedWrappedApi = null;
let cachedMockApi = null;

function buildWrappedApi(api) {
  return Object.freeze({
    // Config
    getConfig: api.getConfig,
    updateConfig: api.updateConfig,

    // Inventory Auth
    getInventoryAuthStatus: api.getInventoryAuthStatus,
    setupInventoryPin: api.setupInventoryPin,
    verifyInventoryPin: api.verifyInventoryPin,
    changeInventoryPin: api.changeInventoryPin,
    recoverInventoryPin: api.recoverInventoryPin,
    lockInventory: api.lockInventory,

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

    // Analytics
    getProductPerformance: api.getProductPerformance,
    getSalesTrends: api.getSalesTrends,

    // Utility
    openFile: api.openFile
  });
}

export function useElectron() {
  const api = typeof window !== 'undefined' ? window.electron : undefined;

  if (!api) {
    if (!cachedMockApi) {
      console.warn('Electron API not available. Running in browser mode.');
      cachedMockApi = getMockApi();
    }
    return cachedMockApi;
  }

  if (api !== cachedApiRef) {
    cachedApiRef = api;
    cachedWrappedApi = buildWrappedApi(api);
  }
  return cachedWrappedApi;
}

function getMockApi() {
  const mockResponse = (data) => Promise.resolve({ success: true, data });
  const mockError = (error) =>
    Promise.resolve({ success: false, error, code: 'INTERNAL.ERROR', category: 'internal' });

  return Object.freeze({
    getConfig: () => mockResponse({}),
    updateConfig: () => mockError('Not available in browser mode'),
    getInventoryAuthStatus: () =>
      mockResponse({
        configured: false,
        corrupted: false,
        authorized: false,
        lockedUntil: null,
        remainingAttempts: 5,
        expiresAt: null
      }),
    setupInventoryPin: () => mockError('Not available in browser mode'),
    verifyInventoryPin: () => mockError('Not available in browser mode'),
    changeInventoryPin: () => mockError('Not available in browser mode'),
    recoverInventoryPin: () => mockError('Not available in browser mode'),
    lockInventory: () => mockResponse(null),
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
        pagination: { page: 1, pageSize: 50, totalPages: 1, totalItems: 0 },
        totalValue: 0
      }),
    searchFish: () =>
      mockResponse({
        items: [],
        pagination: { page: 1, pageSize: 50, totalPages: 1, totalItems: 0 },
        totalValue: 0
      }),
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
    recordTransaction: () => mockError('Not available in browser mode'),
    getTodaySales: () => mockResponse({ sales: [], totalRevenue: 0, totalProfit: 0 }),
    getDailyReport: () =>
      mockResponse({ totalRevenue: 0, transactionCount: 0, totalProfit: 0, invoices: [] }),
    getSalesReport: () =>
      mockResponse({ totalRevenue: 0, transactionCount: 0, totalProfit: 0, sales: [] }),
    getInventoryReport: () =>
      mockResponse({ totalValue: 0, totalQuantity: 0, itemCount: 0, items: [], lowStockItems: [] }),
    getSupplierReport: () => mockResponse({ totalSpend: 0, restockCount: 0, restocks: [] }),
    exportCsv: () => mockError('Not available in browser mode'),
    getReceiptPrinters: () => mockError('Not available in browser mode'),
    saveReceiptPrinter: () => mockError('Not available in browser mode'),
    printReceipt: () => mockError('Not available in browser mode'),
    saveReceiptPdf: () => mockError('Not available in browser mode'),
    getProductPerformance: () => mockResponse({ summary: {}, products: [] }),
    getSalesTrends: () =>
      mockResponse({ currentPeriod: {}, previousPeriod: {}, dailyTrends: [], topProducts: [] }),
    openFile: () => mockError('Not available in browser mode')
  });
}

export default useElectron;
