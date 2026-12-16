# Plan: Modify › Shape commands (roadmap 19, 5/17)

1. engine `pencil.ts`: `refitPolyline` (curve fit with a corner threshold and relax passes, or
   straighten with shape recognition) for existing paths.
2. engine `shapeModify.ts`: `smoothPathData`, `straightenPathData`, `optimizePathData`,
   `expandFillRings`, `shapeModifyBlocker`, `computeShapeModifyEffect` (anchor pinning, drops
   primitive + primitive tracks, Stage-pixel distances).
3. store `shapeModifySlice.ts`: `modifyShape(op)` over the selection, one commit; toasts for
   blocked or empty results. History label "Modify shape".
4. ui-core: `Shape` command category (in the Modify menu and shortcuts sheet), predicate
   `canModifyShape`, commands `shape.smooth`, `shape.straighten`, `shape.optimize`
   (Mod+Alt+Shift+C), `shape.expand`; `shapeDialog.ts` (dialog specs, `shapeDialogOp`,
   `applyShapeDialog`); optional `CommandHost.openShapeDialog` (hosts without it use defaults).
5. React `ShapeDialog` overlay.
6. Tests: engine `shapeModify.test.ts`, store `store.shapeModify.test.ts`, ui-core
   `shapeDialog.test.ts`, e2e `modify-shape.spec.ts`.
