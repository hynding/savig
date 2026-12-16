# Ease presets and saved eases (roadmap 18, item 1)

Animate's classic ease presets and saved custom eases. Compared with AniCraft ADR 0081 (ease
presets and custom eases, saved in the document).

## Model

`Project.eases?: SavedEase[]` with `SavedEase = { id, name, easing: CubicBezierEasing }` (format
**13.7.0**, a `stampOnly` migration step). A key never points at a saved ease: applying one copies
its curve into the key's `easing`, so renderers, exports and older 13.x builds are unaffected and
absent stays byte-identical. `sanitizeEases` keeps well-formed curves (x in 0..1, y in -0.5..1.5,
the curve editor's range), the first of each id and name (any case), at most 200.

## Engine (`engine/src/eases.ts`)

- `BUILTIN_EASES`: Sine, Quad, Cubic, Quart, Quint, Expo, Circ and Back, each In / Out / In Out, as
  cubic-beziers (the standard CSS approximations; Back's overshoot is held to the editor's range).
- `easeByName(name, saved)`: the four basic names, then saved eases, then built-ins; case, spaces,
  dashes and underscores are ignored. Used by agents (DSL and MCP) in the agents PR.
- `easeNameOf(easing, saved)`, `saveEase(project, name, easing, id)` (same name replaces),
  `deleteEase(project, id)`, `isCubicBezierEasing`, `isSavedEase`.

## Editor

- `EasingEditor` gains an **Ease presets** picker (saved eases first, then the families) that shows
  the current curve's name when it matches, a **Save ease** name field for a custom curve, and
  **Delete saved ease** when the curve is a saved one. Used for keyframe and node easing.
- Store `saveEase(name, easing)` / `deleteEase(id)` (`easeSlice`), one undo step each; an empty
  name is a toast.
- ui-core `easePickerGroups` / `easePickerKey`.
