# Agent tooling — slice 6: character rig library

Spec: `specs/2026-12-12-agent-tooling-design.md` (§Slice 6 design)

- [x] `setKeyframe` and `ShortKeyframe` accept `rotationMode`; decompile keeps raw rotation tracks raw.
- [x] Engine exports `parsePathD` (runtime source unchanged).
- [x] `core/src/character.ts`: `buildCharacter`, `walkCycleKeys`, `blinkKeys`, `bounceInKeys`, `textToVisemes`, `lipSyncTextKeys`, `twoLinkIK`, `pathFromSvg`.
- [x] `addShortObjects` in `dsl.ts`.
- [x] MCP `add_objects`, `add_character`, `two_link_ik`.
- [x] Tests: ids, nesting, independent tracks, swaps (sampled and rendered), round trip, errors, helpers, IK, paths; MCP tools with undo.
- [x] Regenerate schemas; INDEX row, README.
