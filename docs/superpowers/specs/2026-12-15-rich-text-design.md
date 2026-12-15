# Rich text (roadmap 17, item 1)

Status: approved 2026-12-15 (roadmap 17). Slices: 1 model + layout + every renderer; 2 editing on
the Stage; 3 dynamic and input text fields; 4 agents.

## Problem

A text object is one line in one style (`TextAsset`: content, fontSize, fontFamily, fill, stroke,
textAnchor). Flash/Animate text wraps in a box, has paragraphs, alignment (including justify),
line and paragraph spacing, and mixes styles inside one block.

## Model (all optional, format 13.3.0)

`TextAsset` gains:

- `width` wrap width (absent = no wrapping; each paragraph is one line)
- `align` `left | center | right | justify` (absent = from `textAnchor`)
- `lineHeight` multiple of the line's largest font size (default 1.2), `paragraphSpacing` px
- block style `bold`, `italic`, `underline`, `letterSpacing`
- `styles: TextStyleRange[]` per-character overrides (`start`/`end` code points; fontSize,
  fontFamily, bold, italic, underline, fill, letterSpacing); later ranges win
- `breaks: number[]` baked soft line breaks (code points where a wrapped line starts)

A newline in `content` is a paragraph break. A text with none of these fields and no newline is
"plain" and renders byte-identically to before (`isRichText`).

## Layout (`engine/src/richText.ts`)

One deterministic layout shared by the Stage, every export and the runtime:

- Paragraphs split at `\n`; wrapped lines start at the baked `breaks` (else greedy word wrap with
  the 0.6 em estimate). Words wider than the box break between characters. Trailing spaces of a
  line are not drawn.
- Line height = largest font size on the line × `lineHeight`; paragraph spacing after each
  paragraph. Alphabetic baseline at half-leading + 0.8 em, so mixed sizes share a baseline.
- Alignment is SVG's: each line is `<tspan x y>` (a new text chunk) and `<text>` carries
  `text-anchor`; with `width`, x is 0, width/2 or width. Justify sets `word-spacing` on every line
  but a paragraph's last, from the line's natural width measured by the host (real fonts in the
  editor and Node, the estimate elsewhere); it is a static attribute, so the runtime never measures.
- Styled runs are nested `<tspan>`s carrying only what differs from the block.

### Why breaks are baked

Fonts measure differently in each environment. The editor (`commit` → `autoBakeTextBreaks`) and the
agent tools measure with real fonts (`setTextRunMeasurer`: SVG `getComputedTextLength` in the
browser, resvg in Node) and store `breaks`, so the Stage, HTML, SVG, raster and video exports all
break lines where the author saw them, and the runtime's animator pieces always match the markup.

### Per-character animation

A rich text with a `textAnimator` draws one `<tspan data-savig-unit>` per (line, unit) piece inside
the line tspans. Each line restarts the text position, so a piece's `dx`/`dy` are relative to the
previous piece on the same line (`textPieceAttrs`). The runtime, SMIL and CSS exports index the
pieces in DOM order exactly as before.

## Limits

- Text on a path ignores the rich fields (one line, block style), as before.
- Break Apart refuses rich text for now ("it has several lines or styles").
- Lottie still leaves text out with a warning.
- Underline on the block can't be turned off for a range (SVG decorations propagate).

## Fields (slice 3)

`TextAsset.field` makes a text a Flash-style dynamic or input field:

- **Dynamic:** the content is a template; each `{name}` shows SavigScript variable `name`.
- **Input:** the viewer types into it in the exported player and the editor's preview; the text goes
  to `variable` (starting as the content). `maxChars` and `restrict` (a character-class body such
  as `0-9`) limit what can be typed.

The Stage shows the authored template. Static exports show the initial text (declared variable
initials, input fields' own text). The player and the preview share one DOM pass
(`runtime/frame.ts` `applyTextFields`): a field's `<text>` is rebuilt when its shown text changes
(styles are template positions, so a filled-in field draws in its block style), and an input field
gets a typing box inside the object's `<g>` so it follows the object's animation. Per-character
animators are ignored on fields.
