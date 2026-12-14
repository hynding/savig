# Lottie import

Roadmap 16, item 1 (Steve approved 2026-12-14; AniCraft-inspired plan). Savig writes Lottie
(roadmap 5) but could not read it. This imports Lottie JSON and dotLottie into editable Savig
projects, so the LottieFiles library and After Effects exports become starting points.

## Approach

The export is SAMPLED: it evaluates every frame and writes dense keys per drawn leaf. The import is
the opposite, TRANSLATED: the file's own structure, keys and eases carry over, so the result edits
like hand-made work. What has no Savig counterpart is left out and named once in `warnings`, as the
SVG import does.

## Mapping

| Lottie | Savig |
| --- | --- |
| Composition `w`, `h`, `fr`, `ip`..`op` | `meta.width`, `height`, `fps`, `duration` (manual), `loop: true` |
| Layer (shape, solid) | A group container per layer, layers[0] on top |
| Layer transform `P + R·K(sk)·S·(p − A)` | Group `anchorX/Y = A`, `x/y = P − A`, rotation (raw, so 720° turns twice), scale / 100, `skewX = −sk` (axis 0) |
| Animated anchor | An inner group whose `x/y` track is `−A(t)`, under an outer group anchored at 0 |
| Curved position (`to` / `ti`) | `motionPath`: one node per key with the tangents as handles; `progress` keys at each node's share of the arc length, with the key's ease (Lottie eases spatial motion along the arc). `ao: 1` = `orient` |
| Split position (`p.s`) | Separate `x` and `y` tracks |
| Keyframe ease `o`/`i` | `cubicBezier(o.x, o.y, i.x, i.y)` per dimension; on-diagonal handles = `linear` |
| Hold key `h: 1` | A second key `HOLD_EPSILON` (0.1 ms) before the next key with the held value |
| Pre-5.5 keys (`e` end values, last key without `s`) | Read the same as 5.5+ keys |
| Layer `ip`/`op` | Opacity holds (0 → 1 at ip, 1 → 0 at op) |
| Layer and group opacity | Multiplied into the leaves below (Savig draws a group's transform, not its opacity) |
| `bm` | `blendMode` |
| Shape group `gr` with `tr` | A nested group with that transform |
| `sh` path | Path vector; `i`/`o` tangents are node `in`/`out` offsets; animated outline = `shapeTrack` |
| `rc`, `el` | Rect / ellipse primitives positioned at centre − size/2; animated size = geometry tracks |
| `sr` polystar | A path (animated: resampled shape keys); roundness warns |
| `fl`, `st` | `fill`, `stroke`, width, caps, joins; animated color = `colorTracks`; paint opacity = object opacity |
| `gf`, `gs` | `fillGradient` / `strokeGradient` converted from user space to the shape's bounding box; opacity stops interpolated onto color stops |
| Dashes `d` | Normalized by the path length (Savig dashes are pathLength-normalized) |
| `tm` trim | `trim` with start/end ÷ 100 and offset ÷ 360, on stroke objects |
| Solid layer | A rect the solid's size |
| Null layer | Nothing drawn; only its transform, through parenting |
| `parent` | The child is wrapped in a copy of each ancestor's transform (nearest innermost), without the ancestors' opacity or in/out points, so the layer keeps its own place in the stack. Missing parents and loops warn |
| Precomp layer (`ty 0`) | An instance of a symbol built once per precomp asset; `symbolTime` = start offset `st`, speed `1 / sr` (a negative start becomes `phase`), play once; `tm` = `symbolTimeTrack`. Symbol duration = the precomp's last out point. Self-containing precomps are cut |
| Track matte (`td` + `tt`, or `tp`) | The matte layer is an `isMask` object; tt 2 / 4 = `maskInvert`, tt 3 / 4 = luminance; the target gets `maskedBy` |
| Layer masks (`masksProperties`) | A mask group (the layer's transforms, white paths, mask opacity) beside the layer in a wrapper; subtract-only = inverted. Mixed / intersect modes, expansion and feather warn |
| Image layer | An `ImageAsset` (embedded data URI, or a dotLottie archive file) sniffed and capped by `importImage`, drawn at the asset's declared size |
| Text layer | The first text document as one text object: size, font family (from `fonts.list`), fill, stroke, justification; the baseline origin becomes a top edge 0.8 em up. Animators, multi-line and changing text warn |
| dotLottie | `importDotLottie(bytes)`: the manifest's first animation (`animations/` or `a/`), linked images from `images/` or `i/`; 64 MB uncompressed cap |

Paint scope: a paint item paints the geometries listed before it in its group and in nested groups;
earlier items draw on top. Consecutive geometries sharing the same paints form a run. A static run
becomes one path with `compoundRings` (so holes stay holes); an animated or trimmed run becomes one
object per geometry. A stroke listed directly above a fill with the same opacity merges with it into
one object; otherwise each paint is its own object.

## Not imported (warned once)

Repeaters, merge paths, round corners and other shape modifiers; layer effects; 3D layer rotation;
animated stroke widths, dashes and gradients (first frame); radial gradient highlights; skew on an
axis other than 0.

## Safety

The JSON is untrusted. Every number is checked finite, lists are capped (`LIMITS`: keys, nodes,
objects, nesting depth, resample count), keys must ascend, and malformed items are skipped rather
than thrown on. Only the top level throws `LottieImportError` (not JSON, no layers, no size).

## Slices

1. `@savig/services` `importLottie`: comp, shape and solid layers, transforms, keys and eases,
   shapes, paints, gradients, dashes, trims, in/out points. Tests: unit mapping tests and
   export → import raster round trips (`core/src/node/lottieImport.test.ts`).
2. Precomps as symbols (time remap, stretch, start offset), parenting, track mattes as masks, layer
   masks, image and text layers, dotLottie archives.
3. Editor and agents. File › Open takes a `.json` / `.lottie` as a new document. Library
   "Import Lottie", File › Import Lottie… (`file.importLottie`) and a Lottie dropped on the Stage add
   it to the open document as ONE symbol (stage box `0..w × 0..h`, duration = the Lottie's) plus a
   placed instance centred on the artboard or the drop point, in one undo step ("Import Lottie").
   Ids get a prefix no id in the document uses (`lottie-`, `lottie2-`…), so importing twice never
   collides. Warnings toast once each. Agents: core `openLottie` / `importLottieInto`, MCP
   `import_lottie` (`as: "symbol"` default, or `"document"`), CLI `savig import` (and every CLI
   command reads a Lottie as a converted project).
