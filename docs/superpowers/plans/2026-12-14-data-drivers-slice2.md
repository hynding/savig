# Data drivers, slice 2: editor

Spec: `specs/2026-12-14-data-drivers-design.md`.

- [ ] Store `driverSlice.ts`: `addDataTable`, `reimportDataTable`, `bindDriver`, `unbindDriver`
      (one undo step each); `deleteAsset` refuses a table that drives something.
- [ ] `autoBakeDrivers` in `commit`: re-bake an object whose driver or driven track changed;
      re-bake everything when a table or the fps changed.
- [ ] ui-core `drivers.ts`: `driversVM`, `drivableFor`, `dataDriverFromForm`, `shaping`,
      `dataTableVM`; the Library lists data tables.
- [ ] React: Library › Import Data, a table viewer with Re-import (`DataTableDialog`), and an
      Inspector Drivers section (data column or audio loudness via Web Audio decode).
- [ ] Unit tests (store, view-models); e2e `data-drivers.spec.ts`. typecheck, lint, unit, e2e.
