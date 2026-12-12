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

## Slice 2 design

**Builders** (`@savig/core` `groups.ts`) mirror the editor's `groupSymbolSlice`, so a document built
headlessly behaves the same when a person opens it:

- `groupObjects(project, ids, { id, name })` puts top-level objects in a new group anchored at
  their time-0 bounding-box centre (`sceneContentAABB`), stacked where the top-most member was.
  Objects on a frame-by-frame key and objects already in a group are refused.
- `ungroupObjects(project, groupIds)` bakes the group's time-0 transform into each child
  (`bakeGroupIntoChild`) and reparents it to the first surviving ancestor. A group's own keyframes
  are dropped, as in the editor. Frame layers and bones are refused.
- `createSymbol(project, ids, { symbolId, instanceId, name, button })` moves members and their
  subtrees into a new `SymbolAsset` and leaves an identity instance anchored at the content centre.
- `placeInstance(project, symbolId, { id, name, x, y, insideSymbolId })` puts the content's centre
  at x/y (or where the content was drawn) and refuses a symbol that would contain itself.
- `withSymbol(project, symbolId, fn)` is the symbol counterpart of `withScene`: `fn` sees the
  symbol's objects, and the result is written back into the symbol.

**MCP.** `Session.editingSymbolId` scopes every object tool. A `scoped(session, fn)` helper picks
`withSymbol` or `withScene` and replaces the old direct `withScene` calls. New tools: `group`,
`ungroup`, `create_symbol`, `place_instance`, `edit_symbol` and `exit_symbol`. Selecting or
adding a scene, `new_short`, `load_*` and `open_file` all leave the symbol. Undo keeps the
session inside the symbol unless the restored document no longer has it. Edit replies say when
the session is inside a symbol.

**DSL.** `{ type: 'group', children }`, `{ type: 'instance', symbol, x?, y? }` and a top-level
`symbols: [{ id, name?, button?, objects }]`, compiled before any scene so every scene shares the
library. A symbol may place symbols listed before it. Decompile writes groups with an explicit
`anchor`, writes an instance's `anchor` only when it isn't the content centre, and orders
symbols so each comes after the symbols it uses. Per-instance timing (time remap, loop mode,
phase) and button member states aren't in the DSL yet. Before this slice, decompile skipped
groups and wrote their children flat. Now it writes the group.

## Slice 3 design

**Bare-Node renders.** `runtime/src/frame.ts` used `CSS.escape` for scene groups, gradient defs and
text-path defs. Node has no global `CSS`, so every multi-scene render failed outside the browser.
The runtime now has `cssEscape`, which uses `CSS.escape` when the platform has it and otherwise
the CSSOM serialization algorithm. `runtimeSource.generated.ts` is regenerated.

**One scene.** `isolateScene(project, idOrIndex)` (`@savig/core`) returns a preview project that
plays just that scene from its own time 0: no transition in, no audio. It's for renders only.

**Region.** `RasterOpts.region` / `GifOpts.region` (`{ x, y, width, height }` in artboard units)
becomes the export's viewBox, so the output zooms in on that part of the artboard.

**Contact sheet.** `renderContactSheet(project, { count | times, columns, cellWidth, region,
background })` (`@savig/core/node`) rasterizes each moment with `renderFramePng`, then lays the
rasters out as `<image>` cells with a time and frame label in a wrapper SVG that resvg renders
once. Wrapping rasters avoids the def-id collisions that blocked stitching frame SVGs. Default
moments are `count` (9, at most 48) frames spread evenly from the first frame to the last,
snapped to whole frames.

**MCP.** `render_frame`, `render_gif` and the new `render_contact_sheet` take `scene` (id or
index) and `region`. None of them change the document, so they add no undo steps.

## Slice 4 design

**Schemas.** `packages/core/src/schema/shortdoc.schema.json` (type `ShortDoc`) and
`project.schema.json` (type `Project`, a `.savig`'s `project.json` after migration) are generated
from the TypeScript types by `ts-json-schema-generator` (`pnpm build:schema`,
`packages/core/scripts/`). A test regenerates them and fails if the committed files are stale.
Tagged unions (objects by `type`, assets by `kind`, transitions, gradients) are rewritten to
`oneOf` + `discriminator`, so the validator checks only the branch the tag names. Interfaces are
closed (`additionalProperties: false`), so a misspelt field is an error.

**Pointed errors.** `checkShortDoc(doc)` / `checkProjectJson(project)` (`@savig/core/schema`, a separate entry so the editor bundle never loads Ajv)
return `{ path, message }` with readable paths (`objects[2].style.fill`). Messages: unknown field
with a "did you mean" (edit distance) or "it goes inside style" (the field belongs to a sibling
object property); unknown tag with the closest valid one and the list; missing field; wrong type
with the value received; and one line per `anyOf` listing the accepted values (easings, blend
modes, events). At most 25 issues by default.

**Where it runs.** `load_dsl` checks the doc first and loads nothing on failure. `open_file`
lists up to 10 schema problems after validation. `compileShort` itself is unchanged, so
programmatic callers keep their current behavior.

**Validate.** New error codes: `duplicate-object-id` (two objects in a scene or symbol share an
id) and `parent-cycle` (a parent chain loops). The sugar-caddy files hit both: a group and a
drawing share ids like `sweet-tee:upperL`, and the drawing names itself as its parent. That made
`decompileProject` loop forever. The DSL's `inFrameLayer` walk now has a cycle guard.

## Slice 5 design

**Package.** `packages/cli` (`@savig/cli`) sits at the top layer beside `packages/mcp`.
`src/cli.ts` exports `runCli(argv, io)`, which returns the exit code, so it can be tested without
a process. `src/main.ts` wires it to the process, and `bin/savig.mjs` runs it through tsx because
workspace packages are consumed as source. Run it from the repo with `pnpm savig <command>`.

**Inputs.** A `.savig` (zip magic), a project `.json` (has `meta.version` and `assets`; migrated
like a file) or a ShortDoc `.json` (schema-checked, then compiled). Every command except
`validate` refuses a doc that fails its schema, with the pointed errors from slice 4.

**Commands.** `describe`, `validate [--json]` (schema issues plus `validateProject`; exit 1 on
any error), `dsl [-o]`, `render -o` (`--time`, `--width`), `sheet -o` (`--count` or `--times`,
`--columns`, `--cell-width`), `gif -o` (`--fps`, `--width`) and `export -o --format
html|svg|css-svg|static-svg|lottie|sprite-sheet|savig`. The previews take `--scene`,
`--region x,y,w,h` and `--background`. Lottie warnings go to stderr. Video stays in the editor
and the desktop app, since it needs ffmpeg.

**Exit codes.** 0 for success, 1 for bad input or validation errors, 2 for a usage mistake (the
message points to `savig help`).

## Slice 6 design

**Library.** `core/src/character.ts` turns the helpers the sugar-caddy generator grew into a
supported, pure API. A `CharacterRig` is named `joints` (pivot, optional parent), `parts` (ShortDoc
shapes, back to front, optionally hung on a joint) and `swaps` (a slot with alternative drawings,
one shown at a time: mouths, eyes, hands). `buildCharacter(rig, { keys, swapBlend })` returns one
ShortDoc group, so the result goes through the same compiler, schema and validator as any doc.

**Ids.** Every id is `<rig.id>:<joint or part>`, swap options are `<rig.id>:<slot>.<option>`, and
the builder refuses a name used twice. Two characters from one rig never collide, and the group id
is never shared with a drawing (the sugar-caddy files' duplicate-id bug).

**Keys.** A `CharacterKey` sets joint poses, swaps and the root pose at a time. Each joint property
and each swap slot is keyed only at the keys that mention it, so a walk, a blink and a head turn
merge without flattening each other. A property with one value becomes a `base` value, not a track.
Joint rotations are written raw (`rotationMode: 'raw'`, now also accepted by `setKeyframe` and the
DSL keyframe), so -170 to 170 turns the long way, as written. Swaps cross-fade over `swapBlend`
seconds (default one frame at 24 fps) ending at their key.

**Helpers.** `walkCycleKeys` (contact and passing poses, counter-swinging arms, a bob),
`blinkKeys`, `bounceInKeys`, `textToVisemes` / `lipSyncTextKeys` (rough mouth shapes from text,
for dialogue with no audio; the audio path stays `lip_sync`), `twoLinkIK` (upper and lower angles
that put a two-segment limb's end at a point) and `pathFromSvg` (SVG `d` to PathData, scaled and
offset; the engine now exports `parsePathD`).

**Agents.** `addShortObjects(project, objects)` compiles DSL objects into an open document (ids
already in use are refused first). MCP gains `add_objects` (any DSL objects into the current scene
or symbol, schema-checked), `add_character` (rig, keys and canned `performances`: walk, blink,
bounceIn, say) and `two_link_ik` (read-only).

## Slice 7 design

**Model.** `SceneObject`, `Scene` and `Project` gain optional `notes` (free text, up to 10,000
characters) and `tags` (up to 32 short labels, trimmed, no case-insensitive repeats). `Scene` and a
single-scene `Project` gain `markers`: named moments `{ id, time, label }` on that timeline, kept
sorted. Promoting to multi-scene moves the project's markers into scene 0; demoting moves them back
and folds the last scene's notes and tags into the document's. Absent fields keep parity, and the
pure helpers live in `engine/src/notes.ts` (`withNotes`, `normalize*`, `sceneMarkers`,
`withSceneMarkers`, `stripAuthoringNotes`).

**Not exported.** This is authoring metadata, and notes can be private, so the HTML bundle embeds
the project through `stripAuthoringNotes`; the other exporters never read these fields. The
`.savig` file keeps them. `sanitizeNotes` drops malformed values on load. No version bump: older
builds ignore the fields.

**Editor.** The Inspector shows Notes (a textarea) and Tags (comma separated) for a shape or group,
and with nothing selected, the document's notes, the active scene's (multi-scene) and its markers
(label, time, remove, "Add marker" at the playhead). Markers draw as flags on the Timeline ruler;
clicking one moves the playhead there. "Add marker at playhead" is also a command. Each edit is one
named undo step. Markers are not available inside a symbol.

**Agents.** Core `notes.ts`: `setObjectNotes`, `setDocumentNotes`, `setSceneNotes`, `addMarker`,
`updateMarker`, `removeMarker` (by id or exact label), `listMarkers`, `markerTime`.
`findObjects` takes `tag` and `text` (name, id, notes or tags) and returns tags and notes. `describe`
prints document, scene and object notes, tags and markers; `validate` warns `marker-out-of-range`.
The DSL accepts `notes` / `tags` on every object, scene and the doc, and `markers: [{ t, label, id? }]`
on a scene or a single-scene doc, and decompiles them. MCP: `set_notes`, `add_marker`,
`update_marker`, `remove_marker`; `find_objects` gains `tag` and `text`.

## Slice 8 design

**Opt-in.** The desktop app runs no server until the user turns on Help > Allow AI Agent
Connections (remembered in userData; `SAVIG_AGENT_BRIDGE=1` turns it on for one run). Turning it
off, or quitting, stops the server and removes the info file.

**Transport.** Main serves HTTP on 127.0.0.1 on a random port and writes
`~/.savig/agent-bridge.json` (`{ version, port, token, pid }`, mode 0600; `SAVIG_AGENT_BRIDGE_FILE`
overrides the path on both sides). Every request needs `Authorization: Bearer <token>` (compared
without early exit); requests with an `Origin` header or a non-loopback `Host` are refused, which
keeps web pages out (CSRF, DNS rebinding). Bodies are capped at 64 MB. The protocol is in
`services/src/platform/agentBridge.ts`: `GET /v1/document`, `POST /v1/document`
`{ baseRevision, project, label }` (409 on a stale revision), `POST /v1/undo` / `/v1/redo`
`{ steps }`, `GET /v1/history`, `GET /v1/ping`.

**Editor side.** Main forwards each call to the page over IPC (`agentPage.ts`, 30 s timeout,
replies only from the app's own frame). `apps/react/src/ui/agentBridgeHost.ts` answers from the
store: a revision counter bumps on every document change; an incoming project goes through
`migrateProject` (the same sanitizers as opening a file) and `applyExternalEdit`, one undo step
labeled "Agent: <tool and target>". Undo / redo / history use the editor's own History.

**MCP side.** `connect_editor` reads the info file, and from then on `dispatchTool` (server.ts)
reads the document before each tool call and posts the result back when it changed. If the user
edited in between, the call re-runs once on the fresh copy. `undo` / `redo` / `history` go to the
editor. `open_file` / `save_file` are refused while connected (the user saves);
`disconnect_editor` keeps a local copy. Audio binaries stay in the editor, so the agent's exports
of a linked document leave audio out.
