export type ErrorCategory =
  | 'validation'
  | 'business'
  | 'auth'
  | 'permission'
  | 'security'
  | 'config'
  | 'receipt'
  | 'operational'
  | 'internal';

export interface ValidationIssue {
  code: string;
  error: string;
  params?: Record<string, string | number | boolean | null>;
}

export interface IpcFailure {
  success: false;
  error: string;
  code: string;
  category?: ErrorCategory;
  params?: Record<string, string | number | boolean | null>;
  fieldErrors?: Record<string, ValidationIssue | ValidationIssue[]>;
}

export type IpcResult<T = undefined> =
  | (T extends undefined ? { success: true } : { success: true; data: T })
  | IpcFailure;

export interface ReceiptPaper {
  paperWidth: 58 | 80;
  printableWidth: number;
}

export interface ReceiptPrinterSettings extends ReceiptPaper {
  deviceName: string;
}

export interface ReceiptPrinterList {
  settings: ReceiptPrinterSettings;
  paperSizes: ReceiptPaper[];
  printers: { name: string; displayName: string }[];
}

export interface InventoryAuthStatus {
  configured: boolean;
  corrupted: boolean;
  authorized: boolean;
  lockedUntil: number | null;
  remainingAttempts: number;
  expiresAt: number | null;
}

export interface IElectronAPI {
  // Config
  getConfig: () => Promise<IpcResult<Record<string, any>>>;
  updateConfig: (config: Record<string, any>) => Promise<IpcResult<Record<string, any>>>;

  // Inventory Auth
  getInventoryAuthStatus: () => Promise<IpcResult<InventoryAuthStatus>>;
  setupInventoryPin: (payload: {
    pin: string;
    confirmPin: string;
  }) => Promise<
    IpcResult<{ configured: boolean; authorized: boolean; recoveryKey: string; expiresAt: number }>
  >;
  verifyInventoryPin: (
    pin: string
  ) => Promise<IpcResult<{ authorized: boolean; expiresAt: number }>>;
  changeInventoryPin: (payload: {
    currentPin: string;
    newPin: string;
    confirmPin: string;
  }) => Promise<IpcResult<{ authorized: boolean; expiresAt: number }>>;
  recoverInventoryPin: (payload: {
    recoveryKey: string;
    newPin: string;
    confirmPin: string;
  }) => Promise<IpcResult<{ authorized: boolean; recoveryKey: string; expiresAt: number }>>;
  lockInventory: () => Promise<IpcResult>;

  // Dashboard
  getDashboardStats: () => Promise<IpcResult<any>>;
  getLowStockItems: () => Promise<IpcResult<any[]>>;
  getRecentActivity: () => Promise<IpcResult<any[]>>;

  // Inventory
  getAllFish: (page?: number, pageSize?: number) => Promise<IpcResult<any>>;
  searchFish: (query: string, page?: number, pageSize?: number) => Promise<IpcResult<any>>;
  addFish: (data: { name: string }) => Promise<IpcResult<{ id: number }>>;
  updateFish: (id: number, data: { name: string }) => Promise<IpcResult>;
  restockFish: (
    id: number,
    amount: number,
    purchasePrice: number,
    supplierId: number,
    requestId?: string
  ) => Promise<IpcResult<{ restockId: number; newQuantity: number; newPurchasePrice: number }>>;
  deleteFish: (id: number) => Promise<IpcResult>;
  getSuppliers: () => Promise<IpcResult<any[]>>;
  addSupplier: (data: {
    name: string;
    mobile?: string | null;
    shop_name?: string | null;
    address?: string | null;
  }) => Promise<IpcResult<{ id: number }>>;
  updateSupplier: (
    id: number,
    data: {
      name: string;
      mobile?: string | null;
      shop_name?: string | null;
      address?: string | null;
    }
  ) => Promise<IpcResult>;
  deleteSupplier: (id: number) => Promise<IpcResult>;

  // Sales
  getFishList: () => Promise<IpcResult<any[]>>;
  checkStock: (fishId: number) => Promise<IpcResult<any>>;
  recordTransaction: (data: {
    items: { fish_id: number; quantity: number; selling_price: number }[];
    isOnlinePayment?: boolean;
    discount?: number;
    requestId?: string;
  }) => Promise<
    IpcResult<{ invoiceId: number; totalRecall: number; invoiceNumber: string; discount: number }>
  >;
  getTodaySales: () => Promise<IpcResult<any>>;

  // Reports
  getDailyReport: (date: string) => Promise<IpcResult<any>>;
  getSalesReport: (filter?: 'all' | 'week' | 'month' | 'year') => Promise<IpcResult<any>>;
  getInventoryReport: () => Promise<IpcResult<any>>;
  getSupplierReport: (filter?: 'all' | 'week' | 'month' | 'year') => Promise<IpcResult<any>>;
  exportCsv: (
    type: 'daily' | 'inventory' | 'supplier' | 'lifetime' | 'performance',
    date?: string | null,
    filter?: 'all' | 'week' | 'month' | 'year' | null
  ) => Promise<IpcResult<{ exportId: string | null; filePath: string; fileName: string }>>;

  // Printing
  getReceiptPrinters: () => Promise<IpcResult<ReceiptPrinterList>>;
  saveReceiptPrinter: (settings: ReceiptPrinterSettings) => Promise<IpcResult>;
  printReceipt: (invoiceId: number) => Promise<IpcResult>;
  saveReceiptPdf: (
    invoiceId: number
  ) => Promise<
    | { success: true; canceled?: boolean; data?: { exportId?: string; fileName: string } }
    | IpcFailure
  >;

  // Analytics
  getProductPerformance: (filter?: 'all' | 'week' | 'month' | 'year') => Promise<IpcResult<any>>;
  getSalesTrends: (period?: '7' | '30' | '90' | '365') => Promise<IpcResult<any>>;

  // Utility
  openFile: (fileRef: string) => Promise<IpcResult>;
}

declare global {
  interface Window {
    electron: IElectronAPI;
  }
}
