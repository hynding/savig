# Rich text slice 3: dynamic and input text fields

Spec: `specs/2026-12-15-rich-text-design.md` (Fields).

1. Model: `TextAsset.field {kind: 'dynamic' | 'input', variable?, maxChars?, restrict?}`; a field
   text always uses the rich layout. Sanitized on load (`isTextField`). No format bump (13.3.0 is
   unreleased).
2. Engine `textFields.ts`: `textFieldDisplay` (dynamic `{name}` placeholders; input shows its
   variable, else its content), `initialTextFieldVars`, `withFieldDisplay`, `textFieldObjects`,
   `filterFieldInput`. Sessions start input-field variables at their text and gain `setVar`.
3. Static exports (HTML first paint, SMIL, CSS, raster, video) show the initial text.
4. Runtime `applyTextFields` / `clearTextFields` (frame.ts): rebuild a field's `<text>` when its
   shown text changes; an input field gets a foreignObject `<input>`/`<textarea>` inside the
   object's `<g>` that sets the variable (restrict + maxChars). Wired into the player (with a canvas
   run measurer for re-wrapping) and the editor preview (`previewBridge`). Player key behaviors
   ignore typing.
5. Inspector Field section: static / dynamic / input, variable, max characters, allowed characters.
6. Tests: engine fields + session, runtime DOM pass, sanitizer, e2e preview + exported player.
