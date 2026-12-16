# Plan: .fla / XFL import core (roadmap 18, 16/18)

Spec: `specs/2026-12-16-fla-import-design.md`.

1. `services/src/import/xfl/xml.ts`: strict XML parser + tests (entities, depth limit, errors).
2. `edges.ts`: edge-string decoder, fill loops, stroke runs, quadratic → cubic + tests.
3. `geometry.ts`: matrix split, colour effects → colorTransform params, fills, gradient box mapping + tests.
4. `importXfl.ts`: `importFla` (zip, size cap, pre-CS5 refusal), `importXfl` (file map), layers,
   frame layers, folders, shapes, primitives, symbols and instance timing, text, background,
   9-slice; warnings for what is left out. `FlaImportError` in `errors.ts`.
5. Engine: `colorTransform` filter kind (FILTER_PARAMS + feColorMatrix), Inspector label and
   steps, palette command `filter.add.colorTransform`, MCP filter help. FORMAT 13.10.0 with a
   migration step; version strings in tests and e2e. `pnpm build:runtime`, `pnpm build:schema`.
6. Verify against a corpus of XFL documents with reference renders (Node raster vs reference).
