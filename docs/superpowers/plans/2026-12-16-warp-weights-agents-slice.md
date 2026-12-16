# Asset Warp and painted weights for agents (Roadmap 18, 11/18)

1. core `warpAgents.ts`: `addPin`, `movePin` (keyed with `time`), `removePin`, `paintSkinWeights`, `setSkinWeights`, `getSkinWeights`.
2. describe: `warp pins=N [ids] keyed: …`; skin line adds the dominant bone per node (`leads: b1×12 b2×9`).
3. MCP `add_warp_pin`, `move_warp_pin`, `remove_warp_pin`, `paint_weights`, `set_skin_weights`, `get_skin_weights`; README.
4. Tests: `mcp/src/warpTools.test.ts`.
