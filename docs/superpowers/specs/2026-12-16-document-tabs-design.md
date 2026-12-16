# Document tabs (roadmap 18, items 14–15)

Animate keeps several documents open as tabs. Savig did one at a time.

## Model

No file-format change. The store keeps `documentTabs: {id, snapshot?}[]` and `activeDocumentId`.
The active document's state is the store itself, so the rest of the editor (Stage, panels,
commands, autosave, the agent bridge) is unchanged and always works on the front document. A
background tab holds a snapshot of the per-document keys (`DOCUMENT_KEYS`): history and its labels,
saved state, file, cloud link, binaries, symbol edit path, every selection kind, playhead, zoom
and pan. Tool settings and preferences stay global. Switching ends playback and edit modes that
point into the document (text editing, warps, weight paint, Shape Builder, pen drafting, preview).

Store actions: `newDocumentTab`, `openDocumentTab(project, binaries, file)` (reuses an untouched
empty Untitled instead of adding a tab), `switchDocumentTab`, `closeDocumentTab` (the last tab
becomes a fresh Untitled), `cycleDocumentTab(±1)`. `selectAnyDocumentDirty` covers every tab;
ui-core `documentTabsVM` lists `{id, name, dirty, active}`.

## Editor

- A tab strip above the Stage, shown once two or more documents are open, so a single document
  keeps today's layout (and every existing Stage coordinate). Each tab: name, unsaved dot, close ×
  (middle-click closes too), and a + for a new tab.
- Palette: New tab, Close tab, Next tab, Previous tab (also in the desktop File menu).
- Closing a tab with unsaved changes asks: Save / Don't Save / Cancel on desktop, a confirm on the
  web. Closing the window asks for every tab with unsaved changes, bringing each forward.
- The window's unsaved-changes state (title dot, close prompt) covers all tabs.

## 15/18: New and Open use tabs, paste across tabs, autosave every tab

- **New** opens a fresh document in a new tab without asking (nothing is replaced); an untouched
  Untitled is just reset. **Open**, a file dropped on the Stage, a file the OS hands the desktop
  app (double-click, Open Recent, the launch file) all open in their own tab; an untouched empty
  Untitled is replaced instead of kept. Templates and cloud projects still replace the current
  document after asking.
- **Copy and paste between tabs** brings the library items the pasted objects need (a symbol's
  nested symbols, pictures, picture fills): copy records each asset's library closure.
- **Autosave** saves every open tab (`saveSavigSession`: the front document is an ordinary .savig
  at the zip root, so older loaders read it; background tabs ride along as nested .savig files with
  `session.json`). Recovery reopens them all in order with the same tab in front. One tab saves
  byte-identically to before. On desktop the recovered front document re-attaches to its file as
  before; background tabs come back unsaved without a file link.

## 15/18: desktop and agents

- The desktop File menu is built from the command registry, so New tab, Open in new tab…, Close
  tab and Next / Previous tab appear there with no extra work.
- Agent bridge: `GET /v1/document` adds `documentId`; `POST /v1/document` takes an optional
  `documentId` and the editor refuses an edit made on a tab that is no longer in front;
  `GET /v1/documents` lists tabs; `POST /v1/documents/switch {id}` brings one forward. Older apps
  without tabs answer 404 and omit the id, which the MCP side tolerates.
- MCP: the link remembers its tab; when the user brings another tab forward, the next call stops
  with a note (nothing changes) instead of editing the wrong document. `list_editor_documents`,
  `switch_editor_document {id}`.
