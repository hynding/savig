# Rotate view and Time Scrub tools (roadmap 19, 12/17)

## Rotate view

Animate's Rotation tool: turn the Stage view like a sheet of paper for comfortable drawing. View
only: the document, exports and the camera never turn; no format change.

- Store `viewRotation` (degrees, (-180, 180], per document tab like zoom and pan, never saved);
  `setViewRotation(deg)` normalises, 0 resets.
- The Stage's content group gains `rotate(r, W/2, H/2)` after its pan and zoom, only when r is not 0
  (parity: the transform string is unchanged otherwise). Every pointer conversion already goes
  through the group's screen CTM, so drawing, hit tests and handles follow the turned view.
- Tool `rotateView` (key H): drag round the artboard centre; Shift snaps to 15°; double-click
  resets. A chip at the Stage's bottom-left shows the angle and resets on click. Command
  `view.resetRotation`. Rulers stay upright.

## Time Scrub

Tool `timeScrub` (key Z): drag left or right anywhere on the Stage to move the playhead, one frame
per 4 screen pixels, without selecting or moving anything.

Both tools take the press in the Stage's capture phase, so no object sees it. They have shortcuts
and palette commands but no toolbar buttons (the toolbar must fit one row at 1280 px).

## Agents

12/17 also carries the agent side of Copy / Paste Motion (spec 2026-12-16-paste-motion-design):
`@savig/core` `copyMotion`, `pasteMotion`, `transferMotion`; MCP `paste_motion`.
