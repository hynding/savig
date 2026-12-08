# Desktop app — slice 4: native files

Spec: `specs/2026-12-06-desktop-app-design.md`

- [ ] Bridge: `saveFileTo` (Save in place, only to paths granted this session), `askToSaveChanges`
      (Save / Don't Save / Cancel), `setDocumentState`, `takePendingOpen`, `onOpenFile`,
      `onCloseRequested` + `closeConfirmed`.
- [ ] `PlatformHost`: `saveFile` takes an optional `path` (ignored on the web);
      optional `askToSaveChanges` (desktop only).
- [ ] `fileOps.saveProject({ saveAs })` returns whether it saved; writes in place when the
      document has a path; new `file.saveAs` command (Mod+Alt+S; Mod+Shift+S is Boolean Subtract) and `CommandHost.saveProjectAs`.
- [ ] `confirmDiscardChanges` (desktop: dirty → three-way prompt, Save must succeed);
      `confirmReplaceProject` uses it on desktop and keeps the web's content confirm.
      Open asks before discarding on desktop.
- [ ] `openFileAsDocument` / `openDroppedProject`: a `.savig` dropped on the Stage opens as the
      document (web too; no path, so the next Save asks).
- [ ] `desktopIntegration.ts`: pushes dirty/path to the window, opens the launch file without
      asking, later OS opens ask first, answers close requests.
- [ ] Main (`ipc.ts`, `documents.ts`): granted paths, recent files in `userData/recent-files.json`
      + `app.addRecentDocument`, `open-file` / command-line / second-instance opens, close and
      quit prompt (a prevented close resumes the quit after the page confirms), macOS edited dot
      and represented file.
- [ ] Fix (slice 3): the store's initial project starts clean.
- [ ] Tests: `documents.test.ts`, desktop host + integration unit tests,
      `e2e/desktop/desktop-documents.spec.ts`, `e2e/drop-project.spec.ts`.
