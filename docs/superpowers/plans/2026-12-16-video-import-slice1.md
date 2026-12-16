# Video reference import, slice 1 (editor) — roadmap 18 (12/18)

Spec: `specs/2026-12-16-video-import-design.md`.

1. services `import/videoFrames.ts`: `videoFrameArgs`, `videoAudioArgs`, `normalizeVideoOptions`,
   `videoFrameBudget`, `videoInputName`, `extractVideoFrames(session, name, bytes, opts)`; tests
   with argv snapshots and a real system ffmpeg (skipped without one).
2. desktop `ffmpeg.ts` allowlist for the decode argv; tests accept every builder argv and refuse
   filter injection.
3. store `importVideo` (shares `placeSequence` with `importImageSequence`): guide flag, audio
   clip, one undo step; tests.
4. React `VideoImportDialog` + `videoImport.ts` (`importVideoFile`, `wavDuration`); Library
   "Import Video" input.
5. e2e `video-import.spec.ts` with `e2e/fixtures/clip.webm` (1 s, 8 fps, tone).
