# Animate document import (.fla / XFL), roadmap 18 item 6

**Goal.** Open an Adobe Animate document (a CS5+ `.fla`, which is a zip, or an unpacked XFL
folder) as an editable Savig project, so work made in Animate can move into Savig.

**Clean-room.** Written from the public description of the XFL format and from inspecting
self-made and corpus documents as input data. No code from other XFL readers is used.
Pre-CS5 binary `.fla` files (an OLE compound file) are refused with a message that says to
re-save them in Animate.

## Reading

- `services/src/import/xfl/xml.ts`: a small strict XML parser (depth limit 256, only the five
  predefined and numeric entities, so no external entities or entity expansion).
- `edges.ts`: decodes a DOMShape `<Edge edges="…">` string (`!` move, `|` `/` line, `[` `]`
  quadratic; decimal twips or `#` hex fixed point; `S` selection markers skipped). The fill on
  each side of an edge is recovered by chaining every edge that borders a fill style into closed
  loops (fillStyle1 forward, fillStyle0 reversed). Strokes are runs of edges with a stroke style.
  Quadratics become cubic handles at 2/3.
- `geometry.ts`: matrices, colour effects, fills. An instance matrix splits exactly into Savig's
  translate · anchor · rotate · skewX · scale about the instance's transformation point.
  Animate's gradient square (±819.2 px before its matrix) maps to objectBoundingBox fractions.

## Mapping (16/18)

| Animate | Savig |
|---|---|
| Document width, height, frame rate | `meta` (manual duration = main timeline length, looping) |
| Stage colour (not white) | locked "Background" layer with a stage-size rectangle |
| Layer with one keyframe spanning the timeline | group |
| Layer whose content changes | frame-by-frame layer, one key per Animate keyframe, frame labels kept |
| Layer folder | group holding its layers |
| Guide layer / hidden layer | `guide: true` / `hidden: true` |
| Shape | one vector object per fill (holes as compound rings, evenodd) and per stroke run; fills under strokes |
| Solid fill alpha | object opacity |
| Linear / radial gradient | `fillGradient` / `strokeGradient` (repeat/reflect are padded, warned) |
| Rectangle / oval primitive | path (rounded corners kept; oval angles and inner radius warned) |
| Group (DOMGroup) | group |
| Symbol (library item) | symbol asset, built once; 9-slice guides become `scale9` |
| Symbol instance | object with the instance's transform, anchor at its transformation point |
| Graphic instance loop / play once / single frame, first frame | `symbolTime` (startOffset = the keyframe's time, phase = first frame) / `symbolTimeTrack` / `freezeFirstFrame` |
| Movie clip instance | loops from the keyframe where it appears |
| Button instance | its Up frame (`freezeFirstFrame`) |
| Alpha colour effect | opacity |
| Tint, brightness, Advanced colour effect | the new **colorTransform filter** (exact) |
| Blend modes multiply, screen, overlay, darken, lighten, hard light, difference | `blendMode` |
| Static / dynamic / input text | text asset with runs as style ranges; dynamic → dynamic field, input → input field bound to its variable |

Anything else is left out and named once in the import's `warnings` (sounds, ActionScript,
filters on instances, shape tweens and the newer motion tweens (kept as keyframes), TLF text,
video, components, camera, dashed strokes, repeating gradients, clipped bitmap fills).

## Mapping (17/18)

| Animate | Savig |
|---|---|
| Classic tween of one symbol instance | tracks on that keyframe's object: x/y of the transformation point, scale, skew, rotation (shortest, or clockwise / counter-clockwise plus extra turns, `rotationMode: 'raw'`), opacity |
| Classic ease −100..100 | exact cubic bezier (1/3, (1+e)/3, 2/3, (2+e)/3); negative eases in, as in Animate's Properties panel and `fl.motion.SimpleEase` |
| Custom ease, one cubic | cubic bezier easing; several cubics are sampled once a frame (linear keys) |
| Per-property custom eases | position, rotation (with skew), scale and colour each use their own |
| Colour effect tween | colorTransform `filterTracks`; within one style (tint, brightness) the style value travels and is sampled per frame, between styles the channel numbers travel straight |
| Classic tween of a group | the group container tweens by the change between the keyframes |
| Motion guide (guided layer) | `motionPath` on the guide's longest stroke, progress from the start point to the end point, orient-to-path keeps the starting angle relative to the path |
| Mask layer and its masked layers | `isMask` group, `maskedBy` on each masked layer (kept beside the mask) |
| Several scenes | `project.scenes`, played in order |
| Bitmap item | image asset from `LIBRARY/<href>`, else Animate's `bin/*.dat` cache (JPEG as is; lossless = header + zlib chunks of premultiplied ARGB, decoded to PNG); smoothing off kept |
| Bitmap instance / bitmap fill | image object / `fillBitmap` (fill matrix at 20 units a pixel) |

Editor: File › Open and a drop on the Stage open a `.fla` in its own tab (`loadProjectOrSvg`
returns `kind: 'animate'`), named after the file, with one toast per warning.

## colorTransform filter (format 13.10.0)

A new `FilterKind`, `colorTransform`: each channel becomes value × multiplier + offset
(`redMultiplier` … `alphaMultiplier`, default 1, range −10..10; `redOffset` … `alphaOffset`,
default 0, range −255..255), one `feColorMatrix` on unpremultiplied colour. It is Animate's
Advanced colour effect; tint (m = 1 − t, o = t·c) and brightness (b > 0: m = 1 − b, o = 255b;
b < 0: m = 1 + b) are exact special cases. Like every filter it animates through
`filterTracks`, works on any object, renders in every renderer through the shared filter
builder, and the Lottie export warns about it. An older 13.x build skips the unknown kind.

## Agents (18/18)

- `@savig/core`: `openAnimate(source)` (a .fla's bytes or an XFL folder's files by path) and
  `importAnimateInto(project, source, { x, y, name, id })`, which adds the main timeline as one
  library symbol (ids under a free "fla-" / "fla2-"… prefix, looping like Animate) plus a placed
  instance. A document with several scenes is refused as a symbol.
- `@savig/core/node`: `readAnimateSource(path)` reads a .fla, an XFL folder or its .xfl /
  DOMDocument.xml (bounded: no symlinks, 20,000 files, 256 MB); `animateName(path)`.
- CLI: every command reads a .fla or an XFL folder; `savig import file.fla` (or a folder) writes
  `file.savig`, warnings on stderr.
- MCP `import_animate { path, as: 'document' | 'symbol', x, y, name, id }`, inside the read sandbox.
