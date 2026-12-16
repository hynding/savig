# Captions: SRT / WebVTT (roadmap 19, 14/17)

## Goal

Import subtitle files, see them on the Stage, ship them in published HTML as a track viewers can
turn off, and burn them into exported video.

## Model (FORMAT 13.14.0)

- `Project.captions?: CaptionTrack[]`; `CaptionTrack { id, label, lang?, default?: true, cues }`;
  `CaptionCue { start, end, text }` in master seconds, sorted by start.
- `sanitizeCaptions` keeps tracks with a string id and label, finite non-negative times with
  end > start, text up to 2,000 characters, at most 32 tracks and 10,000 cues each.
- Absent `captions` changes nothing anywhere (parity). A migration step stamps 13.14.0.

## Engine (`engine/captions.ts`)

`parseCaptions` reads SRT and WebVTT (cue settings, NOTE/STYLE/REGION blocks and markup tags are
dropped; entities decoded). `captionsToSrt` / `captionsToVtt` write them back.
`defaultCaptionTrack` picks the `default` track, else the first; `captionTextAt` gives the text at a
time (overlapping cues join with a newline). `captionOverlaySvg` draws a cue as a dark box with
white centred text, wrapped to the stage width, for burning into frames.

## Where captions show

- **Stage**: an overlay under the picture at the playhead (`showCaptions` view preference, View ›
  Toggle captions).
- **Published HTML**: the runtime adds a live region (`.savig-cc`, `aria-live="polite"`) and a
  "CC" toggle button (`aria-pressed`) when the project has captions.
- **Video** (MP4 / WebM): "Burn in captions" in the export dialog, on by default when the document
  has captions; `createFrameSource(project, { captions })` adds the overlay to each frame.
- SMIL / CSS SVG, Lottie, GIF / APNG / WebP and sprite sheets do not carry captions.

## Editor and agents

File › Import Captions… (`.srt` / `.vtt`, one undo step, label from the file name), File › Remove
Captions, store `importCaptions`, `removeCaptionTrack`, `setDefaultCaptionTrack`, `toggleCaptions`.
Core `addCaptions` / `removeCaptions`; describe lists tracks; validate warns `caption-after-end`
when a cue starts after the movie ends; MCP `add_captions` (text or path) and `remove_captions`.
