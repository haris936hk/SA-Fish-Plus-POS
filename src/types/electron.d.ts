interface ReceiptPaper {
  paperWidth: 58 | 80;
  printableWidth: number;
}

interface ReceiptPrinterSettings extends ReceiptPaper {
  deviceName: string;
}

interface ReceiptPrinterList {
  settings: ReceiptPrinterSettings;
  paperSizes: ReceiptPaper[];
  printers: { name: string; displayName: string }[];
}

type ReceiptFailure = { success: false; code: string; error?: string };

export interface IElectronAPI {
  getAllFish: () => Promise<any[]>;
  getReceiptPrinters: () => Promise<{ success: true; data: ReceiptPrinterList } | ReceiptFailure>;
  saveReceiptPrinter: (
    settings: ReceiptPrinterSettings
  ) => Promise<{ success: true } | ReceiptFailure>;
  printReceipt: (invoiceId: number) => Promise<{ success: true } | ReceiptFailure>;
  saveReceiptPdf: (
    invoiceId: number
  ) => Promise<{ success: true; canceled?: boolean } | ReceiptFailure>;
}

declare global {
  interface Window {
    electron: IElectronAPI;
  }
}
