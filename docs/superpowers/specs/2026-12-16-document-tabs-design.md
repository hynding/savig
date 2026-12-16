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
- Palette: New tab, Open in new tab…, Close tab, Next tab, Previous tab. New / Open keep replacing
  the current document as before.
- Closing a tab with unsaved changes asks: Save / Don't Save / Cancel on desktop, a confirm on the
  web. Closing the window asks for every tab with unsaved changes, bringing each forward.
- The window's unsaved-changes state (title dot, close prompt) covers all tabs.

## Limits

Web autosave and desktop crash recovery keep the front document, as before; background tabs are
not autosaved. The agent bridge works on the front tab.

## 15/18

Desktop File menu entries (New Tab, Open in New Tab, Close Tab, Next/Previous Tab) and agent bridge
`list_documents` / `switch_document` so a connected agent can see and pick an open tab.
