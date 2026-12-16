# Copy Motion, Paste Motion and Paste Properties (roadmap 19, 10/17 and 12/17)

## Goal

Animate's Copy Motion / Paste Motion / Paste Motion Special: lift one object's animation and put it
on other objects, wherever they sit, from the playhead. Paste Properties picks which parts.

## Model

No format change. The clip lives in the editor store (`motionClipboard`), is never saved and
survives switching document tabs.

`engine/src/motionClip.ts`:

- `copyMotionClip(obj, time)`: the window runs from the first to the last transform or filter key
  (or is the pose at `time` with no keys). Transform keys are stored relative to the pose at the
  window's start, as custom motion presets store them: offset for x, y and rotation; factor for
  scale and opacity (absolute when that start value is 0). Easing and `rotationMode` are kept.
  Filters, their keyed params (times relative) and the blend mode come along. The static pose is
  kept too.
- `pasteMotionClip(obj, clip, { start, fps, parts?, staticValues? })`: for each chosen transform
  part (position = x/y, scale, rotation, opacity), keys inside the pasted window give way and the
  clip's keys land relative to the target's own pose at `start`. Without `eases` the keys take the
  default ease. `filters` replaces the target's filters and filter tracks; `blend` sets (or clears)
  the blend mode. With `staticValues` (Paste Properties), a part the source did not animate sets
  the source's static value instead (a key at `start` if the target animates that property).

## Editor

- Commands `edit.copyMotion` (Copy Motion), `edit.pasteMotion` (Paste Motion, every part) and
  `edit.pasteProperties` (Paste Properties…), in Edit. No default shortcuts (Animate has none).
- Paste Properties opens a dialog (optional `CommandHost.openPasteProperties`) with a checkbox per
  part; parts the clip carries start ticked. Hosts without the dialog paste everything.
- Paste goes onto every selected, unlocked object in the active scope, as one undo step
  ("Paste motion").

## Agents (12/17)

`@savig/core` `copyMotion` / `pasteMotion`, MCP `paste_motion` (from one object onto others).
