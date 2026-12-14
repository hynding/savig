# Lottie import, slice 1: the importer core

Spec: `specs/2026-12-14-lottie-import-design.md`.

- [ ] `services/src/import/lottie/props.ts`: read static and keyed properties (both key forms),
      eases per dimension, holds, `combine` / `resample` for derived channels, `LIMITS`.
- [ ] `lottie/build.ts`: the node tree, `flattenNodes` (bottom-up zOrder), `transformGroups`
      (anchor, split and curved position, skew, raw rotation), `motionPathFrom`,
      `pushDownOpacity`.
- [ ] `lottie/shapes.ts`: groups, runs, geometry (`sh`, `rc`, `el`, `sr`), paints, gradients,
      dashes, trims.
- [ ] `lottie/importLottie.ts`: the composition, shape and solid layers, in/out points, blend
      modes, warnings; `LottieImportError` in `errors.ts`; export from `@savig/services`.
- [ ] Unit tests (`importLottie.test.ts`) and export → import raster round trips
      (`core/src/node/lottieImport.test.ts`).
- [ ] typecheck, lint, unit, e2e.
