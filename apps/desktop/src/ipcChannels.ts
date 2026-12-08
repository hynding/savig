// IPC channel names shared by main (ipc.ts) and preload. No imports: the sandboxed preload bundle
// must not pull in main-process code.
export const IPC = {
  // page -> main (invoke)
  saveFileAs: 'savig:save-file-as',
  saveFileTo: 'savig:save-file-to',
  openFile: 'savig:open-file',
  confirm: 'savig:confirm',
  askToSaveChanges: 'savig:ask-to-save-changes',
  takePendingOpen: 'savig:take-pending-open',
  // page -> main (send)
  setDocumentState: 'savig:set-document-state',
  closeConfirmed: 'savig:close-confirmed',
  // main -> page
  fileOpened: 'savig:file-opened',
  closeRequested: 'savig:close-requested',
} as const;
