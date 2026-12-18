# Transparent video export (roadmap 20, item 13)

Video exports were always opaque: frames went through JPEG on a white background. Motion
designers need alpha video to drop animations over footage.

## Formats

- **WebM, VP9 with alpha**: `-pix_fmt yuva420p -auto-alt-ref 0` (libvpx drops alpha with alt-ref
  frames on). Plays in Chrome / Firefox / Edge with transparency.
- **QuickTime MOV, ProRes** (new format): `prores_ks` profile 4 (**4444**, `yuva444p10le`) with
  alpha, profile 3 (422 HQ, `yuv422p10le`) without. Sound is `pcm_s16le`, as editing apps expect.
- **MP4** has no alpha; `transparent` is ignored there (and refused by the CLI / MCP).

`VideoArgsSpec.alpha` switches the input to `frame%05d.png` and the codec flags; absent = the
exact argv as before (parity). Verified with a real ffmpeg: the WebM keeps `ALPHA_MODE=1` through
the segment concat, the MOV decodes as `yuva444p12le`, and a half-transparent frame decodes back
at alpha 127.

## Editor

Export dialog: a **QuickTime (ProRes)** format (enabled when the native encoder has `prores_ks`)
and a **Transparent video** checkbox for WebM and MOV. With it on, `rasterizeSvgFrame` skips the
white fill and returns PNG. WebM and MOV need the desktop app's native ffmpeg: the in-browser
ffmpeg.wasm VP9 is still disabled (it crashes on real frames), so the web note says so.

Desktop: the ffmpeg argv validator allows `prores_ks`, `-profile:v 3|4`, `-auto-alt-ref 0`, the
alpha pixel formats and `.mov` / `.png` names; the probe reports `prores`.

## Agents

Core `renderVideo(project, { format, fps?, width?, transparent?, background? })` in
`core/node/videoExport.ts`: Node PNG frames into a system ffmpeg (`SAVIG_FFMPEG_PATH` or PATH)
with the same argv builders. Silent (no Node sound mix). At most 3,600 frames. CLI
`savig video file -o out.webm|.mov|.mp4 [--transparent] [--fps] [--width]`; MCP `render_video`.
