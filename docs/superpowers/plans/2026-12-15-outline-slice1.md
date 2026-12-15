# Outline panel, editor (roadmap 17, 6/17)

Spec: `../specs/2026-12-15-outline-design.md`.

1. Engine `outline.ts`: `buildOutline` (scenes, objects front-first, groups, symbol contents with a
   cycle guard, 5,000-node cap), `outlineText`, `outlineCategory`. Tests `outline.test.ts`.
2. Store: `outline` view preference (open, filter, hidden kinds) in `slices/outlineSlice.ts`;
   `revealObject` (moved out of Find and Replace) goes to any object.
3. ui-core `viewmodels/outline.ts` (`outlineViewModel`, `outlineIntents`); command `view.outline`.
4. React `OutlinePanel` (tree, filter, kind toggles, go to, rename via pencil / F2 / double-click).
   E2E `e2e/outline.spec.ts`.
