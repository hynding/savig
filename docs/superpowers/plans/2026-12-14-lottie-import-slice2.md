# Lottie import, slice 2: structure, images, text, dotLottie

Spec: `specs/2026-12-14-lottie-import-design.md`.

- [ ] `importLottie.ts` reorganized around `buildComp(layers, session, timing)`, reused for precomps.
- [ ] Parenting: `withParents` wraps a layer in copies of its ancestors' transforms (no opacity);
      loops and missing parents warn.
- [ ] Precomps as symbols (built once per asset, cycle guard), instance timing from `st` / `sr`,
      time remap as `symbolTimeTrack`.
- [ ] Track mattes (`td`/`tt`, `tp`) as masks; layer masks as a mask group beside the layer.
- [ ] Image layers through `importImage`; text layers as text objects.
- [ ] `dotLottie.ts`: `importDotLottie`, `isDotLottie`.
- [ ] Unit tests for each; round trips for mattes and images; smoke test on the lottie-web demos.
- [ ] typecheck, lint, unit, e2e.
