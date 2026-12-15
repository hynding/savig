# HTML publish settings (roadmap 17, 14/17)

Animate's Publish Settings for HTML, for Savig's export bundle (`index.html` + `savig-runtime.js`).

## Model

`Project.publish?: { html?: HtmlPublishSettings }` (format 13.5.0, optional, parity: absent or empty
settings export the exact page they did before, byte for byte):

| field | values | effect |
|---|---|---|
| `scale` | `fit` (default) · `fill` · `stretch` · `none` | `preserveAspectRatio` `xMidYMid meet` / `slice` / `none`; `none` = the artboard's own pixel size |
| `align` | `center` (default) · `top-left` | only with `scale: none` |
| `background` | CSS color (hex, keyword, rgb/hsl with numbers) | page background (default `#111`) |
| `autoplay` | boolean (default true) | false: the page waits for a click/tap, then plays from 0 with audio |
| `posterTime` | seconds ≥ 0 | the frame shown before play when autoplay is off |
| `loop` | boolean | overrides the document's loop setting |
| `preloader` | boolean | a "Loading…" status line removed once the player starts |
| `title` | text ≤ 200 chars | the page `<title>` (escaped) |
| `separateFiles` | boolean | `savig-project.json` (+ `savig-audio.json`) next to `index.html`, fetched at load (needs a web server) |

`publish` itself is stripped from the project embedded in the page.

## Safety

`sanitizePublish` (load) and `cleanHtmlPublishSettings` (store, exporters) keep only well-formed
values. Colors must match a plain-color pattern, so no CSS can be injected; the title is HTML-escaped.

## Editor

File > Export HTML (Publish Settings)… (`file.exportHtml`) opens the export dialog with format
"HTML page (zip)" and the settings. Export saves them in the document as one undo step
(`setHtmlPublishSettings`, "Set HTML publish settings"), so the next export and the plain Export
bundle use them too.

## Agents

Slice 2 (14/17 part 2): core `setPublishSettings` / `publishSettingsOf` (fail loud; null clears,
`replace` starts over), a `Publish (HTML):` describe line, ShortDoc `publish: { html }` (round-trips),
MCP `set_publish_settings` and `export_html` (zip to a sandboxed path). Node renders for the other
roadmap-17 formats: core/node `renderAnimatedImage` (APNG / WebP, same encoders as the editor,
transparent by default) and `renderFrameSequence` (PNG / SVG, the editor's plan and names; JPEG
needs the browser), MCP `render_apng`, `render_webp`, `render_frames`, CLI `savig apng|webp|frames`.
