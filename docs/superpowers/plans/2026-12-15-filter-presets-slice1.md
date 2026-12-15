# Filter presets, slice 1 (roadmap 17, 10/17)

Spec: `specs/2026-12-15-filter-presets-design.md`.

1. engine `filterPresets.ts` + tests (built-ins, save with frozen params, replace / append, packs,
   merge, resolve).
2. editor-state `filterPresetSlice.ts`, `filterPresetLibrary` state; store tests (library outside
   undo, apply to many in one step skipping locked, rename / delete / packs).
3. services `filterPresetLibrary.ts` storage + tests; React `useFilterPresetLibrary` in `App`.
4. ui-core `filterPresetsViewModel` + `filterPresetIntents`; React `FilterPresets` in the Inspector
   (single and multi panels).
5. `e2e/filter-presets.spec.ts`: built-in, save, apply to three, undo, reload, delete.
