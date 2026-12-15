# Bevel and gradient filters, slice 1 (roadmap 17, 9/17)

Spec: `specs/2026-12-15-bevel-gradient-filters-design.md`.

1. engine `types.ts`: new kinds, `shadowColor`, `ramp`. `filters.ts`: params, defaults,
   `filterRamp`, `bevelPrimitives`, `rampPrimitives`; tests for structure-by-kind and defaults.
2. Format 13.4.0: `version.ts`, `migrate.ts` stamp step, `sanitizeFilters` keeps the new fields;
   version strings in tests and e2e.
3. Store `setFilterShadowColor`, `setFilterRamp`; ui-core inspector VM (labels, `options` /
   `toggle` params, `shadowColor`, `ramp`, intents); palette commands.
4. React Inspector: type select, knockout checkbox, shadow color, `FilterRampEditor`.
5. Tests: Node raster renders (bevel edges, gradient glow outside, gradient bevel), export + SMIL,
   persistence, store; `e2e/bevel-filters.spec.ts`. `pnpm build:runtime`, `pnpm build:schema`.
