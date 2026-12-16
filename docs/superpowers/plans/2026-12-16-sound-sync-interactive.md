# Plan: button sounds and script sounds (roadmap 19, 3/17)

1. Engine: `SymbolAsset.buttonSounds`; `BehaviorAction` kinds `playSound` / `stopSound` /
   `stopAllSounds`; `SessionHost.playSound?` / `stopSound?`; the session plays a button's state
   sound when an instance enters that state; `scriptSoundIds`; library counts, unused items,
   closures and `soundAssetIds` include button and script sounds.
2. Persistence: sanitizer keeps the new action kinds and args and cleans `buttonSounds`.
3. Players: services `createSoundPlayer` for the editor preview host; runtime `createSoundPlayer`.
4. Editor: Inspector Over / Down sound selects on a button symbol (store `setButtonSound`);
   Behaviors action list gains the three kinds with a sound picker.
5. validate: `behavior-sound-missing`, `dangling-behavior-sound`; `volume` parsed as an expression.
6. Tests: session, soundPlayer, sanitizers, validate, store, library; `e2e/button-sounds.spec.ts`.
