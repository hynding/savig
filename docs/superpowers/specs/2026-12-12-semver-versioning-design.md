# Semver for the Savig app and `.savig` files

Steve, 2026-12-12: "Savig and savig files need a semver system to update files when necessary."
Approved plan: app starts at **1.0.0**, file format at **13.0.0**; a file from a newer minor opens
with a warning (not read-only).

## Before

- Files carried a whole-number format, `meta.version` (12), and `migrateProject` ran an integer
  map of steps. A newer number was refused with `UnsupportedVersionError`.
- The app had no version: every package was 0.0.0, the desktop app 0.1.0.
- Features added after format 12 (bones, swatches, notes, 9-slice and more) added optional fields
  without a bump, so an older build opened those files and dropped the new data on save.

## Versions

- `SAVIG_VERSION` (`engine/src/version.ts`): the app release, kept equal to the root and desktop
  `package.json` by a unit test. `pnpm version:set x.y.z` updates all three.
- `FORMAT_VERSION`: the file format, semver. Its major continues the integer line, so semver
  starts at `13.0.0`, and `FORMAT_MAJOR` (13) is what `meta.version` holds. Builds from before
  semver gate on `meta.version`, so they refuse format 13 files.
- Rules: **major** = older builds must refuse (reshaped data, or ignoring new fields would misdraw);
  **minor** = new optional fields, older builds of the same major open with a warning that saving
  may drop them; **patch** = no model change.

## File stamps

`meta.format` and `meta.savedWith` (both optional in `ProjectMeta`, so the schema accepts them).
`stampFormat()` writes them, plus the mirrored `meta.version`, at every file write: `saveSavig`
(editor save, autosave, CLI, MCP), the SVG round-trip embed, and cloud saves. In-memory projects
never carry them: `createProject` sets only `version`, and loads strip both after reading them.
HTML bundles, CSS/SMIL SVG bodies, Lottie and raster renders are unchanged (parity); only the
round-trip `<metadata>` embed, which is a save format, gains the stamps.

## Migrations

`formatMigrations` is an ordered list of `{ to, note, up }`. A file runs every step whose `to` is
newer than its format, then `meta.version` becomes that step's major. Pre-semver files read as
`N.0.0`. A minor step (say `13.1.0`) runs for files from older minors of the same major.
`meta.version` is authoritative; `meta.format` refines it only when the majors agree, and anything
that isn't strict `MAJOR.MINOR.PATCH` is ignored.

`migrateProjectWithReport(doc)` returns `{ project, report }`; `report` is
`{ fileFormat, savedWith?, format, status: 'current' | 'upgraded' | 'newer-minor', steps }`.
`migrateProject` keeps its old signature. A newer major throws `UnsupportedVersionError` whose
message names the saving app version and this one, with `fileFormat` / `savedWith` fields.
`loadSavig` and `loadProjectOrSvg` put the report on `SavigFile.versionReport`.
`describeVersionReport` gives the one line every surface shows.

## Surfaces (slices)

1. Core (this file's model): versions, stamps, registry, report, format 13, schema regen.
2. Editor and desktop: notice on an upgraded or newer-minor open, refusal dialog for a newer major,
   Help > About shows the app and format versions, and on desktop the first save over a file that
   was upgraded across a major keeps a one-time backup `name.v<old major>.savig`.
3. Agents: `savig --version`, `savig migrate <file> [-o out] [--check]`, `describe` shows the
   versions; MCP `open_file` reports upgrades, a `migrate_file` tool, server version from
   `SAVIG_VERSION`; README, CLAUDE.md, INDEX.

## Releasing

Bump `SAVIG_VERSION` with `pnpm version:set`. A model change that older builds of the same major
can safely ignore bumps the format minor and adds a `formatMigrations` entry (often `stampOnly`);
one they would misread bumps the major. Every format bump adds a step, so the last `to` always
equals `FORMAT_VERSION` (a unit test checks).
