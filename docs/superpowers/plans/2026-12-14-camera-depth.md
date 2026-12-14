# Camera depth: plan (roadmap 16, PRs 10–11 of 12)

Spec: `specs/2026-12-14-camera-depth-design.md`.

## PR 10: engine, renderers, editor
1. Engine `camera.ts`: `CAMERA_FOCAL`, depth clamp, `cameraLayerOf`, `depthCameraPose`,
   `cameraLayerCorrection`; `SceneObject.depth` / `attachToCamera`; `flattenInstances`
   `cameraDepth` option prepends the correction at the root. Tests: math, C·corr = C_layer,
   inheritance, parity without a camera.
2. Format 13.2.0: `formatMigrations` step, `sanitizeCameraDepth`.
3. Runtime `FrameOptions.cameraDepth` (default true), scene views carry their camera; static SVG,
   Lottie pass it; `pnpm build:runtime`, `pnpm build:schema`.
4. Render parity (`core/src/node/cameraDepth.test.ts`): a depth layer equals the same layer seen
   through `depthCameraPose`, attached equals no camera, multi-scene, SMIL/CSS animate it; Lottie
   round trip in `lottie.test.ts`.
5. Editor: store `setObjectDepth` / `setAttachToCamera`; ui-core `cameraDepthVM`; Inspector
   `CameraDepthSection`; `applyFrame` corrects only while looking through the camera; Stage paints
   the draft pose during a camera drag. E2E `e2e/camera-depth.spec.ts`.

## PR 11: agents
1. Core `cameraDepth.ts` `setDepth` (exported from `@savig/core`).
2. DSL: `depth` / `attachToCamera` on `ShortObjectCommon` and `ShortFrames`, compiled through
   `applyMaskFields`, emitted by `maskFieldsOf`; `pnpm build:schema`.
3. `describe` parts; `validate` `validateCameraDepth` per scene (camera or not) and per symbol.
4. MCP `set_depth`. Tests: `core/src/cameraDepth.test.ts`, `mcp/src/cameraDepthTools.test.ts`.
