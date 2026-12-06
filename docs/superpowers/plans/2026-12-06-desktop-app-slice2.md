# Desktop app — slice 2: platform adapter

Spec: `specs/2026-12-06-desktop-app-design.md`

- [ ] `services/src/platform/host.ts`: `PlatformHost` (`saveFile`, `openFile`, `confirm`,
      `createAutosaveStore`), `webPlatformHost` wrapping `saveBytesToDisk` / `openBytesFromDisk` /
      `window.confirm` / IndexedDB, and `platformHost()` / `setPlatformHost()`.
      `saveBytesToDisk` now resolves false on a cancelled picker so the host can report null.
- [ ] `services/src/platform/desktopBridge.ts`: the `window.savigDesktop` contract (types only).
- [ ] Route every caller through the host: `fileOps.ts` (project save/open + one `saveExport` for
      every export), `ExportVideoDialog`, `MotionPresets` pack export, `confirmReplace` (now async:
      New, template load, cloud open), `useAutosave`.
- [ ] `apps/react/src/ui/desktopHost.ts`: desktop host over the bridge, dialog filters from the file
      name or accept list; `installDesktopHost()` in `main.tsx` before the first render.
- [ ] `apps/desktop`: `ipc.ts` handlers (native save / open / confirm; only our own frame may call;
      size cap), `validate.ts` input checks, `ipcChannels.ts`, preload exposes the three calls.
      `SAVIG_USER_DATA_DIR` gives tests a fresh profile.
- [ ] Imports need no adapter: an `<input type=file>` already opens the native dialog in Electron.
- [ ] Unit tests (host registry, web host cancel, desktop host routing + filters, IPC validation);
      `e2e/desktop/desktop-files.spec.ts` (save/open real files, native confirm both ways).
