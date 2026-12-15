# Filter agents (roadmap 17, 11/17)

Specs: `specs/2026-12-15-bevel-gradient-filters-design.md`, `specs/2026-12-15-filter-presets-design.md`.

1. core `filters.ts`: `FilterSpec.shadowColor` / `ramp` (checked: bevel only / gradient kinds
   only, 2..32 stops in 0..1, sorted); `setFilter` patches them; presets `listFilterPresets`,
   `applyFilterPresetTo` (id, name or preset object; replace / append), `filterPresetOf`,
   `filterPresetPack`, `readFilterPresets`.
2. DSL `ShortFilter`: `distance`, `angle`, `type`, `knockout` params, `shadowColor`, `ramp`; decompile
   writes them back (round trip); `pnpm build:schema`.
3. validate: `filter-kind-unknown` (error), `filter-param-range` (warn, static and keyed values),
   `filter-ramp-invalid` (error).
4. MCP: `add_filter` / `set_filter` take every kind, `shadowColor` and `ramp`; new
   `list_filter_presets`, `apply_filter_preset` (built-in or from a pack), `export_filter_preset`.
5. README.
