# Agent tooling (roadmap 15)

Date: 2026-12-12. Approved by Steve 2026-12-12 (all eight slices, in order).

## Why

Savig already has a headless API (`@savig/core`), a DSL and a stdio MCP server with about 110
tools, so agents can build animations. Building the sugar-caddy character files showed where
agents still struggle:

- The MCP server only works on one in-memory project. It can't open or save a `.savig`.
- Agents can add things but can't change what's already there: there's no way to find by name,
  rename, restyle, duplicate, delete, restack or undo.
- No groups or symbol instances, in the tools or the DSL.
- Rendering a multi-scene project in Node fails (`CSS.escape` in `runtime/frame.ts`).
- There's no schema, no CLI, no reusable character library and no connection to the open editor.

## Slices

1. **Files and editing existing objects.** MCP `open_file` / `save_file` (through
   `loadSavig` / `saveSavig`, so files are upgraded and sanitized as in the editor),
   `find_objects`, `update_object`, `set_style`, `duplicate_objects`, `delete_objects`,
   `arrange`, and a named `undo` / `redo` / `history`. Builders: `@savig/core` `objects.ts`.
2. **Groups and symbols.** Group and ungroup, convert to symbol, place an instance, and edit
   inside a symbol, in the tools and in the DSL.
3. **Better previews.** Fix the multi-scene Node render, add contact sheets with timestamps, and
   render one scene or a zoomed region.
4. **JSON Schema.** A published schema for `.savig` and the ShortDoc DSL, with validation errors
   that give the JSON path of the bad field and how to fix it.
5. **`savig` CLI.** `render`, `export`, `validate` and `describe` for batch jobs.
6. **Character library.** The sugar-caddy rig and effect helpers as supported builders: named
   parts, mood states, blink, walk cycle, bounce-in, lip sync from text.
7. **Notes, tags and labels** on objects and scenes, shown by `describe` and searchable.
8. **Live bridge.** The MCP server edits the document open in the desktop app, and each agent
   edit shows up as a named History step there.

An in-app assistant panel is out of scope until there's a decision on API keys or a backend.

## Slice 1 design

**Session.** `Session` gains `filePath` (the file it was opened from or last saved to),
`binaries` (the opened archive's binary entries, written back on save), and `history` /
`future` stacks of `{ label, project, currentSceneId, binaries, filePath }`.

**Undo.** `runTool(session, name, args)` wraps every call. It snapshots the session first, and
if the call changed the project or the file binding, it pushes the snapshot onto `history`
(at most `HISTORY_LIMIT` = 100) and clears `future`. A call that throws or returns `isError`
restores the snapshot, so a failed edit is never half applied. The label is the tool name plus
its target (`objectId`, `instanceId`, `ids`, `objectIds`, `id` or `path`), e.g.
`set_style eye`. `undo` / `redo` take an optional `steps`. Selecting a scene and `save_file`
don't change the document and aren't recorded. Undo brings the previous file binding back only
for steps that swapped the whole document (`open_file`, `new_short`, `load_*`), so undoing an
edit never makes `save_file` forget where to write. `server.ts` calls `runTool`.

**Files.** `open_file` resolves relative paths from the server's working folder and reports
unreadable or non-`.savig` files without changing the session. `save_file` defaults to the
bound path, adds `.savig`, creates missing folders and mentions any validation errors.
`new_short`, `load_dsl` and `load_template` drop the file binding.

**Editing.** All edits run in the current scene (`withScene`). Unknown ids throw with a hint to
use `find_objects`.

- `update_object` sets name, hidden, locked and the static base (x, y, rotation, scaleX, scaleY,
  opacity). It names the properties whose keyframes still win.
- `set_style` restyles a shape (fill, stroke, width, cap, join) or text (also font size, family,
  anchor, content). A new fill or stroke drops that paint's gradient. It names paints that a
  color track still animates. Groups, images and instances have no style and are refused.
- `duplicate_objects` copies subtrees (groups, frame layers, bones), offsets only the top-level
  copies, stacks them on top, gives each copied shape or text its own asset, and remaps parent,
  mask, skin and boolean references inside the copied set.
- `delete_objects` uses `removeObjects` (subtrees cascade, orphaned assets are pruned).
- `arrange` uses the engine's `reorderObjects`.

No model or file-format change, so no `CURRENT_VERSION` bump. The editor already has all these
edits, so this slice is agent-only.
