# Desktop app — slice 6: disk autosave and direct exports

Spec: `specs/2026-12-06-desktop-app-design.md`

- [ ] Main `recovery.ts`: `userData/recovery/draft.savig` + `draft.json` (the document's file and
      whether it was unsaved), written atomically (temp file + rename). IPC `writeRecovery` keeps a
      file only if this session granted it; `readRecovery` re-grants it so Save writes back.
- [ ] Desktop host `createDiskAutosave`: saves the draft with `documentFile` + dirty state;
      `recovered()` re-attaches the file (`setDocumentFile` when unsaved, `markDocumentSaved`
      when clean, which reopens the last document). `AutosavePersistence.recovered` hook in the
      neutral controller; new store action `setDocumentFile`.
- [ ] Launch-file ordering: `whenAutosaveRecovered()`; the desktop integration opens the launch
      file after recovery and asks first only if the recovered draft is unsaved.
- [ ] Direct exports: `saveExport` shows "Exported X" with a Show in Finder / Explorer / Folder
      action (`PlatformHost.revealFile`, IPC `revealFile` only for granted paths). Toasts gain an
      optional `action`.
- [ ] Remembered folders per purpose (projects vs exports) in `userData/folders.json`.
- [ ] Tests: `recovery.test.ts`, disk-autosave + launch-ordering unit tests, toast action,
      `saveExport` reveal; `e2e/desktop/desktop-recovery.spec.ts` (crash recovery untitled and
      saved, export reveal).
