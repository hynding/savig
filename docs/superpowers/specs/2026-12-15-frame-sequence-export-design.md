# Frame-sequence export (roadmap 17, item 4)

## Goal

One image per frame for compositing, video editors and game engines: PNG (transparent by
default), JPEG (with a quality) or SVG, for the whole animation or a frame range.

## Plan (`services/export/frameSequence.ts`)

`planFrameSequence(project, { format, fps, width, from?, to? })`: fps 1..120, width 16..7680
(SVG frames keep the artboard size), frame `n` (1-based) samples `(n - 1) / fps`, at most 3,600
frames per export. Files are `<stem>_0001.png` (`.jpg`, `.svg`), padded to at least four digits,
more when the animation has more frames. `zipFrameSequence` stores the frames in a `<stem>/`
folder inside the zip (PNG / JPEG stored, SVG deflated).

## Editor

The export dialog gains **Frame sequence (PNG / JPEG / SVG)** (palette: Export Frame Sequence…):
image format, fps, width (raster only), JPEG quality or Transparent background, From / To frame.
Frames come from the shared frame source; PNG / JPEG are drawn on a canvas and encoded by the
browser; SVG frames are the frame markup (a background rect when not transparent).

- Web: one `<stem>-frames.zip`.
- Desktop: **Save as a folder** (default on): a native folder picker, then a new folder named
  after the document (numbered if it exists) with the frames in it. New platform call
  `PlatformHost.saveFolder` → bridge `saveFilesToFolder` → main IPC
  `savig:save-files-to-folder`, which checks every name (bare, unique, no dot-files), the count
  (10,000) and total size, never overwrites (`wx`), and grants the folder for Show in Finder.

## Agents

MCP `render_frames` options and CLI `savig frames` follow in roadmap 17 item 14.
