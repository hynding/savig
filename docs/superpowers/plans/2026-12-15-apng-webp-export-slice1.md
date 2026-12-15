# APNG and animated WebP export, slice 1 (roadmap 17, 12/17)

Spec: `specs/2026-12-15-apng-webp-export-design.md`.

1. services `animFrames.ts` (FramePlanner, diffRect, cropRgba, spanDurationsMs), `apng.ts`,
   `webp.ts` (VP8L + container); unit tests with an APNG decoder.
2. React `export/animatedImageExport.ts` (plan + orchestration over the GIF rasterizer) + tests.
3. Export dialog formats `apng` / `webp`, transparent + loop toggles; commands
   `file.exportApng` / `file.exportWebp`; desktop WebP save filter.
4. `e2e/animated-image-export.spec.ts` decoding both files with ImageDecoder.
