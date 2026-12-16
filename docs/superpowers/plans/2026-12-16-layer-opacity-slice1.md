# Layer opacity (roadmap 18, 3/18)

Spec: `specs/2026-12-16-layer-opacity-design.md`.

1. Engine `groupOpacityFactor`; `flattenInstances` multiplies it into `opacityFactor`; tests for
   parity (exactly 1), nested and keyed groups, instances inside a group, clamping.
2. ui-core `InspectorGroupVM.opacity`; Inspector group panel field (setProperty on the group).
3. E2E `layer-opacity.spec.ts`: group two rectangles, set 0.4, both leaves draw at 0.4, undo.
