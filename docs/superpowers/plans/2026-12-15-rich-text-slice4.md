# Rich text, slice 4: agents (roadmap 17, 4/17)

Spec: `../specs/2026-12-15-rich-text-design.md`.

## Tasks

1. `@savig/core` `richText.ts`: `setTextStyle(project, id, input)` (character style on the whole text or
   code points `[start, end)`, paragraph settings with `null` to clear, optional `content` first),
   `setTextField(project, id, field | null)`, `bakeTextBreaks(project)`. Breaks are measured through
   `withMeasuredBreaks`, so Node uses resvg metrics once `installNodeTextMetrics` ran.
2. DSL `ShortText`: `width`, `align`, `lineHeight`, `paragraphSpacing`, `bold`, `italic`, `underline`,
   `letterSpacing`, `styles`, `field`; compile bakes breaks, decompile round-trips.
3. `describe`: text objects show their content, layout ("wrap 120 center lh 1.5 2 styled runs") and
   field ("FIELD dynamic shows {score}", "FIELD input→name max 12 [A-Za-z]").
4. `validate`: invalid width / align / style ranges / breaks / field (errors); justify without a
   width, a dynamic field with no placeholders, two input fields on one variable (warnings).
5. MCP: `add_text` takes the paragraph and character keys; new `set_text_style` and `set_text_field`.
6. Schema regenerated. Tests: `core/src/richText.test.ts`, `mcp/src/richTextTools.test.ts`.
