# Photoshop (.psd / .psb) import (roadmap 19, 15-16/17)

## Goal

Open a layered Photoshop file as a Savig document (or bring it into one) with each layer where it
was, so artwork made in Photoshop can be animated. Clean-room: written from Adobe's published file
format description only.

## Reader (`services/import/psd/readPsd.ts`)

- Header: PSD (version 1) and PSB (version 2, 64-bit lengths, 32-bit RLE row counts).
- Colour modes: RGB, grayscale, CMYK (approximate conversion, warned) and duotone (as grayscale,
  warned); bitmap, indexed, Lab and multichannel are refused with "convert to RGB in Photoshop".
- Depths 8, 16 (high byte) and 32 (float, gamma-mapped to 8 bits, warned).
- Layer records: bounds, channels, blend key, opacity, clipping, hidden flag, layer mask (rect,
  default colour, disabled flag), Pascal name, then additional layer info: `luni` (Unicode name),
  `lsct` / `lsdk` (group start / end and the group blend key), `iOpa` (fill opacity). Other keys are
  recorded by name so the importer can warn about them.
- Channel data: raw, PackBits RLE, ZIP and ZIP with prediction. 16 / 32-bit documents keep their
  layers in the `Lr16` / `Lr32` blocks, which are read too.
- The merged image (raw or RLE) is read for documents with no layers.
- Limits: 512 MB file, 300,000 px a side, 120 megapixels a layer, 5,000 layers. Truncated or
  damaged data throws `PsdImportError`, never reads out of bounds.

## Importer (`services/import/psd/importPsd.ts`)

- Records (stored bottom first) become a tree: an end-of-group marker opens a group, the group's
  own record closes it.
- Each pixel layer becomes a PNG `ImageAsset` trimmed to its visible pixels and a bitmap object at
  its canvas position. Groups become group containers.
- Opacity × fill opacity on each layer; group opacity is pushed down into its layers (Savig groups
  don't draw opacity). Hidden layers and groups import hidden.
- Blend modes map to Savig's 15; a group's mode applies to the group (pass-through = none). Others
  (Dissolve, Linear Burn, Vivid Light, ...) draw as Normal with a warning. Byte-reversed keys from
  some writers ('mron') are understood.
- Layer and group masks, and clipping masks onto a layer below, are baked into each bitmap's alpha
  (a clipped layer also takes the base's opacity and visibility). Disabled masks are ignored.
  Clipping onto a group is not imported (warned).
- Left out, warned once each: adjustment layers, fill layers, layer effects, vector masks. Text
  layers stay pictures (warned).
- A document with no layers imports its merged image as one "Background" bitmap.

## Editor and agents (16/17)

File › Open takes `.psd` / `.psb` as a new document; Library import and Stage drop bring one in as a
symbol. CLI `savig import file.psd`; MCP `import_psd`.
