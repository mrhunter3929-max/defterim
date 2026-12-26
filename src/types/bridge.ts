export interface AndroidBridge {
  setSystemBarColor(hexColor: string, isDarkBackground: boolean): void;
  saveExportedFile(filename: string, mimeType: string, contentBase64OrText: string): void;
  exportPdf?(jobName: string): void;
  getAppVersion(): string;
}

declare global {
  interface Window {
    AndroidBridge?: AndroidBridge;
  }
}

export {};
