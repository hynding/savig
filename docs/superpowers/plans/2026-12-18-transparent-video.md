# Transparent video export (roadmap 20, PR 13/15)

Spec: `specs/2026-12-18-transparent-video-design.md`.

1. `videoArgs.ts`: `VideoFormat` + 'mov', `VideoArgsSpec.alpha`, `hasAlpha`, `videoFrameFileName`,
   VP9 alpha / ProRes codec args, MOV audio, `videoMime('mov')`.
2. Editor: `exportVideo` `transparent` (PNG frames, transparent raster), `rasterizeSvgFrame`
   PNG path, dialog format + checkbox.
3. Desktop: argv validator, probe `prores`, `NativeVideoEncoder.mov`.
4. Agents: core `renderVideo`, CLI `savig video`, MCP `render_video`.
5. Tests: videoArgs, videoExport, dialog, desktop validator, real-ffmpeg core / MCP tests (skipped
   without ffmpeg), CLI.
