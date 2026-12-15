# Export agents + CLI, slice 2 (roadmap 17, 14/17 part 2)

Spec: `specs/2026-12-15-html-publish-settings-design.md` (Agents), with
`specs/2026-12-15-apng-webp-export-design.md` and `specs/2026-12-15-frame-sequence-export-design.md`.

1. core `publish.ts` (`setPublishSettings`, `publishSettingsOf`, `describePublish`), describe line,
   ShortDoc `publish`; `pnpm build:schema`; tests.
2. core/node `animatedImage.ts` (`renderAnimatedImage`, `renderFrameSequence`); tests (structure +
   Pillow check by hand).
3. MCP `render_apng`, `render_webp`, `render_frames`, `set_publish_settings`, `export_html`, all
   behind the folder sandbox; `exportTools.test.ts`.
4. CLI `apng`, `webp`, `frames` (+ `--once`, `--from`, `--to`); README, CLAUDE.md.
