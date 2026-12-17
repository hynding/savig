# Layer parenting, slice 1 (roadmap 20, PR 7/15): model, renderers and editor

Spec: `specs/2026-12-17-layer-parenting-design.md`.

1. `SceneObject.followId`; FORMAT 13.18.0; stamp-only migration; `sanitizeFollow`; version fixtures.
2. Engine `groupTransform.ts`: `followTargetOf`, `transformParentOf`, `followsInChain`, `chainLink`,
   `ancestorLinks`, `stageToParentSpace`, `stageDeltaToParentSpace`; `groupTransformPrefix(…, assets)`
   and `worldChain` walk follows. `magicWand`, `geom/boolean`, snapping and the Shape Builder use
   `ancestorLinks`.
3. Engine `layerParent.ts`: `followRefusal`, `followCandidates`, `followersOf`, `followerTreeIds`,
   `followsAnyOf`, `setFollow`, `releaseFollows`, `unfollow`, `unfollowAcross`.
4. Renderers: `flattenInstances` and `renderDocument` pass assets; the static `<use>` map skips followers.
   Rebuild the runtime bundle and schemas.
5. Store: `setObjectFollow`; delete / group / ungroup / create symbol / duplicate / paste keep followers
   in place; `nudgeSelected` maps into parent space and skips followers of moved parents.
6. UI: Inspector Parent section (`layerParentVM`), Layers badge, Stage drag (parent links, frame
   preview for linked objects, follower trees in the group preview), handle overlays prefixed,
   `entityAABB` maps followers to the stage.
7. Tests: engine, sanitizer, export (runtime frame, SVG, SMIL, CSS, Lottie, symbols), store, e2e
   `layer-parenting.spec.ts` (link in place, drag parent, drag follower under a turned parent,
   published page).
