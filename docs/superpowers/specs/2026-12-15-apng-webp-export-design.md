# APNG and animated WebP export (roadmap 17, item 4)

## Goal

Lossless animated images with full alpha, next to GIF (256 colors, 1-bit alpha): Animated PNG
(plays in every current browser) and animated WebP (smaller for flat art).

## Encoders (`@savig/services`, pure TypeScript, Node and browser)

- `export/animFrames.ts`: `FramePlanner` streams frames: a frame identical to the previous one
  merges into it (its span grows); otherwise only the changed rectangle is stored (origin rounded
  to an even pixel for WebP). Only the previous frame is kept in memory. `spanDurationsMs` rounds
  cumulatively so long animations don't drift.
- `export/apng.ts`: `createApngEncoder({ fps, loopCount })` / `encodeApng(frames, opts)`.
  RGBA 8-bit, adaptive per-row filters, fflate zlib level 9. `acTL` (frames, plays; 0 = forever),
  `fcTL` with the changed rectangle, dispose none, blend source; delays exact as `span / fps` when
  fps is whole. One distinct frame gives a still PNG (`encodeRgbaPng`).
- `export/webp.ts`: a small VP8L (lossless) encoder: subtract-green transform, LZ77 copies from
  the left pixel (distance code 2) and the row above (code 1), length-limited canonical prefix
  codes with simple codes for 1-2 symbols. No color cache or predictor transform, so files are
  bigger than libwebp's, but exact and dependency-free. `createWebpEncoder` writes VP8X
  (alpha + animation), ANIM (transparent background, loop count) and one ANMF per stored frame
  (do not blend, dispose none). One distinct frame gives a still lossless WebP.

## Editor

The export dialog gains **Animated PNG (APNG, lossless)** and **Animated WebP (lossless)**: fps
1..60, width 16..3840, Transparent background (default on; off paints white) and Loop forever
(off plays once). Palette: Export Animated PNG (APNG)…, Export Animated WebP…. Files are named
`<name>.png` / `<name>.webp` (desktop save filter for WebP added). Frames come from the same
rasterizer as GIF export.

## Agents

MCP `render_apng` / `render_webp` and CLI `savig apng|webp` follow in roadmap 17 item 14.

## Tests

Encoder unit tests decode APNG frames pixel for pixel and check WebP chunk structure, prefix
coding and code-length limits; the e2e decodes both files with the browser's ImageDecoder (two
frames, transparent corner, opaque rect in frame 1 only).
