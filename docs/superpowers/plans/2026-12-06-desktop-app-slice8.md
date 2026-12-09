# Desktop app — slice 8: native video encoder

Spec: `specs/2026-12-06-desktop-app-design.md` (§ffmpeg licensing, §Native encoding security)

- [ ] `services/export/videoArgs.ts`: `H264Encoder` + optional `h264Encoder` / `width` / `height`
      on the spec; `videoCodecArgs` (VideoToolbox / Media Foundation / OpenH264 by bitrate,
      `h264Kbps`); `parseFfmpegEncoders`, `pickH264Encoder`. Absent encoder = libx264, byte-identical.
- [ ] `services/platform/host.ts`: `FfmpegSession` (the old `FfmpegClient` shape plus
      `h264Encoder`); optional `PlatformHost.createFfmpeg` / `describeVideoEncoder`.
      `videoExport` uses the host's session when it offers one, else ffmpeg.wasm.
- [ ] Main `ffmpeg.ts`: `resolveFfmpegPath`, `probeFfmpeg`, `validateFfmpegArgs`,
      `validateConcatList`, `FfmpegJobs` (temp folder per job, per-window ownership, spawn with
      `-progress pipe:1`, kill on close / reload / quit).
- [ ] IPC `ffmpegInfo/Open/Write/Exec/Read/Remove/Close` + `ffmpegProgress`; bridge `ffmpeg`.
- [ ] Desktop host `createNativeFfmpeg` (frame progress from `-frames:v`); the export dialog names
      the native encoder.
- [ ] Bundling: `scripts/ffmpeg/build-macos.sh`, `fetch-windows.sh`, electron-builder
      `extraResources` from `vendor/ffmpeg`; release workflow builds (cached) / fetches it.
- [ ] Tests: videoArgs encoder args, argv validator against every videoArgs argv, real encode with
      the system ffmpeg, desktop host session; `e2e/desktop/desktop-video.spec.ts` (native MP4 +
      temp folder cleanup, wasm fallback without ffmpeg).
