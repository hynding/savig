# Desktop app — slice 3: document identity and unsaved changes

Spec: `specs/2026-12-06-desktop-app-design.md`

- [ ] Store: transient `documentFile` (name + optional path) and `savedProject` (the present as of
      the last open/save). `selectDocumentDirty` = `history.present !== savedProject`, so undoing
      back to the saved state is clean again.
- [ ] `setProject(project, binaries, file?)`: with a file it starts clean; without one (template,
      recovered draft, wrapped SVG) it starts unsaved. `newProject` starts clean.
      `markDocumentSaved(file, project?)` marks the project that was written. `setCloudLink`
      counts as saved.
- [ ] `fileOps`: Save records the file the host reports (a cancelled save changes nothing) and
      suggests the current file name next time; opening a `.savig` passes its name/path.
- [ ] `ui-core` `documentTitleVM` → "Film — Edited — Savig"; `useDocumentTitle` sets
      `document.title` (Electron mirrors it onto the window title).
- [ ] Deviation from the roadmap: no web leave-page warning. Web autosave already recovers the
      last state after a reload, so a prompt would only add friction.
- [ ] Tests: store identity/dirty rules, title VM, fileOps save/open identity, desktop e2e title.
