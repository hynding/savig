# Saved commands and the shortcut editor (roadmap 17, item 2)

Flash's History panel could save steps as a command; Animate has a keyboard shortcut editor.
Compared against AniCraft ADR 0097 (macros).

## Saved commands

- Every undo step remembers how to replay it: the palette command that made it (keyboard, menu or
  palette) or the store action and its arguments (tools, Inspector, panels). Steps that replace the
  whole document (agent edits, Open, undo/redo) and actions whose arguments are not plain JSON
  cannot be replayed. The replay info rides beside the history in a WeakMap keyed by the snapshot,
  so undo, redo and jumps need no bookkeeping, and nothing is saved in the document.
- History panel: the ⌘ button turns on step picking. Tick replayable steps (others are disabled),
  name the command, Save.
- Saved commands are commands: they show in the palette and the desktop menu (Commands) and can
  take a shortcut. Running one replays its steps on the current selection, in order, as ONE undo
  step named after the command. Steps that named a specific object act on that object again; most
  steps act on the selection. A command that runs itself stops after four levels.
- The shortcut editor renames and deletes saved commands.

## Shortcut editor

The Keyboard shortcuts sheet (?) is editable:

- Click a shortcut (or "Add") and press the new keys; Escape cancels. A chord another command
  already uses shows a warning naming it, with Use anyway / Cancel (the first command whose
  conditions hold wins, as for built-in shared chords).
- Remove a shortcut, reset one to its default, or Reset all. Changed rows say so.
- A filter box; "All commands" lists commands without shortcuts too.
- Export writes `savig-shortcuts.json`; Import reads one (unknown commands and bad chords are
  dropped).

## Storage

Overrides (`keyBindings`, command id to chord or null) and saved commands are per-user
preferences in local storage (`savig-key-bindings`, `savig-saved-commands`); in the desktop app
that is the app's own storage. They survive opening another document and sync between tabs.
Loading sanitizes both.

## Design

- editor-state: `historyLabels.ts` records `ReplayStep`s (`withHistoryLabel(label, fn, step)`,
  lazy `actionStep`), `userCommandsSlice.ts` holds bindings and saved commands and
  `runReplaySteps` (squashes the replayed commits into one step).
- ui-core: `commands/userCommands.ts` (`commandsFor(state)`: the registry with overrides plus saved
  commands; `findUserCommand`, `runCommand`, `runCommandById`); keymap, palette, native menu and
  toolbar tooltips read it. `viewmodels/shortcutsSheet.ts` gains the editor helpers.
- services: `persistence/userCommands.ts`; React `useUserCommands`.
