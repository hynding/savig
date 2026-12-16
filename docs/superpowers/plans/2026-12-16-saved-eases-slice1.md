# Saved eases: editor slice (roadmap 18, 2/18)

Spec: `specs/2026-12-16-saved-eases-design.md`.

1. Engine `eases.ts` + `Project.eases` + `SavedEase`; tests (presets start/end, overshoot, lookup,
   save/replace/delete, validation).
2. Format 13.7.0: `version.ts`, `formatMigrations` step, `sanitizeEases` (+ test), version strings
   in CLI, MCP, services, React and e2e tests; `pnpm build:schema`.
3. Store `easeSlice` (`saveEase`, `deleteEase`) + test.
4. ui-core `easePickerGroups` / `easePickerKey`; `EasingEditor` picker, save and delete (+ tests);
   Inspector passes the document's eases for keyframe and node easing.
5. E2E `saved-eases.spec.ts`: preset → readback, save, reload, the saved ease is listed and named.
