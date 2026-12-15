# Filter presets (roadmap 17, item 3)

## Goal

Save an object's filter stack as a named preset and apply it to other objects in one click, with
a few built-ins, kept in the personal preset library and shared as packs (like motion presets,
spec `2026-11-16-preset-library-design.md`).

## Model (engine `filterPresets.ts`)

`FilterPreset { id, name, filters: Omit<ObjectFilter, 'id'>[], builtin? }`, at most 16 filters.
Built-ins: Soft shadow, Neon (two glows), Embossed (bevel), Sunset glow (gradient glow).

- `filterPresetFromObject(obj, name, id, time)` copies the stack with every animated param frozen
  at `time`; colors, shadow color, ramp and a disabled flag are kept. Null without filters.
- `applyFilterPreset(obj, preset, 'replace' | 'append', makeId)`: replace swaps the stack and drops
  the old filter keyframes and filter modifiers; append adds after the existing filters. Fresh
  filter ids every time; the preset is never mutated.
- `isFilterPreset` validates kinds, known finite params, string colors, ramps (2..32 stops in 0..1).
- Packs: `{ format: 'savig-filter-preset-pack', version: 1, name?, presets }`;
  `readFilterPresetPack` accepts a pack, an array or one preset, skips malformed entries, throws
  when none are usable; `mergeFilterPresets` skips exact duplicates and re-ids taken or built-in
  ids. `resolveFilterPreset(ref)` finds by id or name (for agents).

Presets live outside the project: nothing in the file format changes.

## Editor

- Store `filterPresetLibrary` (not undoable) with `saveFilterPreset`, `applyFilterPreset` (every
  selected unlocked object, one undo step, returns the count), rename, delete,
  `setFilterPresetLibrary`, `importFilterPresetPack`, `filterPresetPack`.
- Storage `services/persistence/filterPresetLibrary.ts`: `localStorage['savig-filter-presets']`
  `{ version: 1, presets }`, best-effort; the app hook `useFilterPresetLibrary` loads, saves on
  change, reloads on another tab's change.
- Inspector: a preset row under Add filter (single object) and a Filter presets row in the
  multi-selection panel: Apply preset… (Built-in / My presets), Replace or Add, Save preset…, and
  ⋯ to rename / delete / export / import.
- ui-core `filterPresetsViewModel` (`canApply`, `canSave`, rows with "Glow + Bevel" summaries).

## Agents

Core builders and MCP `apply_filter_preset` follow in roadmap 17 item 11 (filter agents).
