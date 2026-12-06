// IPC channel names shared by main (ipc.ts) and preload. No imports: the sandboxed preload bundle
// must not pull in main-process code.
export const IPC = {
  saveFileAs: 'savig:save-file-as',
  openFile: 'savig:open-file',
  confirm: 'savig:confirm',
} as const;
