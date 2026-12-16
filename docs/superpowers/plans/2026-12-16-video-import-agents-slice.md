# Video reference import, slice 2 (agents) — roadmap 18 (13/18)

Spec: `specs/2026-12-16-video-import-design.md`.

1. core `addVideoReference(project, {frames, hold, start, x, y, id, name, guide = true, audio})`:
   `addImageSequence` + `setGuide` + an audio asset `<id>-audio` and clip `<id>-clip`; returns
   `binaries` for the WAV. Tests in `images.test.ts`.
2. core/node `video.ts`: `findFfmpeg` (SAVIG_FFMPEG_PATH, else PATH), `decodeVideo` (synchronous,
   the services argv builders on a temp folder; sound first; clear errors), `wavSeconds`.
3. MCP `import_video` {path, every, start, from, length, maxWidth, guide, sound, x, y, id, name}:
   sandbox-checked read, pictures through `addInScene`, sound on the master timeline and in the
   session binaries (saved with `save_file`), one undo step. Tests skip without ffmpeg.
4. README tool list; INDEX row.
