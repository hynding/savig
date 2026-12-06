# Savig Desktop — Electron companion app (Roadmap 14)

Date: 2026-12-06 · Status: approved (core slices 1–7 + video slices 8–9)

## Goal

Ship the same editor as a desktop app for macOS and Windows that uses native system features:
real files with paths, a native menu bar, crash recovery on disk, direct export writes and a
native ffmpeg encoder. The web build keeps working exactly as it does today.

## Non-goals

- A separate desktop UI, or a desktop build of the Svelte proof of concept.
- Code signing, notarization and auto-update (on hold until signing accounts exist).
- Linux packages, Mac App Store / Microsoft Store listings.
- Cloud save in the desktop app (Supabase sign-in needs a `savig://` deep link; later slice).
- System fonts and a live MCP bridge (optional slices 10–12, not approved).

## Architecture

```
apps/desktop
  src/main.ts      Electron main: window, app:// protocol, IPC handlers (native dialogs, fs, ffmpeg)
  src/preload.ts   contextBridge -> window.savigDesktop (the ONLY page<->main channel)
  src/protocol.ts  pure helpers: app:// path resolution, CSP, MIME, navigation rules (unit-tested)
  dist/renderer    the React app built with `vite build --mode desktop`
```

- The renderer is the unmodified React app. It is served from `app://savig/` (a privileged,
  standard, secure custom scheme) so fetch, module workers and wasm behave as on the web.
- The page never gets Node: `contextIsolation`, `sandbox`, no `nodeIntegration`, a strict CSP on
  every response, navigation locked to the app origin, `window.open` routed to the system browser
  for http(s)/mailto only, every permission request refused.
- A `PlatformHost` interface (slice 2) is the seam between editor code and the platform. The web
  implementation wraps today's code (File System Access picker / download fallback, hidden file
  inputs, IndexedDB autosave, `window.confirm`); the desktop implementation calls
  `window.savigDesktop`. Editor code never checks "am I in Electron"; it asks the host.

## Slices

1. **Desktop shell** — `apps/desktop`, app:// protocol, security defaults, single-instance lock,
   `pnpm desktop`, Playwright Electron project (`desktop-build` setup + `desktop` specs).
2. **Platform adapter** — `PlatformHost` in a neutral package; web implementation; every caller
   (fileOps, ExportVideoDialog, MotionPresets, AssetPanel inputs, confirmReplace, autosave)
   routed through it. Web output unchanged.
3. **Document identity and unsaved changes** — store tracks the open document's name/handle and
   a saved-revision marker; title shows "edited"; web gets a leave-page warning.
4. **Native files** — Open / Save / Save As with paths, Recent Files, `.savig` file association,
   open-file / second-instance handoff, Save / Don't Save / Cancel on close and quit, drop a
   `.savig` on the window to open it.
5. **Native menu bar** — generated from the command registry (titles, categories, chords →
   accelerators, `when` / `visible` → enabled state); macOS app menu; window state remembered.
6. **Disk autosave and direct exports** — per-document recovery files under `userData`; exports
   write straight to disk with Show in Finder / Explorer; last export folder remembered.
7. **Unsigned release builds** — electron-builder: macOS universal dmg (ad-hoc signed, required
   for Apple Silicon) and Windows NSIS; a GitHub Actions workflow builds both on a `desktop-v*`
   tag and attaches them to a GitHub Release with first-open instructions.
8. **Native video encoder** — LGPL ffmpeg in the main process, fed the existing `videoArgs` argv;
   frames still rasterize in the page so output matches the editor.
9. **Video export upgrades** — WebM re-enabled on desktop, the 1,800-frame cap lifted, hardware
   H.264 (VideoToolbox / Media Foundation), progress and cancel over IPC.

## ffmpeg licensing (slices 8–9)

Bundle an LGPL ffmpeg build (no `--enable-gpl`): H.264 through the OS encoders
(`h264_videotoolbox`, `h264_mf`) and VP9 through libvpx (BSD). The GPL x264 encoder would put GPL
terms on the distributed app.

## Testing

- Pure main-process logic lives in modules without an Electron import and is unit-tested in Node.
- `e2e/desktop/*.spec.ts` drive the built app with Playwright's `_electron`. On Linux containers
  the launcher adds `--no-sandbox` (root) and `--ozone-platform=headless` (no display).
