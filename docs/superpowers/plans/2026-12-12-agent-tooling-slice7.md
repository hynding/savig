# Agent tooling — slice 7: notes, tags and timeline markers

Spec: `specs/2026-12-12-agent-tooling-design.md` (§Slice 7 design)

- [x] Engine: `notes` / `tags` on objects, scenes and the project; `markers` on scenes and single-scene projects; `engine/src/notes.ts` helpers; promote/demote carry them.
- [x] Services: `sanitizeNotes` on load; the HTML bundle strips them.
- [x] Store: `setObjectNotes`, `setDocumentNotes`, `setSceneNotes`, `addMarker`, `updateMarker`, `removeMarker`.
- [x] UI: Inspector notes/tags fields, document panel with markers, ruler flags, "Add marker at playhead" command.
- [x] Core: `notes.ts`, `findObjects` tag/text, describe, validate `marker-out-of-range`, DSL compile/decompile; schemas regenerated.
- [x] MCP: `set_notes`, `add_marker`, `update_marker`, `remove_marker`; `find_objects` tag/text.
- [x] Tests: engine, services, store, core, MCP; e2e `notes-markers.spec.ts`.
