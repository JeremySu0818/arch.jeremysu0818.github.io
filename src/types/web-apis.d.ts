interface BeforeInstallPromptEvent extends Event {
  prompt(): Promise<void>;
}

interface WindowEventMap {
  beforeinstallprompt: BeforeInstallPromptEvent;
}

interface Window {
  showSaveFilePicker?: (options?: {
    suggestedName?: string;
  }) => Promise<FileSystemFileHandle>;
}

interface FileSystemDirectoryHandle {
  entries(): AsyncIterableIterator<[string, FileSystemHandle]>;
}

interface FileSystemCreateSyncAccessHandleOptions {
  mode?: 'read-only' | 'readwrite' | 'readwrite-unsafe';
}

interface FileSystemFileHandle {
  createSyncAccessHandle(
    options?: FileSystemCreateSyncAccessHandleOptions,
  ): Promise<FileSystemSyncAccessHandle>;
}

declare namespace WebAssembly {
  const Suspending: unknown;
  const promising: unknown;
}

declare module '*.css';
