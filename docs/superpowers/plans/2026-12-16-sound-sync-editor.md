# Plan: sound settings in the editor (roadmap 19, 2/17)

1. Store: `selectedAudioClipId` (transient, travels with the tab), `selectAudioClip`,
   `setAudioClipSound(clipId, { sync, repeat, loop, volume })`; every clip action edits
   `activeAudioClips(s)`: the project's clips, or the edited symbol's own sounds. Removing a track
   frees symbol sounds on it too. Selecting an object clears the clip selection.
2. ui-core: `soundViewModel` / `soundIntents` / `SOUND_SYNC_OPTIONS`; the Timeline VM reads the
   active clips and gives each clip `sync`, `plays` and `selected`.
3. React: pressing a clip selects it (no commit); a badge shows "Event ×3" / "Loop"; the
   Inspector's Sound section (Sync, Loop to the end, Repeat, Volume, Remove sound, Done).
4. Tests: audioSlice cases, `sound.test.ts`, AudioLanes badge test, `e2e/sound-sync.spec.ts`.
