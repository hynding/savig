# Semver — slice 1: version core, stamping, migrations

Spec: `specs/2026-12-12-semver-versioning-design.md`

- [x] `engine/src/version.ts`: `SAVIG_VERSION` 1.0.0, `FORMAT_VERSION` 13.0.0, `FORMAT_MAJOR`, `parseSemver` / `compareSemver` / `formatSemver`; `createProject` uses `FORMAT_MAJOR`.
- [x] `ProjectMeta.format?` / `savedWith?`; `pnpm build:schema`. Runtime bundle unchanged (`FORMAT_MAJOR` is a literal so it tree-shakes).
- [x] `services/persistence/migrate.ts`: `formatMigrations`, `readFileFormat`, `migrateProjectWithReport`, `stampFormat`, `describeVersionReport`; `UnsupportedVersionError` carries `fileFormat` / `savedWith`.
- [x] Stamps in `saveSavig`, the SVG round-trip embed and cloud save; `SavigFile.versionReport` from `loadSavig` / `loadProjectOrSvg`.
- [x] Root and desktop `package.json` at 1.0.0; `pnpm version:set` (`scripts/set-version.mjs`); unit test keeps them equal.
- [x] Tests: semver helpers, version sync, registry order, upgrade/current/newer-minor/newer-major reports, hostile stamps, save/load round trip.
