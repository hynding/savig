# Semver — slice 3: CLI, MCP, docs

Spec: `specs/2026-12-12-semver-versioning-design.md`

- [x] `core/node/migrateFile.ts` (`@savig/core/node` `migrateFile`): read a .savig or project .json, report its format, and upgrade it in place (one-time `name.vNN.<ext>` backup across a major) or to `output`; `check` writes nothing; a newer minor is left alone in place; a ShortDoc is refused.
- [x] CLI: `savig migrate <file> [-o out] [--check] [--json]` (`--check` exits 1 when an upgrade is needed), `savig version` / `--version`, and `describe` leads with the upgrade or newer-minor notice.
- [x] MCP: `migrate_file` tool, `open_file` reports the upgrade, server version is `SAVIG_VERSION`.
- [x] Desktop release workflow: the `desktop-v*` tag must match the app version instead of overwriting it.
- [x] README (versions section, `version:set`, `savig migrate`, `migrate_file`), CLAUDE.md, INDEX.
