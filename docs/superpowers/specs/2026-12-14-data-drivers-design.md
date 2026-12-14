# Data and audio drivers (roadmap 16, item 2)

Drive any numeric property from a data table (CSV, TSV or JSON in the Library) or from an audio
clip's loudness. Charts and explainers animate from a spreadsheet; a beat can pulse a logo. It
generalizes loudness lip sync (which picks symbol frames) to any property.

## Decision: drivers bake to keys

Steve approved "bake drivers to keys" (2026-12-14). A driver is a recipe on the object; its result
is written into the property's own keyframe track (`obj.tracks[prop]`). So:

- `sampleObject`, the runtime, and every exporter (SMIL, CSS, Lottie, HTML, PNG, GIF, video) need
  no change: they already play keys.
- Older builds of format 13 draw the file correctly (they see keys and ignore `drivers`), which
  is why this is a format **minor** bump (13.0.0 → 13.1.0).
- The driven track is owned by the driver: the store re-bakes when the driver, its data table or
  the fps changes, or when an edit touches the driven track (so a hand edit snaps back). Unbind to
  hand-key again.

## Model (`engine/src/types.ts`)

```ts
SceneObject.drivers?: Partial<Record<AnimatableProperty, PropertyDriver>>;

interface PropertyDriver {
  source: DataDriverSource | AudioDriverSource;
  scale?: number;      // value = offset + scale × source (defaults 1, 0)
  offset?: number;
  smoothing?: number;  // moving-average window, seconds
  mode?: 'replace' | 'add';  // 'add' adds to the property's own animation
  under?: Keyframe[];  // the property's own keys from before the first binding
}
interface DataDriverSource { kind: 'data'; assetId; column; timeColumn?; every?; start?; easing? }
interface AudioDriverSource { kind: 'audio'; assetId?; start; fps; levels: number[] }  // 0..1
interface DataAsset { id; kind: 'data'; name; folderId?; columns: string[]; rows: (number|string|null)[][]; fileName? }
```

Drivable properties: every numeric `tracks` property (`DRIVABLE_PROPERTIES` = the transform,
geometry and primitive params that take modifiers). Colors, gradients, trims and filter params are
not drivable in v1.

Audio levels are measured once at binding (editor: Web Audio decode; agents: WAV parse, as lip
sync does) and stored on the driver at a fixed rate, so a re-bake never decodes audio. Moving the
clip later does not move the driven keys; re-bind to follow it.

## Baking (`engine/src/drivers.ts`)

- Data, no smoothing, `replace`: one key per numeric row, at `start + i × every` (default one row
  per frame) or at the time column's value; the row easing between keys. Non-numeric cells skip.
- Otherwise (audio, smoothing or `add`): sampled once per frame over the source's span (and the
  own keys' span for `add`), smoothed, then straight runs simplified away. At most 20,000 keys.
- Rotation keys are baked with `rotationMode: 'raw'` (data values are absolute angles).
- A missing table or column leaves the track as it is (no silent wipe).
- `bindDriver` remembers `under`; `unbindDriver` keeps the baked keys, or with `restore` puts the
  own keys back. `bakeProjectDrivers` re-bakes every list (root, scenes, symbols).

## Data tables (`services/src/import/dataTable.ts`)

CSV (RFC 4180 quotes), TSV (by name or tabs), semicolons; JSON as records, rows with a header row,
or an object of columns. Numbers become numbers, blanks null; blank or repeated column names are
fixed up. Limits: 10,000 rows, 256 columns, 1,000 characters a cell, 8 MB of text.

## File format

13.1.0, migration step `stampOnly`. `sanitizeDrivers` keeps only well-formed tables (dropping
malformed ones) and well-formed drivers on drivable properties; audio levels clamp to 0..1.

## Slices

1. Engine model and baking, data-table parser, format 13.1.0 with sanitizer.
2. Editor: Library › Import Data (tables listed in the Library, a table viewer, Re-import), an
   Inspector Driver section to bind a property to a column or an audio clip's loudness, and the
   store re-bake in `commit`.
3. Agents: core `addDataTable`, `setDataTable`, `bindDataDriver`, `bindAudioDriver`, `setDriver`,
   `unbindDriver`; DSL top-level `data` and per-object `drivers` (decompile writes the own keys as
   `animate`, so a round trip re-bakes identically); describe `y<=Sales:units(x2)` and a "Data
   tables" line; validate `driver-missing-source`; MCP `add_data_table`, `set_data_table`,
   `bind_driver`, `unbind_driver`; the `data-bar-chart` template.
