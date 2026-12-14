# Lottie import, slice 3: editor and agents

Spec: `specs/2026-12-14-lottie-import-design.md`.

- [ ] `@savig/services` `lottieSymbol.ts`: `importLottieBytes` (JSON or dotLottie by content),
      `importLottieAsSymbol` (a free `lottie-` / `lottie2-`… id prefix, symbol sized and timed like
      the Lottie stage); `isDotLottieArchive`; `loadProjectOrSvg` returns `kind: 'lottie'`.
- [ ] Store `importSymbol(symbol, assets, {x, y})`: one undo step labelled "Import Lottie".
- [ ] Editor: File › Open accepts `.json` / `.lottie` (new document); Library "Import Lottie";
      a Lottie dropped on the Stage lands at the drop point; palette / menu `file.importLottie`;
      warnings toast once each. Desktop open filter for `.lottie`.
- [ ] `@savig/core` `openLottie`, `importLottieInto`; MCP `import_lottie` (`as: symbol | document`);
      CLI `savig import` and every CLI command reading a Lottie.
- [ ] Unit tests for each; e2e `lottie-import.spec.ts`.
- [ ] README, CLAUDE.md, INDEX row complete. typecheck, lint, unit, e2e.
