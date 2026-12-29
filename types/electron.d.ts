export interface DisplayInfo {
  id: number;
  label: string;
  bounds: { x: number; y: number; width: number; height: number };
  workArea: { x: number; y: number; width: number; height: number };
  isPrimary: boolean;
}

export interface ElectronAPI {
  isElectron: boolean;
  platform: 'darwin' | 'win32' | 'linux' | string;
  getAppVersion: () => Promise<string>;
  getPlatformInfo: () => Promise<{
    platform: string;
    arch: string;
    version: string;
    node: string;
  }>;
  showOpenDialog: (options?: {
    title?: string;
    filters?: Array<{ name: string; extensions: string[] }>;
  }) => Promise<{ filePath: string; content: string; contentBase64?: string; fileName: string } | null>;
  showSaveDialog: (options?: {
    title?: string;
    defaultPath?: string;
    filters?: Array<{ name: string; extensions: string[] }>;
    content?: string;
    contentBase64?: string;
  }) => Promise<{ filePath: string; fileName: string } | null>;
  showMessageBox?: (options: {
    type?: 'none' | 'info' | 'error' | 'question' | 'warning';
    title?: string;
    message: string;
    detail?: string;
    buttons?: string[];
    defaultId?: number;
    cancelId?: number;
  }) => Promise<{ response: number; checkboxChecked?: boolean }>;
  readFile: (filePath: string) => Promise<string>;
  writeFile: (filePath: string, data: string) => Promise<boolean>;
  openExternal: (url: string) => Promise<void>;
  showItemInFolder: (fullPath: string) => Promise<boolean>;
  minimizeWindow: () => Promise<void>;
  maximizeWindow: () => Promise<void>;
  closeWindow: () => Promise<void>;
  isMaximized: () => Promise<boolean>;
  moveToNextDisplay?: () => Promise<boolean>;
  getDisplays?: () => Promise<{
    displays: DisplayInfo[];
    currentDisplayId?: number;
  }>;
  loadAppState: () => Promise<any>;
  saveAppState: (state: any) => Promise<boolean>;
  onMenuAction: (callback: (action: string, data?: any) => void) => () => void;
  onDisplaysChanged?: (callback: () => void) => () => void;
}

declare global {
  interface Window {
    electronAPI?: ElectronAPI;
  }
}
