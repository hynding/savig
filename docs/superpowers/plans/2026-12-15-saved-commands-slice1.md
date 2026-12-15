# Saved commands and shortcut editor (roadmap 17, 7/17)

Spec: `../specs/2026-12-15-saved-commands-design.md`.

1. editor-state: replay steps in `historyLabels.ts` (+ `commit` records them); `userCommandsSlice`
   (bindings, saved commands, `saveHistoryStepsAsCommand`, `runReplaySteps`). Tests.
2. ui-core: `commands/userCommands.ts`; keymap, palette, native menu, shortcut labels use it;
   `Commands` category; History VM `replayable`; shortcuts sheet VM editor helpers. Tests.
3. services `persistence/userCommands.ts` + React `useUserCommands`. Tests.
4. React: History panel step picking + Save; editable Keyboard shortcuts sheet. E2E
   `e2e/saved-commands.spec.ts`.
