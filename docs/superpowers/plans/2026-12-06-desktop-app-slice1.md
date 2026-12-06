# Desktop app — slice 1: desktop shell

Spec: `specs/2026-12-06-desktop-app-design.md`

- [ ] `apps/desktop/package.json` (`@savig/desktop`, Electron 45) with `build:renderer`,
      `build:main`, `build`, `start`, `dev` scripts; root `pnpm desktop`; allow Electron's
      postinstall in `pnpm-workspace.yaml`.
- [ ] `vite.config.ts`: `--mode desktop` builds with base `/` (Pages keeps `/savig/`).
- [ ] `src/protocol.ts`: `resolveAppPath` (no escape from the renderer folder), `mimeFor`, CSP,
      `isAllowedNavigation`, `isExternalLink`; unit tests.
- [ ] `src/main.ts`: privileged `app` scheme, `protocol.handle` serving `dist/renderer` with the
      CSP header, sandboxed window, navigation and window-open guards, permission handler refusing
      everything, single-instance lock.
- [ ] `src/preload.ts`: `window.savigDesktop` with platform and versions.
- [ ] `scripts/build-main.mjs`: esbuild main + preload to CJS.
- [ ] `apps/desktop/tsconfig.json`; root tsconfig excludes it (Electron globals); `pnpm typecheck`
      runs both.
- [ ] Playwright `desktop-build` + `desktop` projects; `e2e/desktop/desktop-shell.spec.ts`.
