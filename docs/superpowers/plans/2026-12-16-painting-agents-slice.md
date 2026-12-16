# Painting agents (Roadmap 18, 8/18)

Agent side of the brush library (#154), bitmap fills and the Magic Wand.

1. core `painting.ts`: `brushPath` (built-in or given brushes, the editor's stroke / outline pipeline), `setFillPicture`.
2. core/node `magicWandObject` (resvg decode + engine `wandRegion` + `magicWandProject`).
3. describe: `fill=picture <id> (<name>) …` on shapes.
4. MCP `brush_path`, `set_bitmap_fill`, `magic_wand`; README tool list.
5. Tests: `core/src/painting.test.ts`, `mcp/src/paintingTools.test.ts`.
