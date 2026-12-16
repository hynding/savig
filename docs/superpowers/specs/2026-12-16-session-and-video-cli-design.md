# Last session's tabs and CLI video import (roadmap 19, 17/17)

Three loose ends left open at the end of roadmap 18.

## Desktop reopens the last session's tabs, each with its file

The autosave draft already holds every open tab (`saveSavigSession`), and the desktop recovers it at
launch, but only the front document got its file link back, and the draft was not rewritten when a
document was saved, so a saved file could come back marked as edited.

- `DesktopRecoveryDraft.docs`: each tab's file and unsaved state, in tab order. The renderer writes
  it with the session bytes; main keeps only files this session granted (as for `file`) and grants
  them again on read. `draft.json` carries it (`parseRecoveryMeta` validates each entry).
- `loadSavigSession` returns `order` (each loaded document's position in the saved session, since a
  damaged background document is skipped); the autosave controller calls
  `persistence.recoveredDocument(index)` while each recovered document is active, and the desktop
  re-attaches that document's file: saved and clean, or attached and still unsaved.
- The autosave controller also saves when the document is saved, its file changes or another tab
  comes forward, so the draft's per-document state stays current.

Clean documents come back from the draft's copy, which matches the file as last saved.

## CLI `savig import clip.mp4`

A video (`.mp4 .m4v .mov .webm .mkv .avi .ogv`, decoded by the system ffmpeg through the same
`decodeVideo` the MCP `import_video` uses) becomes a new document at the pictures' size: one frame
layer of pictures at the top-left, a reference (guide) layer unless `--visible`, and the clip's sound
as an audio clip unless `--mute`. `--fps` (default 24), `--every`, `--from`, `--length`, `--width`
(largest picture width, default 1280). The duration is the clip's.

## Fixed on the way

The Stage only defined bitmap and SVG assets used by root objects, so one that lived only inside a
symbol (a Photoshop or Animate import placed as a symbol) drew nothing on the Stage until its symbol
was opened. It now defines the assets of every symbol's objects too. (Landed with 16/17.)
