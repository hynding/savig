# Document tabs, slice 2 (New/Open in tabs, paste, autosave, desktop + agents) — roadmap 18 (15/18)

Spec: `specs/2026-12-16-document-tabs-design.md` §15/18.

1. New / Open / dropped and OS-opened files open in tabs (`requestNewProject`, `openProject`,
   `openFileAsDocument`), `selectDocumentPristine`; desktop + unit specs updated.
2. Clipboard entries carry `deps` (library closure); paste adds missing ones.
3. services `saveSavigSession` / `loadSavigSession`; autosave controller saves every tab and
   recovers them in order.
4. Agent bridge: `documentId` on read/apply, `GET /v1/documents`, `POST /v1/documents/switch`;
   desktop `agentPage` + React `agentBridgeHost`; MCP link pins its tab, `list_editor_documents`,
   `switch_editor_document`. README.
