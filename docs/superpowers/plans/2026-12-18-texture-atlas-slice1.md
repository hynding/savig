# Texture atlas export, editor (roadmap 20, PR 5/15)

Spec: `specs/2026-12-18-texture-atlas-design.md`.

1. `services/src/export/textureAtlas.ts`: plan, isolated symbol project, trim / dedupe / shelf
   pack, atlas JSON, zip; unit tests with synthetic frames.
2. `interaction` `symbolAnimationBox` (drawn box over a symbol's frame times).
3. `apps/react/src/ui/export/textureAtlasExport.ts`: render each clip through the frame source.
4. `TextureAtlasDialog` (symbols, fps, scale, padding, largest side, trim, dedupe, power of two),
   command `file.exportTextureAtlas`, host `openTextureAtlas`.
5. e2e `texture-atlas.spec.ts`: a rectangle made into a symbol exports a trimmed frame.
