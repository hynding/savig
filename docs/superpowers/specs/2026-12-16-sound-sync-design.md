# Sound sync, repeats, symbol sounds and interactive sound (roadmap 19, item 1)

Animate gives every sound a Sync mode (Event, Start, Stop, Stream), a repeat count or Loop, lets
sounds sit on a symbol's own timeline, gives buttons state sounds, and lets scripts play and stop
sounds. Savig had only timeline clips that play once and follow the playhead.

## Model (format 13.11.0)

- `AudioClip.sync?: 'event' | 'start' | 'stop' | 'stream'`. Absent = `stream`, the old behaviour.
  - `stream`: follows the playhead; playing from the middle of a clip plays from the middle.
  - `event`: plays whole from its start, never mid-way.
  - `start`: `event`, but does not start while the same sound (asset) is already playing.
  - `stop`: plays nothing; cuts the same sound short wherever it plays at the clip's start.
- `AudioClip.repeat?: number` (whole, >= 2, capped at 1000 by the sanitizer) and `loop?: true`
  (repeat until the timeline ends; wins over `repeat`). Repeats extend the project duration;
  loops and stop clips do not.
- `SymbolAsset.audioClips?: AudioClip[]`: sounds on the symbol's internal clock. Every visible
  instance plays them as its clock passes them going forward: each loop of a looping instance,
  not on a ping-pong's backward pass, never for a frozen instance. Nested instances compose.

All fields are optional; absent renders, plays and exports exactly as before (parity).
`sanitizeAudio.ts` drops unknown values and filters symbol clips to well-formed entries.

## One expansion, every player

`engine/src/soundSync.ts` `expandAudioClips(project)` turns the model into the flat list of plain
clips that every player already schedules: the editor transport, the offline video mix and the
exported HTML runtime. Repeats and loops become back-to-back copies (`id#2`, …), symbol sounds
become one clip per crossing (found by sampling the instance clock every frame and interpolating),
`start` clips that would overlap are dropped, `stop` clips trim the same asset's playing clips,
and the survivors carry `sync: 'event'` or no sync. A project using none of this returns its own
`audioClips` array. The audio engine skips an event clip whose start is before the play position.

Static expansion follows authored timing; a script that jumps an instance's clock (gotoAndPlay on
a symbol) does not re-trigger its sounds in v1.

## Editor (slice 2)

The timeline clip menu and the Inspector's sound section edit sync, repeat and loop. In symbol
edit mode the audio lanes hold the symbol's own sounds.

## Interactive sound (slice 3)

Button sounds: a button symbol's `buttonSounds?: { up?, over?, down? }` (audio asset ids) play
as an instance enters that state, in the editor preview and the exported page (the session diffs
button states and calls the host). Behavior actions `playSound` (`args.assetId`, optional
`args.volume` expression clamped to 0..1), `stopSound` (`args.assetId`) and `stopAllSounds`.
`SessionHost` gains optional `playSound` / `stopSound`; a host without them is silent. The editor
uses services `createSoundPlayer`; the runtime has its own small copy. `stopAllSounds` stops the
sounds scripts and buttons started, not timeline clips. Button and script sounds count as library
uses and ship in exports (`soundAssetIds`, `scriptSoundIds`); validate flags a missing or
non-audio `assetId`.

## Agents (slice 4)

Core builders, DSL fields, describe / validate, MCP tools.
