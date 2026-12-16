# Plan: Copy Motion / Paste Motion / Paste Properties (roadmap 19, 10/17)

1. engine `motionClip.ts`: `MotionClip`, `MotionPart`, `copyMotionClip`, `pasteMotionClip`,
   `clipHasPart`; tests `motionClip.test.ts`.
2. store `slices/motionClipSlice.ts`: transient `motionClipboard`, `copyMotion()`,
   `pasteMotion({ parts, staticValues })` (one commit, toasts); history label "Paste motion".
3. ui-core: commands `edit.copyMotion`, `edit.pasteMotion`, `edit.pasteProperties`; optional host
   `openPasteProperties`; view-model `pasteProperties.ts` (`pastePropertiesOptions`,
   `applyPasteProperties`).
4. React `PastePropertiesDialog` (overlay `pasteProperties`).
5. Tests: store `store.motionClip.test.ts`, ui-core `pasteProperties.test.ts`, e2e
   `paste-motion.spec.ts`.
