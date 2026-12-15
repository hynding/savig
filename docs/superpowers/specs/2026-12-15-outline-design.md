# Outline panel (roadmap 17, item 2)

A Movie Explorer-style tree of the whole document, in the left column under Layers. The Layers
panel shows the view being edited; the Outline shows everything at once.

## Tree

- One root per scene ("Scene 1" in a single-scene document).
- Under it, the scene's objects front-first; groups nest their children; frame-by-frame layers,
  bones, masks and guides are ordinary rows with their kind.
- A symbol instance lists the symbol's own objects beneath it, recursively, so the tree shows what
  each instance draws. A symbol that contains itself stops there. Very large documents stop at
  5,000 rows and say so.
- Each row has an icon for its kind, the name, and a detail: a text's content, a shape's type, the
  symbol's name, a picture's size, a frame layer's key count. Hidden rows are dimmed; locked rows
  show a lock.

## Use

- Click a row to go there: the editor switches scene, enters the symbols that hold it and selects it.
- Rename with the pencil button, F2 or a double-click (scenes only in a multi-scene document).
- A filter box keeps rows whose name or detail contains the text, with their ancestors for context.
- Kind toggles (Shapes, Text, Symbols, Images, Groups) hide rows of that kind (their contents still
  show beneath them when they match).
- View > Toggle Outline panel, or its header, opens it. The open state, filter and toggles are view
  preferences that survive opening another document.

## Design

`engine/src/outline.ts` builds the tree (`buildOutline`, `outlineText` for agents in slice 8).
`ui-core` `outlineViewModel` flattens and filters it; collapse state is component-local as in the
Layers panel. Going to a row uses the store's `revealObject`, shared with Find and Replace.
