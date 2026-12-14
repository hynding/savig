# Data drivers, slice 1: model, baking, tables, file format

Spec: `specs/2026-12-14-data-drivers-design.md`.

- [ ] `types.ts`: `PropertyDriver`, `DataDriverSource`, `AudioDriverSource`, `DataAsset` in the
      `Asset` union, `SceneObject.drivers`.
- [ ] `engine/src/drivers.ts`: `DRIVABLE_PROPERTIES`, `cellNumber`, `dataSourcePoints`,
      `bakeDriverKeys`, `bakeObjectDrivers`, `bakeDriversIn`, `bakeProjectDrivers`, `bindDriver`,
      `unbindDriver`, `driverDataAssetIds`.
- [ ] `services/src/import/dataTable.ts`: `parseDataTable`, `importDataTable`.
- [ ] Format 13.1.0: migration step, `sanitizeDrivers`; version expectations in tests.
- [ ] Store `addObject` ignores data assets; the Library doesn't list them yet.
- [ ] Tests for each; `pnpm build:schema`, `pnpm build:runtime`; typecheck, lint, unit, e2e.
