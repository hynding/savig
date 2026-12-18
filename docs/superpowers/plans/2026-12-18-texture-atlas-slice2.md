# Texture atlas export, agents (roadmap 20, PR 6/15)

Spec: `specs/2026-12-18-texture-atlas-design.md` (slice 2).

1. `core/src/node/textureAtlas.ts`: `renderTextureAtlas`, `resolveAtlasSymbols` (ids or names);
   exported from `@savig/core/node`. Tests render real symbols with resvg.
2. CLI `savig atlas <file> -o out.zip` with the atlas options; usage text and tests.
3. MCP `render_texture_atlas` (image + JSON; `path` saves the zip through `checkWrite`); tests.
4. README, CLAUDE.md command list, INDEX row marked complete.
