# Plan: last session's tabs and CLI video import (roadmap 19, 17/17)

1. services: `DesktopRecoveryDraft.docs`, `AutosaveStore.recoveredDocument`, `loadSavigSession` `order`.
2. ui-core autosave: `recoveredDocument(index)` per recovered tab; watch saves, file links and the
   active tab.
3. React `createDiskAutosave`: write each tab's file / dirty; re-attach per document on recovery.
4. desktop: `ipc.ts` validates and grants `docs`; `recovery.ts` parses them.
5. CLI: `savig import <video>` via `decodeVideo` + `addVideoReference`; `--every`, `--length`,
   `--mute`, `--visible`.
6. Tests: autosave controller, desktop recovery meta, desktop integration round trip, CLI (skipped
   without ffmpeg); desktop e2e reopening two tabs.
