# Plan: stroke scale for agents (roadmap 19, 9/17)

1. core `setStyle` takes `strokeScale` (normal clears; shapes only).
2. DSL: shape `style.strokeScale` already compiles and decompiles (style is `Partial<VectorStyle>`); test it.
3. describe: `stroke-scale <mode>` on the object line. validate: `stroke-scale` warns on an
   unknown mode.
4. MCP `set_style` gains `strokeScale`.
5. Gradient strokes, first planned here, already existed (model, editor, Stage handles, every
   exporter); nothing to add.
6. Tests: `core/src/strokeScale.test.ts`, `mcp/src/shapeTools.test.ts`.
