// IPC channel names shared by main (ipc.ts) and preload. No imports: the sandboxed preload bundle
// must not pull in main-process code.
export const IPC = {
  // page -> main (invoke)
  saveFileAs: 'savig:save-file-as',
  saveFileTo: 'savig:save-file-to',
  saveFilesToFolder: 'savig:save-files-to-folder',
  openFile: 'savig:open-file',
  confirm: 'savig:confirm',
  askToSaveChanges: 'savig:ask-to-save-changes',
  takePendingOpen: 'savig:take-pending-open',
  writeRecovery: 'savig:write-recovery',
  readRecovery: 'savig:read-recovery',
  ffmpegInfo: 'savig:ffmpeg-info',
  ffmpegOpen: 'savig:ffmpeg-open',
  ffmpegWrite: 'savig:ffmpeg-write',
  ffmpegExec: 'savig:ffmpeg-exec',
  ffmpegRead: 'savig:ffmpeg-read',
  ffmpegRemove: 'savig:ffmpeg-remove',
  ffmpegClose: 'savig:ffmpeg-close',
  // page -> main (send)
  setDocumentState: 'savig:set-document-state',
  closeConfirmed: 'savig:close-confirmed',
  setMenu: 'savig:set-menu',
  revealFile: 'savig:reveal-file',
  agentReply: 'savig:agent-reply',
  // main -> page
  fileOpened: 'savig:file-opened',
  closeRequested: 'savig:close-requested',
  menuCommand: 'savig:menu-command',
  ffmpegProgress: 'savig:ffmpeg-progress',
  agentRequest: 'savig:agent-request',
} as const;
