# Loop playback range and timeline frame thumbnails (roadmap 19, 11/17)

## Loop playback range

Animate's Loop Playback: Play repeats a chosen span of frames while you work on it.

- Store `playRange: { first, last } | null` (1-based frames, inclusive, like Edit Multiple
  Frames). It travels with its document tab (`DOCUMENT_KEYS`) but is never saved; no format change.
- `setPlayRange(true)` starts over the selected key range when there is one, else the whole
  timeline. `setPlayRangeFrames(first, last)` moves the ends (swapped when reversed).
- The playback controller (`ui-core/controllers/playback.ts`) reads `playRangeSeconds`: Play
  starts at the range's first frame when the playhead is outside it, and the clock (or the audio
  clock, restarting audio at the wrapped time) wraps from the end back to the start, whatever the
  project's own loop flag. Master preview ignores the range.
- Timeline: a "Range" toggle and two frame fields in the header; on the ruler a tinted band with a
  draggable handle at each end. Command `view.playRange`.

## Frame thumbnails

- Persistent view preference `frameThumbnails` (default off), toggled by the Timeline's "Thumbs"
  button or `view.frameThumbnails`.
- Each filled frame-by-frame key shows a small picture of its drawing after its key dot when the
  span has room. Rendered with `renderSvgDocument` framed to the drawing's bounds
  (`frameKeyThumbnailSvg`), as an `<img>` data URI so the SVG ids stay out of the live page.
