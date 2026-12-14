# Data drivers, slice 3: agents

Spec: `specs/2026-12-14-data-drivers-design.md`.

- [ ] `core/src/drivers.ts`: `addDataTable`, `setDataTable` (re-bakes everything it drives),
      `setDriver`, `bindDataDriver`, `bindAudioDriver` (WAV or levels), `unbindDriver`.
- [ ] DSL: top-level `data` tables and per-object `drivers`; decompile writes the property's own
      keys (`under`) as `animate` so a round trip re-bakes the same keys.
- [ ] describe: `y<=Sales:units(x2)` per driven property and a "Data tables" line; validate:
      `driver-missing-source`.
- [ ] MCP `add_data_table`, `set_data_table`, `bind_driver`, `unbind_driver`.
- [ ] Template `data-bar-chart`.
- [ ] `pnpm build:schema`; tests; README; INDEX row complete. typecheck, lint, unit, e2e.
