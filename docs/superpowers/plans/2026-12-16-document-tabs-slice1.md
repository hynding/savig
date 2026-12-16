# Document tabs, slice 1 (editor) — roadmap 18 (14/18)

Spec: `specs/2026-12-16-document-tabs-design.md`.

1. editor-state: `DOCUMENT_KEYS`, `DocumentTab`, `documentTabsSlice` (new / open / switch / close /
   cycle), `selectAnyDocumentDirty`; tests `store.documentTabs.test.ts`.
2. ui-core: `documentTabsVM`; commands `file.newTab`, `file.openInNewTab`, `file.closeTab`,
   `file.nextTab`, `file.previousTab`; CommandHost `openInNewTab?`, `closeDocumentTab?`.
3. React: `DocumentTabs` strip above the Stage (2+ tabs), `fileOps.openProject({newTab})`,
   `requestCloseTab`, `confirmDiscardAllChanges` for the window close, dirty state = any tab.
4. e2e `document-tabs.spec.ts`.
