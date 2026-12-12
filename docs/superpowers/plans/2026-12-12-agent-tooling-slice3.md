# Agent tooling — slice 3: better previews

Spec: `specs/2026-12-12-agent-tooling-design.md` (§Slice 3 design)

- [ ] Runtime `cssEscape` replaces `CSS.escape` in `frame.ts`; `pnpm build:runtime`.
- [ ] `@savig/core` `isolateScene`; `RasterOpts.region` / `GifOpts.region` via `regionViewBox`.
- [ ] `@savig/core/node` `renderContactSheet` + `contactSheetTimes`.
- [ ] MCP `render_contact_sheet`; `scene` + `region` on `render_frame`, `render_gif` and the sheet.
- [ ] Tests: multi-scene render with no `CSS` global, `cssEscape` cases, isolated scene pixels,
      region zoom, sheet layout, MCP previews leave history alone.
- [ ] INDEX row and README.
