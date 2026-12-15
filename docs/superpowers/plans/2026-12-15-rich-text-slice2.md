# Rich text slice 2: editing on the Stage

Spec: `specs/2026-12-15-rich-text-design.md`.

1. Engine editing helpers in `richText.ts`: `applyTextStyle` (a range, or the whole block when the
   range is empty or full), `normalizeTextStyles` (minimal canonical ranges; block defaults stay
   absent), `remapTextStyles` / `setTextContent` (styles follow a content edit; typed text takes
   the style before it), `codePointOffset`.
2. Store `textEditSlice`: transient `textEdit {objectId, start, end}`, `beginTextEdit`,
   `endTextEdit`, `setTextEditSelection`, `setTextContent`, `applyTextStyle` (selection while
   typing, else block). Selecting another object closes it.
3. Stage: double-click a text (or place one with the Text tool) opens `TextEditOverlay`, a
   textarea in a foreignObject inside the object's transform; Mod+B/I/U style the selection,
   Escape closes, blur commits. `TextWidthHandle` at the top-right drags a wrap width (double-click
   for auto width).
4. Inspector Text section: multi-line content, B/I/U, size, fill, family, letter spacing (selection
   or block, shown by the scope line), align (anchor without a wrap box), auto width / wrap width,
   line height, paragraph spacing.
5. Tests: engine helpers, store, Inspector, e2e typing / wrap handle.
