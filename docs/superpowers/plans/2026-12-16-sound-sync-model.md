# Plan: sound sync model and players (roadmap 19, 1/17)

1. Engine: `AudioClip.sync/repeat/loop`, `SymbolAsset.audioClips`; `soundClip.ts` (lengths, timeline
   end) and `soundSync.ts` (`expandAudioClips`, `soundAssetIds`); `instanceChildTime` extracted from
   `flattenInstances`; duration and scene duration count repeats; library counts, unused items and
   closures include symbol sounds.
2. Players: editor transport, offline mix, runtime and bundle / embedded-audio collection use the
   expansion; the audio engine skips event clips that started before the play position.
3. Persistence: FORMAT 13.11.0, a migration stamp step, sanitizer for the new fields.
4. Tests: `soundSync.test.ts`, sanitizer and audio-engine cases; format strings moved up.
