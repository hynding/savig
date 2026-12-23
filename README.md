# Savig

Savig is a browser-based vector animation studio in the spirit of Adobe Flash / Animate. You draw
with vector tools, animate on a timeline with keyframes, tweens, symbols and bones, and export
standalone animated SVG, HTML, Lottie, GIF, APNG, WebP, video or sprite sheets. Everything it can do in the
editor, an AI agent can also do headlessly through a TypeScript API and an MCP server.

**Live editor:** https://hynding.github.io/savig/ (deployed from `main` by GitHub Actions).

Savig is local-first. Projects autosave to the browser (IndexedDB) and save to `.savig` files; no
account or server is needed. Cloud save is optional (see [Cloud projects](#cloud-projects-optional)).

## Features

**Drawing**
- Select, Lasso (freehand / polygon, select or cut), Pen, Node editing, Scissors, Rectangle,
  Ellipse, Polygon, Star, Line, Pencil (Straighten with shape recognition / Smooth / Ink),
  Brush (pressure taper; Symmetry mirror / rotate / kaleidoscope copies), Spray Brush, Text, Eyedropper,
  Paint Bucket, Eraser and Width (variable-width strokes) tools, and Deco fills (grid, brick
  or vine of a symbol through the artboard or a shape).
- Art and pattern brushes: a stroke draws a library symbol stretched or repeated along its path.
- Fills and strokes with solid colors or linear / radial gradients, dashes, trim paths,
  repeaters, outline stroke, boolean operations (union / subtract / intersect / exclude).
- Break Apart (Ctrl/Cmd+B: groups ungroup, symbol instances become editable copies, text splits
  into letters and letters into outlines) and Distribute to Layers (Ctrl/Cmd+Shift+D).
- Color swatches, including global swatches that recolor everything painted from them.
- Skew, Free Transform distort and envelope, 3D rotation (with bake-to-perspective), 9-slice
  scaling for symbols and buttons.
- Import SVG, bitmaps (PNG / JPEG / GIF / WebP), image sequences, and Trace Bitmap to turn a
  picture into vector shapes.
- Import Video: footage becomes a frame layer of pictures to trace or rotoscope over, a reference
  layer by default (never exported), with its sound.
- Open Adobe Animate documents (`.fla` from CS5 on): layers and folders, keyframes, shapes,
  symbols with their timing, classic tweens with their eases and motion guides, masks, bitmaps,
  text, scenes and colour effects come across editable; anything else is listed when it opens.
- Open Photoshop documents (`.psd` / `.psb`): each layer becomes a bitmap where it sat, groups
  stay groups, and visibility, opacity, blend modes and masks carry over. Open one as a document,
  or add it as a symbol (Library › Import PSD, File › Import Photoshop…, or drop it on the Stage).
- Import Lottie animations (bodymovin `.json` or `.lottie`) as editable layers, shapes and keys:
  open one as a document, or add it to the open document as a symbol (Library › Import Lottie,
  or drop it on the Stage).
- Data and audio drivers: import a CSV / TSV / JSON table and drive any numeric property from a
  column (bar charts, explainers), or from an audio clip's loudness. The values bake into keys, so
  every export plays them, and re-importing the table updates them.
- Rulers, draggable guides, snapping, align and distribute, guide (editor-only) objects.
- Notes and tags on objects, scenes and the document, and named timeline markers (never exported).

**Animation**
- Timeline with keyframes on every property, multi-keyframe selection (move, stretch, reverse,
  copy / paste), zoomable frames, onion skinning.
- Custom Bézier easing and a motion editor (value-over-time graph with draggable handles).
- Motion paths, path morphing, shape tweens between frame-by-frame keys with shape hints.
- Layer parenting: an object follows another's move, turn and scale without being grouped
  (Inspector › Parent), so a hand can ride a forearm that rides an upper arm.
- Frame-by-frame layers (F5 / F6 / F7) with whole-drawing onion skin, and Edit Multiple Frames
  (show, select and move or scale the drawings of a range of frames together).
- Nested symbols with independent timelines, time remapping, loop / play-once, swap symbol,
  a library with folders, search, sort, use counts, a preview pane, Delete Unused, Duplicate and
  New Symbol, bitmap Replace / Swap Bitmap and smoothing, Open Library (copy items from another
  .savig), a personal My Library shared by every document, and button symbols (Up / Over / Down / Hit).
- Bones with inverse kinematics, bone skinning (bend one drawing smoothly) and springs.
- Masks (alpha, inverted and luminance), filters (blur, drop shadow, glow, adjust color, bevel,
  gradient glow, gradient bevel) with saved filter presets, blend modes.
- Procedural modifiers (wiggle, loop, ping-pong) on almost every channel.
- Motion presets (20 built-ins plus your own, shareable as preset packs).
- Per-character text animation and text on a path.
- A camera (pan, zoom, rotate, shake) with its own tool and timeline row, layer depth for
  parallax, and layers attached to the camera (HUDs and captions that stay put).
- Multiple scenes with transitions.
- Multitrack audio with waveforms, fades, pan and filters; audio lip sync from loudness or
  from vowel shapes.
- Interactivity: per-object behaviors, global key / scene / tick / timer handlers, variables and
  SavigScript expressions, played in the preview and in exported HTML. Scripts play, stop and
  jump movie clips on their own timelines, drag and drop objects with hit tests, open links, and
  turn, scale and recolour objects; the Code Snippets dialog adds common behaviors in one step.
- Undo history with a History panel, a command palette (Ctrl/⌘+K) and a keyboard shortcut
  sheet (Shift+?).
- Document tabs: open several documents at once (New tab / Open in new tab), each with its own
  undo history and unsaved-changes state.

**Export**
- Export bundle (`.zip`: `index.html` + `savig-runtime.js` player, interactive), with publish
  settings saved in the document: scale mode, page background, autoplay or click-to-play with a
  poster frame, loop, preloader, page title and separate data files.
- Static SVG snapshot, SMIL-animated SVG, CSS-animated SVG.
- Lottie JSON (for lottie-web, iOS and Android players).
- MP4 video (ffmpeg.wasm, in the browser), animated GIF, lossless animated PNG (APNG) and WebP,
  PNG / JPEG / SVG frame sequences (a zip, or a folder on the desktop),
  sprite sheets. On the desktop app, WebM (VP9) and QuickTime ProRes too, with a transparent
  (alpha) option for both.
- Texture atlases for game engines: the frames of chosen library symbols, trimmed, with identical
  frames stored once, packed into one PNG plus a TexturePacker JSON with one animation per symbol.

**Workspace**
- Show, hide and move panels between the left and right columns (Window › Workspace…), and drag
  the Stage's edges to resize the columns and the Timeline. The layout is kept per browser.
- Preset layouts (Essentials, Animator, Designer, Minimal) and your own named layouts, saved and
  applied from the Workspace dialog or the Window menu.

## Getting started

Requires Node 20+ and pnpm (CI uses pnpm 9; pnpm 10 also works).

```sh
pnpm install
pnpm dev          # editor at http://localhost:5173
```

### Scripts

| Command | What it does |
| --- | --- |
| `pnpm dev` | Start the React editor (Vite) on port 5173 |
| `pnpm test` | Run all unit tests (Vitest) |
| `pnpm test:watch` | Vitest in watch mode |
| `pnpm e2e` | Run Playwright end-to-end tests (starts both dev servers itself) |
| `pnpm typecheck` | `tsc --noEmit` over the whole workspace |
| `pnpm lint` | ESLint |
| `pnpm build:runtime` | Rebuild the standalone player that exports embed |
| `pnpm version:set 1.2.0` | Set the app version (`SAVIG_VERSION` and both `package.json` files) |
| `pnpm mcp` | Start the Savig MCP server on stdio |
| `pnpm desktop` | Build and launch the Electron desktop app (`apps/desktop`) |
| `pnpm --filter @savig/desktop dist` | Package desktop installers for this OS into `apps/desktop/release` (unsigned) |
| `pnpm --filter @savig/app-react build` | Production build of the editor (`apps/react/dist`) |

## Desktop releases

Set the version with `pnpm version:set 1.2.0`, merge it, then push the matching tag
`desktop-v1.2.0`. That runs `.github/workflows/desktop-release.yml`, which builds an unsigned
macOS universal `.dmg` and a Windows `.exe` installer and attaches them to a GitHub Release. A tag
that doesn't match the app version fails the build. When `docs/releases/<version>.md` exists, it
opens the release notes. The builds are not code signed yet, so macOS
asks once (System Settings > Privacy & Security > Open Anyway) and Windows SmartScreen asks once
(More info > Run anyway).

## Driving Savig from an AI agent

`@savig/core` is a headless, store-free API over the same project model the editor uses:
builders for every feature, a compact JSON DSL (`compileShort` / `decompileProject`), `describe`
and `validate`, templates and macros. `@savig/core/node` adds rendering to PNG (resvg), GIF,
APNG, animated WebP, frame sequences, sprite sheets and animated SVG in Node.

`@savig/mcp` wraps it as a stdio [Model Context Protocol](https://modelcontextprotocol.io) server
with over 100 tools (shapes, keyframes, frame-by-frame, bones, masks, filters, scenes, audio,
behaviors, lip sync, `render_frame`, `render_gif`, `render_apng`, `render_webp`, `render_frames`,
`render_contact_sheet`, `export_svg`, `export_lottie`, `export_html` with `set_publish_settings`, library tools (`list_library`, `delete_unused_items`,
`duplicate_symbol`, `new_symbol`, `set_bitmap`, `swap_bitmap`, `import_library_items`), `convert_to_frames`, saved eases (`save_ease`, `list_eases`,
`delete_ease`; any `easing` also takes a preset name like `backOut`), painting (`brush_path` with the built-in brushes and symmetry, `set_bitmap_fill`, `magic_wand`), Asset Warp pins (`add_warp_pin`, `move_warp_pin`, `remove_warp_pin`), painted bone weights (`paint_weights`, `get_skin_weights`, `set_skin_weights`), video reference import (`import_video`, needs ffmpeg), sound sync and repeats on clips (`add_audio_clip` / `set_audio_clip` `sync`, `repeat`, `loop`), sounds inside symbols (`add_symbol_sound`), button sounds (`set_button_sound`) and `playSound` behaviors, stroke scale modes (`set_style` `strokeScale`), Modify › Shape (`smooth_shape`, `optimize_shape`, `expand_fill`, `soften_edges`) and the Ink Bottle (`apply_stroke`), Copy / Paste Motion (`paste_motion`), accessibility for published HTML (`set_accessibility`), captions (`add_captions`, `remove_captions`), Photoshop import (`import_psd`), interactive movie clips (`add_behavior` with clip control, drag and drop, timers, links and looks; `list_code_snippets` / `add_code_snippet`), layer parenting (`set_parent_layer`), Deco fills (`deco_fill`), art and pattern brushes (`set_stroke_brush`), video files with optional alpha (`render_video`, needs ffmpeg), texture atlases of library symbols (`render_texture_atlas`), and more). The render tools can show one scene or zoom in on a region. Most
tools return a text description and a thumbnail so the agent can see its work. It opens and saves
`.savig` files (`open_file`, `save_file`, `migrate_file`), imports Lottie animations (`import_lottie`) and Adobe Animate documents (`import_animate`), drives properties from data tables and audio (`add_data_table`, `bind_driver`), edits what is already there (`find_objects`,
`update_object`, `set_style`, `duplicate_objects`, `delete_objects`, `arrange`), finds and replaces
text, fonts, colors and names (`find`, `find_replace`), lists the whole document tree (`outline`),
styles paragraph text and makes input fields (`set_text_style`, `set_text_field`), applies and
shares filter presets (`list_filter_presets`, `apply_filter_preset`, `export_filter_preset`), builds groups and
reusable symbols (`group`, `create_symbol`, `place_instance`, `edit_symbol`; also in the DSL),
keeps a named undo history (`undo`, `redo`, `history`), and adds DSL snippets to an open
document (`add_objects`). `add_character` builds a rigged character (parts on joints with pivots,
plus swap slots for mouths and eyes) and performs it with keys or canned walk, blink, bounce-in
and say-this-line performances; `two_link_ik` poses a limb at a point. The same library is
`buildCharacter` in `@savig/core`. Notes and tags on objects, scenes and the document, and named
timeline markers, let people and agents leave each other context (`set_notes`, `add_marker`;
`find_objects` searches them). They show in the editor's Inspector and Timeline and are left out
of exports.

JSON Schemas for the DSL and the project file live in `packages/core/src/schema/`
(`shortdoc.schema.json`, `project.schema.json`). `checkShortDoc` / `checkProjectJson` (`@savig/core/schema`) turn a
failed check into short, pointed messages such as
`objects[1]: unknown field "fill"; it goes inside "style" (style.fill)`, and `load_dsl` refuses a
doc that fails it.

The repo's `.mcp.json` registers it for Claude Code automatically. For other clients, point
them at:

```sh
node_modules/.bin/tsx packages/mcp/src/main.ts    # or: pnpm mcp
```

File tools (`open_file`, `save_file`, `migrate_file`, and imports that take a `path`) only read
inside the server's read folders and only write inside its write folders, checked after following
symlinks. Both default to the folder the server starts in. Add folders with `--read-root <dir>`
(read only) or `--write-root <dir>` (read and write), each repeatable; giving either replaces the
default. The server prints what it may touch to stderr when it starts.

### Live editing in the desktop app

By default the MCP server works on its own copy of a document. To let an agent edit the document
open in the desktop app, turn on **Help > Allow AI Agent Connections** in the app, then have the
agent call `connect_editor`. Each agent edit then shows up in the app's History panel as one step
named "Agent: …", which you can undo like any other. The app listens only on 127.0.0.1, with a
random port and a token kept in `~/.savig/agent-bridge.json` (readable only by you), and stops
listening when you turn the option off or quit.

With several documents open as tabs, the agent keeps editing the tab it connected to. If you bring
another tab to the front, its next call stops with a note instead of editing the wrong document;
`list_editor_documents` shows the open tabs and `switch_editor_document` picks one.

### Command line

`pnpm savig <command> <file>` works on a `.savig`, a ShortDoc `.json`, a project `.json` or a Lottie
(`.json` / `.lottie`, read as a converted project):

```sh
pnpm savig validate hero.json            # schema + model checks; exit 1 on errors (--json for tools)
pnpm savig describe hero.savig
pnpm savig sheet hero.savig -o sheet.png --count 12 --scene 2
pnpm savig atlas hero.savig -o hero-atlas.zip --symbols Walk,Jump --scale 2   # texture atlas
pnpm savig render hero.savig -o frame.png --time 1.5 --region 100,50,200,200
pnpm savig gif hero.savig -o hero.gif --fps 12
pnpm savig apng hero.savig -o hero.png --fps 24   # also webp; transparent, --once plays once
pnpm savig frames hero.savig -o frames/ --from 1 --to 48   # hero_0001.png …; -o x.zip, --format svg
pnpm savig export hero.json --format savig -o hero.savig   # also html, svg, css-svg, static-svg, lottie, sprite-sheet
pnpm savig migrate old.savig --check     # file format and whether it needs upgrading (exit 1 if so)
pnpm savig migrate old.savig             # upgrade in place, keeping old.v12.savig; -o to write elsewhere
pnpm savig import intro.lottie          # Lottie -> intro.savig (what can't carry over goes to stderr)
pnpm savig import walk.fla              # Adobe Animate .fla (CS5+) or XFL folder -> walk.savig
pnpm savig import poster.psd            # Photoshop .psd / .psb -> poster.savig
pnpm savig import clip.mp4 --every 2   # video (needs ffmpeg) -> clip.savig, a reference layer + its sound
pnpm savig video doc.savig -o out.mov --transparent   # ProRes 4444 with alpha (needs ffmpeg; .webm, .mp4 too)
pnpm savig --version
```

## Versions and file formats

The app has a semver version (`SAVIG_VERSION`, now 1.1.0, shown in Help > About Savig) and so
does the `.savig` file format (`FORMAT_VERSION`, now 13.0.0). Every save records both in the file
(`meta.format`, `meta.savedWith`). Opening an older file upgrades it through ordered migrations
and says so; on desktop the first save over it keeps the old file as `name.v12.savig`. A file from
a newer minor format opens with a warning that saving may drop what this version doesn't know; one
from a newer major format is refused with the Savig version that saved it. The editor, desktop
app, CLI (`savig migrate`) and MCP server (`open_file`, `migrate_file`) all share this path. See
`docs/superpowers/specs/2026-12-12-semver-versioning-design.md`.

## Repository layout

A pnpm workspace. Packages are consumed as TypeScript source (no build step); path aliases live in
`tsconfig.json`, `vitest.config.ts` and `apps/react/vite.config.ts`.

| Path | Role |
| --- | --- |
| `packages/engine` | The document model (`types.ts`), sampling / interpolation, geometry, morphing, bones, masks, symbols, SavigScript. No React and no store. |
| `packages/interaction` | Pure geometry for editing: hit testing, handles, snapping, guides. |
| `packages/editor-state` | The editor's Zustand store (vanilla), split into slices; undo history and auto re-bake. |
| `packages/ui-core` | Framework-neutral commands (registry, shortcuts), controllers (drag / tool logic) and view-models. |
| `packages/services` | File format (`.savig`, migrations, sanitizers), autosave, import, every exporter, audio, cloud client. |
| `packages/runtime` | The standalone player embedded in exports; `runtimeSource.generated.ts` is its bundled source. |
| `packages/core` | Headless authoring API for agents, plus `core/node` rendering. |
| `packages/mcp` | The MCP server. |
| `packages/cli` | The `savig` command line. |
| `packages/theme` | Shared CSS tokens. |
| `apps/react` | The editor UI. |
| `apps/desktop` | The Electron desktop app: the React editor served from `app://`, with native features behind a preload bridge. |
| `apps/svelte` | A small Svelte proof of concept that renders and plays a project through the same neutral packages. |
| `e2e` | Playwright specs (React suite; `portable-*.spec.ts` also runs against Svelte). |
| `docs/superpowers` | Design specs and implementation plans for every feature; start at `INDEX.md`. |
| `supabase` | The optional cloud schema (migration only). |

## Cloud projects (optional)

Save to Cloud / Open from Cloud are backed by Supabase and appear only when
`VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY` are set. Setup is in
[docs/CLOUD-SETUP.md](docs/CLOUD-SETUP.md).

## Contributing

Each feature has a design spec and plan under `docs/superpowers/` and ships in small PRs with unit
and Playwright coverage. Before opening a PR, run `pnpm typecheck`, `pnpm lint`, `pnpm test` and
`pnpm e2e`. Agent-facing conventions are in [CLAUDE.md](CLAUDE.md).
