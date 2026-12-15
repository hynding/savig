# HTML publish settings, slice 1 (roadmap 17, 14/17)

Spec: `specs/2026-12-15-html-publish-settings-design.md`.

1. engine `HtmlPublishSettings` / `PublishSettings`, `Project.publish`; FORMAT 13.5.0, migration step;
   services `sanitizePublish.ts` + tests; version strings in tests.
2. services `buildBundle.ts` published page (scale, background, title, preloader, runtime options,
   separate files) + `zipBundle.ts`; tests incl. parity.
3. runtime `create` options `autoplay`, `loop`, `posterTime`; `pnpm build:runtime`, `pnpm build:schema`.
4. store `publishSlice.setHtmlPublishSettings` + test.
5. Export dialog format `html`, command `file.exportHtml`; `e2e/html-publish-settings.spec.ts`.
