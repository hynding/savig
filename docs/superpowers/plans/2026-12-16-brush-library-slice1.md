# Brush library, slice 1 (Roadmap 18, 5/18)

Spec: `specs/2026-12-16-brush-library-design.md`.

1. engine `brushPresets.ts` (built-ins, validation, find/match, pack read/write/merge) + tests.
2. engine `buildBrushWidthFn` `pressureSensitivity` + tests; ui-core brush controller passes it.
3. store `brushLibrarySlice` (pick/save/delete/import/export, sensitivity) + tests.
4. services `brushLibrary.ts` localStorage store + tests; React `useBrushLibrary` in `App`.
5. React `BrushLibraryControls` in the brush options bar; e2e `brush-library.spec.ts`.
