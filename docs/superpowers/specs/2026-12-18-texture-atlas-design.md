# Texture atlas export (roadmap 20)

Replaces roadmap 20 item 2 (input and dynamic text already shipped in roadmap 17). Steve picked
texture atlas export on 2026-12-18.

## What it does

File > Export Texture Atlas… renders every frame of the chosen library symbols, each on its own
timeline, and packs them into one PNG with a JSON atlas for game engines. Unlike the sprite sheet
(the whole Stage in a fixed grid), an atlas:

- holds several animations, one per symbol, named after it;
- trims each frame to its drawn pixels (`trimmed`, `spriteSourceSize`, `sourceSize`), so frames of
  different sizes pack tightly and still line up when played;
- stores identical frames once (several frame names point at one rectangle);
- gives each frame a `pivot`: the symbol's registration point (its origin) as a fraction of the
  source frame, which can lie outside 0..1.

The JSON is TexturePacker's "JSON (Hash)" shape (Phaser, PixiJS and most engines load it), with
Pixi's `animations` map and Aseprite-style `meta.frameTags` (one per symbol, in frame order).
Animate's own "Generate texture atlas" format is not copied (clean-room).

## Options

Symbols (default all), frames per second (1..60, default the project's), scale (0.05..8 px per
symbol unit), padding (0..64 px around and between frames, default 2), largest side (64..8192,
default 4096), trim (default on), store identical frames once (default on), power-of-two size.

## How

- `services/src/export/textureAtlas.ts` is the pure half shared by the editor and Node:
  `planTextureAtlas` (frame times per symbol from `symbolEffectiveDuration`, the capture box,
  unique clip names, limits), `isolatedSymbolProject` (an artboard the size of the capture box
  holding one instance of the symbol whose origin sits at the box corner, so frame t of the
  project is frame t of the symbol), `buildTextureAtlas` (trim, dedupe by hash + byte compare,
  shelf packing over several bin widths keeping the squarest result (then the smallest area), PNG + JSON) and
  `zipTextureAtlas`.
- The capture box is the symbol's drawn box over all its frame times
  (`interaction` `symbolAnimationBox`, built on `sceneContentAABB`) plus a margin of 10 % (at
  least 4 units) for strokes and filters; trimming removes the margin again. A frame that still
  touches the capture edge gives a warning that it may be cut off.
- Rendering goes through the shared frame pipeline, so the atlas matches every other export:
  the editor rasterizes `createFrameSource(clip.project)` on a canvas with a transparent
  background (`apps/react/src/ui/export/textureAtlasExport.ts`); agents use resvg (slice 2).
- Limits: 2,000 frames per atlas; a frame wider than the largest side, or frames that don't fit,
  are refused with a message saying what to lower.

## Slices

1. Editor: packer, dialog, `file.exportTextureAtlas` command (only available with symbols).
2. Agents: `@savig/core/node` `renderTextureAtlas` (symbols by id or library name, frames from
   resvg on a transparent background), CLI `savig atlas` (`--symbols`, `--fps`, `--scale`,
   `--padding`, `--max-size`, `--pot`, `--no-trim`, `--no-dedupe`), MCP `render_texture_atlas`
   (returns the PNG and the JSON; with `path`, saves the zip inside the MCP folder sandbox).
   No `describe` / `validate` change: an atlas is an export, not part of the document.
