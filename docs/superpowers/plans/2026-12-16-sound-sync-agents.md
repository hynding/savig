# Plan: sound sync for agents (roadmap 19, 4/17)

1. core `sound.ts`: `setClipSound` (timeline or symbol clip), `addSymbolSound`,
   `removeSymbolSound`, `setButtonSound`, `withSound`; `addAudioClip` takes sync / repeat / loop.
2. DSL: `ShortAudioClip.sync/repeat/loop`; `ShortSymbol.sounds` and `buttonSounds`; round trip.
3. describe: a sync/repeats line, "Symbol sounds" and "Button sounds" lines.
4. validate: `audio-sync`, `audio-repeat`, `audio-stop-unmatched` (also inside symbols),
   `dangling-button-sound`.
5. MCP: `add_audio_clip` / `set_audio_clip` gain sync / repeat / loop (set_audio_clip also reaches
   symbol sounds); `add_symbol_sound`, `remove_symbol_sound`, `set_button_sound`; `add_behavior`
   documents playSound / stopSound / stopAllSounds. README tool list.
6. Tests: `core/src/sound.test.ts`, `mcp/src/soundTools.test.ts`; schemas regenerated.
