# Semver — slice 2: editor and desktop

Spec: `specs/2026-12-12-semver-versioning-design.md`

- [x] `DocumentFile.format` / `savedWith` / `upgradedFrom` (editor-state); `fileOps.loadPickedFile` fills them from `versionReport` and toasts `describeVersionReport` (upgraded, newer minor). A newer major keeps its error toast, now naming the saving version.
- [x] `saveProject`: an in-place save of a file upgraded across a major passes `backupAs` (`upgradeBackupName`: `Film.v12.savig`); a toast names the copy. Saves record the new format and app version on `documentFile`.
- [x] Platform: `SaveFileRequest.backupAs`, `SavedFile.backupPath`; desktop `saveFileTo` copies the old file once (`COPYFILE_EXCL`) after `sanitizeBackupName`.
- [x] `help.about` command + `openAbout` host, `aboutVM` (ui-core), React `AboutDialog`; desktop Help > About Savig.
- [x] Tests: `aboutVM`, `sanitizeBackupName`; e2e `file-versions.spec.ts` (upgrade notice, About, newer minor, newer major refused) and `desktop/desktop-file-versions.spec.ts` (one-time backup, Help > About).
