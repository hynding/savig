# Interactive movie clips (roadmap 20, slices 1–4)

## Goal

Scripts control symbol instances the way Flash movie clips answer `play()`, `stop()`,
`gotoAndPlay()` and `gotoAndStop()`; viewers can drag clips and drop them on targets; handlers can
wait, repeat, open links and change rotation, scale and fill; the editor offers ready-made
snippets; agents get all of it.

## Slices

1. **Clip timeline control** (this file's first part): `clipPlay`, `clipStop`, `clipGoto`,
   `clipStep` actions and the `frameOf('id')` built-in. FORMAT 13.15.0.
2. **Drag and drop**: `startDrag` / `stopDrag` actions, a `drop` pointer event on the dragged object,
   `hitTest('a', 'b')`, `mouseX` / `mouseY`. FORMAT 13.16.0.
3. **Timers, links and more overrides**: `startTimer` / `stopTimer` with a `timer` global event,
   `openUrl`, `setRotation`, `setScale`, `setFill`; the Code Snippets panel.
4. **Agents**: core builders, describe and validate coverage, DSL and MCP.

## Slice 1: clip timeline control

### Model

`BehaviorAction.kind` gains `clipPlay | clipStop | clipGoto | clipStep`. All are object actions:
`args.targetId` names a top-level symbol instance (absent = the behavior's own object; project
handlers must name one).

- `clipPlay`, `clipStop`: run or hold the instance's own timeline from the frame it shows now.
- `clipGoto`: `args.frame` (SavigScript, 1-based frame at the project fps) or `args.label` (a
  frame label on a frame-layer key inside the symbol; label wins when both are set). Then plays
  when `args.play` is `'true'`, else stops.
- `clipStep`: `args.by` frames (SavigScript, default 1, negative steps back) and stops. A looping
  clip wraps; a play-once clip stops at either end.

`frameOf('id')` returns the 1-based frame an instance shows (controlled or authored); like
`xOf`, it takes one string literal.

Older 13.x builds drop unknown actions in the sanitizer, so the change is a minor bump
(13.15.0, stamp-only migration).

### Engine

`engine/clipControl.ts` holds the pure helpers: `ClipState { playing, base, at }`, `clipInfo`
(the symbol's effective length, the instance's speed, loop unless its timing says play once),
`clipTimeAt`, `clipFinished`, `clipFrameTime` / `clipFrameAt`, `clipLabelTime` / `clipLabels` and
`authoredClipTime`.

The interactive session keeps a `ClipState` per controlled instance. A controlled clip runs on
the **wall clock** (`SessionHost.wallNow`, falling back to `now`), so it keeps playing while the
main timeline is stopped — the usual Flash pattern of a stopped root with clips that animate.
The session exposes `clipTimes()` (instance id → internal seconds now) and `animating()` (any
controlled clip still running). `reset()` hands every clip back to its authored timing.

`FlattenOptions.clipTimes` / `FrameOptions.clipTimes` replace an instance's authored remap
(`instanceChildTime`) with the controlled time. Unlisted instances, and every static export, are
unchanged (parity).

### Players

- **Runtime**: passes `clipTimes` to every frame and keeps its frame loop running while
  `animating()`, even when the main clock is stopped or has ended.
- **Editor preview**: `applyFrame` and the overrides-only repaint pass `clipTimes`; a small frame
  loop runs while paused and a clip is animating.

### Editor

The Behaviors section lists the four actions with a target picker, frame / by expressions, a
label field and a "play" checkbox for `clipGoto`.

### Validate

`clip-target-not-symbol` (target is not a symbol instance), `clip-label-missing`,
`clip-goto-missing` (neither frame nor label); `frame` and `by` are checked as expressions.

### Limits

Only top-level instances are controllable in v1 (the session's object index); nested instances
keep their authored timing. Static exports (SMIL, CSS, Lottie, video) draw the authored timing,
as they do for every other behavior.

## Slice 2: drag and drop

### Model

- `PointerEventKind` gains `drop`, fired on an object when a drag of it ends.
- `startDrag` (object action: `args.targetId`, else the behavior's own object; `args.lockCenter`
  `'true'` centres the object's drawn bounds on the pointer first). `stopDrag` ends the current
  drag. One drag at a time; a new `startDrag` drops the previous object first.
- A drag also ends at the next pointer release after the event that started it, so the usual
  "start on press" needs no `stopDrag`, and "start on click" runs until the next release.
- The dragged object moves through the same `dx` / `dy` override as `setPosition`, so it keeps
  its place after the drop and `setPosition` can snap it.
- SavigScript: `mouseX` / `mouseY` (pointer in stage space, 0 before the first move) and
  `hitTest('a', 'b')` (do the two objects' drawn bounds overlap now). `hitTest` takes two string
  literals, the grammar's only comma.

FORMAT 13.16.0 (stamp-only; older 13.x builds drop the new event and actions).

### Session and players

`InteractiveSession.pointerMove(x, y)` and `dragging()`; `SessionHost.bounds(id)`. Stage space is
the space of the drawn leaves (the parent of the top-level nodes). `runtime/pointer.ts`
(`stagePoint`, `objectStageBounds`, re-exported from `@savig/runtime/frame`) maps client points
and measures an authored object's leaves (`getBBox` + CTM), shared by the player and the editor
preview. Both feed every press and move into the session, and a release over empty stage reaches
the session too. The player sets `touch-action: none` on the stage when a behavior drags.

### Limits

Drags move in stage space; under an animated camera the object follows the pointer in the
world, not on screen. hitTest uses bounding boxes, not shapes.
