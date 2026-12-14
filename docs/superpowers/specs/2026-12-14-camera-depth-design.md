# Camera depth and attach to camera: design

Roadmap 16, item 4 (PRs 10 and 11 of 12). Animate's Layer Depth panel lets layers sit at
different distances from the camera, so a camera move parallaxes them, and "Attach layer to
camera" keeps a layer fixed on screen. Savig's camera (`Project.camera` / `Scene.camera`) moved the
whole scene as one flat plane.

## Model

Two optional, static fields on `SceneObject` (format 13.2.0, a minor bump: an older 13.x build
draws the file exactly while the camera is at rest and only loses the parallax when it moves):

- `depth?: number`: artboard px behind (+) or in front of (−) the focal plane, clamped to
  [−900, 100 000] (`CAMERA_DEPTH_MIN` / `CAMERA_DEPTH_MAX`).
- `attachToCamera?: true`: the object ignores the camera (a HUD, a caption, a vignette).

Both apply to the object and its descendants in the root or a scene timeline. A descendant's own
setting wins (`cameraLayerOf` walks up the parents), and attach wins over depth on one object.
Inside symbols they are ignored: a symbol has no camera, and an instance takes the depth of its
own layer. Absent = the focal plane, exactly as before (parity). `sanitizeCameraDepth` drops
non-numbers and non-`true` flags and clamps depth on load.

## Camera model

A pinhole camera `F = CAMERA_FOCAL = 1000` px from the focal plane at zoom 1; zoom z dollies it to
F/z. A layer keeps its authored size and place while the camera is at rest, so authoring is
unchanged, and once the camera moves:

- a pan of Δ moves a layer at depth d by Δ·F/(F+d) (d = F: half speed; d = −F/2: double);
- a zoom z scales it by z(F+d)/(F+z·d) (far layers grow slowly, near ones quickly; infinitely
  far ones not at all). A near layer the camera dollies past is held just in front of the lens
  (the denominator floors at 0.05 F) rather than flipping.
- rotation is the camera's own.

`depthCameraPose(pose, W, H, d)` gives that layer's camera pose.

## Rendering: one seam

Renderers are unchanged. `flattenInstances(project, time, { cameraDepth: true })` prepends, at the
root timeline only, each affected leaf's correction C⁻¹·C_layer (`cameraLayerCorrection`):
`translate(p) scale(z_layer/z) translate(−p_layer)` for depth (uniform scale commutes with the
rotation, so there is no rotate), and C⁻¹ for attached. The leaf stays inside the one
`[data-savig-camera]` group, so C·C⁻¹·C_layer = C_layer. Every path that follows leaf transforms
gets parallax for free:

- runtime `computeFrame` (players, HTML export, Node PNG/GIF/video): `FrameOptions.cameraDepth`
  defaults to true; multi-scene views now carry the scene's camera.
- static SVG (`renderDocument`) uses it at t = 0 and never `<use>`-optimizes a depth instance.
- SMIL / CSS sample `computeFrame`, so depth leaves get their own transform animation.
- Lottie passes `cameraDepth: true` and bakes per-layer matrices (scene views carry their camera).

No camera, depth 0 or a camera at rest add nothing.

## Editor (PR 10)

- The Stage looks through the camera with the Camera tool and in preview; only then does
  `applyFrame` ask for corrections (it reads the `[data-savig-camera]` attribute). Every other
  tool shows the authored, world-space layout, so selection, snapping and handles are unchanged.
  A live camera drag paints depth layers from the draft pose.
- Inspector **Camera depth** section for an object or group in the main timeline: Depth (px,
  empty = focal plane), Attach to camera, and a hint ("Moves 50% as fast as the focal plane…",
  "Depth 500 from Sky", "Add a camera (Camera tool) to see it").
- Store `setObjectDepth(depth | null, ids?)` and `setAttachToCamera(on, ids?)`: unlocked
  objects, one undo step each, a toast inside a symbol. ui-core `cameraDepthVM`.

## Agents (PR 11)

- Core `setDepth(project, ids, { depth?: number | null, attachToCamera?: boolean })`: null
  clears depth, false detaches; out-of-range depth, unknown ids or an empty call throw.
- DSL `depth` / `attachToCamera` on every object type and on `frames` layers, round-tripped by
  `decompileProject`.
- `describe`: `depth=1000 (pans 50%)` / `ATTACHED to camera`.
- `validate`: errors `depth-invalid` / `attach-invalid`; warnings `depth-in-symbol` (ignored
  there) and `depth-no-camera` (no effect until the view has a camera).
- MCP `set_depth { ids, depth?, attach? }` in the current scene; refused while editing a symbol.
