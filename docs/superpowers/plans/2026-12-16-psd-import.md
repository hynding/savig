# Plan: Photoshop import (roadmap 19, 15-16/17)

15/17 reader and importer:
1. `PsdImportError`; `readPsd` (header, sections, layer records, additional info, channel
   decoders raw / RLE / ZIP / ZIP+prediction, Lr16 / Lr32, merged image).
2. `importPsd`: tree, baked masks and clipping, trimmed PNG bitmaps, groups, opacity, blend modes,
   warnings; merged-image fallback.
3. Tests with a small writer (`psdFixture.ts`): compressions, PSB, groups, masks, clipping,
   warnings, errors. Smoke-checked against ImageMagick-written files (8-bit agrees with Pillow).

16/17 editor and agents:
4. File › Open `.psd` (new document), Library import / Stage drop as a symbol.
5. core `openPsd` / `importPsdInto`, CLI `savig import file.psd`, MCP `import_psd`; e2e spec.
