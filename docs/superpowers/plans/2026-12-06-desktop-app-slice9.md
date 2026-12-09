# Desktop app — slice 9: video export upgrades

Spec: `specs/2026-12-06-desktop-app-design.md`

- [ ] `videoArgs`: optional `native` on the spec; native VP9 keeps libvpx row multithreading
      instead of the wasm core's single-thread pins. Absent = today's argv.
- [ ] `FfmpegSession.native`; `PlatformHost.nativeVideoEncoder()` → `{ h264Label, webm }`
      (replaces slice 8's `describeVideoEncoder`). WebM needs VP9 + Opus.
- [ ] `videoExport`: the WebM frame cap applies only without a native encoder (checked before
      any ffmpeg work, and again if the native session could not start); a native session
      writes WebM through the same segmented pipeline as MP4.
- [ ] Export dialog: WebM enabled with a native encoder, the in-browser WebM note, frame-cap and
      long-project warnings hidden, encoder named for MP4 and WebM.
- [ ] Tests: native VP9 args, long native WebM (16 segments, no cap), cap fallback, dialog,
      validator over native WebM argv; desktop e2e WebM export (EBML header) and disabled WebM
      in the wasm fallback.
