# Brush library (roadmap 18, item 2a)

## Goal
Animate-style brush presets: pick a named brush for the Brush tool, save the current options as
your own brush, and share brushes as a file.

## Design
- A brush is parameters only: size, smoothing, taper in/out, pressure on/off and a new pressure
  sensitivity (0..1, absent = 1 = today's ×0.1..×2 range). Strokes still bake to the same path or
  filled outline, so **nothing is stored in the document** and there is no format change.
- Six built-ins (`BUILTIN_BRUSHES` in `engine/brushPresets.ts`): Pen, Fineliner, Marker, Inker,
  Soft brush, Ribbon. Built-ins can't be deleted.
- "My brushes" are personal, kept in `localStorage['savig-brushes']` (services
  `brushLibrary.ts`) like filter presets, outside undo, synced across tabs via `storage` events.
- Packs: `{ format: 'savig-brushes', version: 1, brushes }`. Import skips names already present
  (built-in or yours) and renames clashing ids.
- Sensitivity `s`: scale = `1 + s·(2p − 1)` clamped to 0.1..2 (s = 1 keeps the exact old formula
  `2p`, so existing strokes and tests are unchanged).

## UI
Brush options bar: "Brush preset" select (Custom / Built-in / My brushes; shows the brush whose
settings match the current options), "Save brush…" (name field; same name replaces), "Delete
brush" for your own, "Export brushes" / "Import brushes", and a "Sensitivity" slider while
pressure is on.

## Agents
Covered in the painting agents slice (item 2d): MCP brush strokes take a brush name.
