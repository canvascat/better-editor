// Chromium File System Access API 与相关扩展类型声明
/// <reference types="vite/client" />
/// <reference types="vite-plugin-pwa/client" />

interface FileSystemHandlePermissionDescriptor {
  mode?: "read" | "readwrite";
}

interface FileSystemHandle {
  queryPermission?(descriptor?: FileSystemHandlePermissionDescriptor): Promise<PermissionState>;
  requestPermission?(descriptor?: FileSystemHandlePermissionDescriptor): Promise<PermissionState>;
  isSameEntry(other: FileSystemHandle): Promise<boolean>;
}

interface FileSystemDirectoryHandle {
  entries(): AsyncIterableIterator<[string, FileSystemHandle]>;
  resolve?(possibleDescendant: FileSystemHandle): Promise<string[] | null>;
}

interface FileSystemFileHandle {
  move?(newName: string): Promise<void>;
  move?(destinationDirectory: FileSystemDirectoryHandle, newName?: string): Promise<void>;
}

interface DirectoryPickerOptions {
  id?: string;
  mode?: "read" | "readwrite";
  startIn?:
    | "desktop"
    | "documents"
    | "downloads"
    | "music"
    | "pictures"
    | "videos"
    | FileSystemHandle;
}

interface SaveFilePickerOptions {
  excludeAcceptAllOption?: boolean;
  id?: string;
  startIn?:
    | "desktop"
    | "documents"
    | "downloads"
    | "music"
    | "pictures"
    | "videos"
    | FileSystemHandle;
  suggestedName?: string;
  types?: Array<{
    description?: string;
    accept: Record<string, string[]>;
  }>;
}

interface FileSystemChangeRecord {
  changedHandle: FileSystemHandle | null;
  relativePathComponents: string[];
  relativePathMovedFrom?: string[] | null;
  root: FileSystemHandle;
  type: "appeared" | "disappeared" | "errored" | "modified" | "moved" | "unknown";
}

interface FileSystemObserverOptions {
  recursive?: boolean;
}

interface FileSystemObserver {
  observe(handle: FileSystemHandle, options?: FileSystemObserverOptions): Promise<void>;
  unobserve(handle: FileSystemHandle): void;
  disconnect(): void;
}

declare var FileSystemObserver: {
  prototype: FileSystemObserver;
  new (
    callback: (records: FileSystemChangeRecord[], observer: FileSystemObserver) => void,
  ): FileSystemObserver;
};

interface LaunchParams {
  readonly targetURL?: string | null;
  readonly files: ReadonlyArray<FileSystemHandle>;
}

type LaunchConsumer = (launchParams: LaunchParams) => unknown;

interface LaunchQueue {
  setConsumer(consumer: LaunchConsumer): void;
}

interface Window {
  showDirectoryPicker?(options?: DirectoryPickerOptions): Promise<FileSystemDirectoryHandle>;
  showSaveFilePicker?(options?: SaveFilePickerOptions): Promise<FileSystemFileHandle>;
  FileSystemObserver?: typeof FileSystemObserver;
  readonly launchQueue?: LaunchQueue;
}

interface DataTransferItem {
  getAsFileSystemHandle?(): Promise<FileSystemHandle | null>;
}

interface LockOptions {
  mode?: "exclusive" | "shared";
  ifAvailable?: boolean;
  steal?: boolean;
  signal?: AbortSignal;
}

interface Lock {
  readonly mode: "exclusive" | "shared";
  readonly name: string;
}

interface LockManager {
  request<T>(name: string, callback: (lock: Lock | null) => Promise<T> | T): Promise<T>;
  request<T>(
    name: string,
    options: LockOptions,
    callback: (lock: Lock | null) => Promise<T> | T,
  ): Promise<T>;
}

interface Navigator {
  readonly locks?: LockManager;
}

interface FontData {
  readonly family: string;
  readonly fullName: string;
  readonly postscriptName: string;
  readonly style: string;
}

interface Window {
  queryLocalFonts?(options?: { postscriptNames?: string[] }): Promise<FontData[]>;
}
