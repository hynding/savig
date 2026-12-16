# Video reference import (roadmap 18, items 12–13)

Animate's Import Video lets an animator trace or rotoscope over live footage. Savig imports a video
as a **frame layer of pictures** (the image-sequence model, spec 2026-11-16-image-sequence) so
everything that already works on frame layers (onion skin, Edit Multiple Frames, Magic Wand, Trace
Bitmap, Convert to frames…) works on footage too. No model change: pictures are ordinary image
assets and the layer is an ordinary frame layer.

## Decoding

- `services/src/import/videoFrames.ts` builds pure ffmpeg argv and drives an `FfmpegSession`
  (the same contract as video export): the desktop app's native ffmpeg when present, else
  ffmpeg.wasm in the browser.
- Pictures: `-ss start -t length -i input.<ext> -vf fps=F,scale=w='min(W,iw)':h=-2 -frames:v N
  -q:v 3 frame_%05d.jpg`. JPEG keeps a 600-picture import small; height follows the width, even.
- Sound (optional): the same stretch as a mono 22.05 kHz 16-bit WAV (`audio.wav`), so a ten-minute
  clip still fits the 25 MB audio import limit. A clip with no sound stream simply has none.
- Limits: 600 pictures per import (`VIDEO_MAX_FRAMES`), 60 fps, 3840 px wide, 512 MB input.
- The desktop app checks every argv token (`apps/desktop/src/ffmpeg.ts`); the allowlist gains
  `-ss`, `-t`, `-q:v`, `-vn`, `-ac`, `-ar`, `-c:a pcm_s16le`, a `-vf` that matches exactly the
  builder's form, and `.jpg` / `.wav` outputs.

## Placing

- Sampling is in whole project frames: "every 1/2/3/4 frames" = the video sampled at fps/hold,
  each picture held `hold` frames, so keys sit on frame boundaries.
- Store `importVideo(images, {name, hold, guide?, audio?})`: one undo step that adds the pictures,
  the frame layer from the playhead (first picture centred), the sound asset and an audio clip
  starting at the same time.
- **Reference only** (default on) marks the layer `guide`: drawn in the editor, never exported
  (the existing guide rule in `groupTransform.ts isGuide`).

## Editor

Library **Import Video** opens a dialog: sample rate, max width, start, length, Reference only,
Include sound, a picture count preview and a progress bar. Closing it stops ffmpeg.

## Agents (13/18)

core `addVideoReference` places decoded pictures and sound; core/node `decodeVideo` decodes with a system ffmpeg (`SAVIG_FFMPEG_PATH` or PATH) through the same
argv builders; MCP `import_video` (sound saved in the session binaries).
