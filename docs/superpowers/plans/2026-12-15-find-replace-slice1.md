# Find and Replace, editor (roadmap 17, 5/17)

Spec: `../specs/2026-12-15-find-replace-design.md`.

1. Engine `findReplace.ts`: sites for text, font, color, name; `findPattern`, `findQueryError`,
   `findInProject`, `replaceInProject` (match-by-match text replacement, swatch-linked colors skipped).
   Tests `findReplace.test.ts`.
2. Store `slices/findSlice.ts`: `find` state (survives newProject), `openFind`, `closeFind`,
   `setFindQuery`, `setFindReplacement`, `findNext`, `goToFindHit`, `replaceCurrent`, `replaceAll`;
   selectors `engineFindQuery`, `selectFindResults`. Tests `findSlice.test.ts`.
3. ui-core `viewmodels/findReplace.ts` (`findViewModel`, `findIntents`); commands `edit.find`
   (Mod+F), `edit.findNext` (F3), `edit.findPrevious` (Shift+F3).
4. React `FindPanel` over the Stage's top-right corner. E2E `e2e/find-replace.spec.ts`.
