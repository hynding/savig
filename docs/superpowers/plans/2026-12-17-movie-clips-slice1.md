# Plan: movie-clip control (roadmap 20, 1/15)

Spec: `specs/2026-12-17-interactive-movie-clips-design.md` (slice 1).

1. Engine `clipControl.ts` + tests (clip info, wall-clock time, frames, labels).
2. `FlattenOptions.clipTimes` in `flattenInstances`; `FrameOptions.clipTimes` in `computeFrame`.
3. Action kinds in `types.ts`; session clip state, `clipTimes()`, `animating()`, `wallNow`;
   `frameOf` built-in in the parser and evaluator; session tests.
4. Runtime: pass `clipTimes`, keep the loop alive while animating; `pnpm build:runtime`.
5. Editor preview: `applyFrame`, overrides-only repaint and a paused frame loop.
6. Behaviors section: the four actions and a checkbox arg kind.
7. Sanitizer arg keys, validate codes, FORMAT 13.15.0 + migration, version fixtures, schemas.
8. E2E `movie-clip-control.spec.ts`: preview and published page.
