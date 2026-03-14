export interface IElectronAPI {
  getAllFish: () => Promise<any[]>;
}

declare global {
  interface Window {
    electron: IElectronAPI;
  }
}
