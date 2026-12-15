# Frame-sequence export, slice 1 (roadmap 17, 13/17)

Spec: `specs/2026-12-15-frame-sequence-export-design.md`.

1. services `frameSequence.ts` (plan, names, zip) + tests.
2. React `export/frameSequenceExport.ts` (PNG / JPEG via canvas, SVG markup) + tests.
3. Platform `saveFolder` (host), bridge `saveFilesToFolder`, desktop IPC + `sanitizeFolderFiles`
   + tests; desktop host delegates.
4. Export dialog format `frames`, command `file.exportFrames`.
5. `e2e/frame-sequence-export.spec.ts` (PNG, JPEG range, SVG zips).
