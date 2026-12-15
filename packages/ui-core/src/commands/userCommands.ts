// The commands the user actually has (roadmap 17 slice 7, spec 2026-12-15-saved-commands-design):
// the registry with the user's shortcut overrides applied, plus their saved commands. Every
// consumer (keymap, palette, menus, shortcut editor) reads this instead of the raw registry.
import { SAVED_COMMAND_PREFIX, withHistoryLabel, type EditorState, type SavedCommand, type StoredChord } from '@savig/editor-state';
import { COMMANDS } from './registry';
import { chordMatches } from './chord';
import type { Command, CommandContext, CommandHost, KeyChord, KeyEvent } from './types';

/** Saved commands may run other saved commands; this stops a command that runs itself. */
const MAX_REPLAY_DEPTH = 4;
let replayDepth = 0;

function savedCommand(c: SavedCommand): Command {
  return {
    id: `${SAVED_COMMAND_PREFIX}${c.id}`,
    title: c.name,
    category: 'Commands',
    keywords: ['saved command', 'macro', 'replay'],
    preventDefault: true,
    run: (ctx) => runSavedCommand(c, ctx),
  };
}

/** Replay a saved command on the current selection, as one undo step named after it. */
export function runSavedCommand(c: SavedCommand, ctx: CommandContext): boolean {
  if (replayDepth >= MAX_REPLAY_DEPTH) return false;
  const live = ctx.getState ?? (() => ctx.state);
  replayDepth++;
  try {
    return live().runReplaySteps(
      c.steps,
      c.name,
      (id) => {
        runCommandById(id, live(), ctx.host, live);
      },
      { command: `${SAVED_COMMAND_PREFIX}${c.id}` },
    );
  } finally {
    replayDepth--;
  }
}

const cache = new WeakMap<object, WeakMap<object, Command[]>>();

/** Registry commands with the user's shortcuts, then the saved commands. Stable per state inputs. */
export function commandsFor(state: Pick<EditorState, 'keyBindings' | 'savedCommands'>): Command[] {
  const bindings = state.keyBindings ?? {};
  const saved = state.savedCommands ?? [];
  let inner = cache.get(bindings);
  if (!inner) cache.set(bindings, (inner = new WeakMap()));
  const hit = inner.get(saved);
  if (hit) return hit;
  const withChord = (c: Command): Command => {
    if (!(c.id in bindings)) return c;
    const b = bindings[c.id];
    const next: Command = { ...c };
    if (b) next.chord = { ...b };
    else delete next.chord;
    return next;
  };
  const list = [...COMMANDS.map(withChord), ...saved.map(savedCommand).map(withChord)];
  inner.set(saved, list);
  return list;
}

/** The default shortcut of a command (registry), for "reset" and "changed" marks. */
export function defaultChord(id: string): KeyChord | undefined {
  return COMMANDS.find((c) => c.id === id)?.chord;
}

/** The first visible, available command whose (effective) shortcut matches the key. */
export function findUserCommand(state: EditorState, e: KeyEvent): Command | undefined {
  return commandsFor(state).find((c) => (!c.visible || c.visible()) && !!c.chord && chordMatches(c.chord, e) && (!c.when || c.when(state)));
}

/** Run a command by id the way the keyboard does: only if visible and available, naming its undo
 *  step after the command (and recording it for saved commands). Returns whether it ran. */
export function runCommandById(id: string, state: EditorState, host: CommandHost, getState?: () => EditorState): boolean {
  const cmd = commandsFor(state).find((c) => c.id === id && (!c.visible || c.visible()));
  if (!cmd || (cmd.when && !cmd.when(state))) return false;
  runCommand(cmd, { state, host, ...(getState ? { getState } : {}) });
  return true;
}

/** Run a command, naming its undo step and recording it as replayable. */
export function runCommand(cmd: Command, ctx: CommandContext, e?: KeyEvent): void {
  withHistoryLabel(cmd.title, () => cmd.run(ctx, e), { command: cmd.id });
}

/** Chords two commands share, as "a and b" warnings for the shortcut editor. */
export function chordConflicts(state: EditorState, id: string, chord: StoredChord): Command[] {
  const probe: KeyEvent = { key: chord.key, code: /^[a-z]$/i.test(chord.key) ? `Key${chord.key.toUpperCase()}` : chord.key, shiftKey: !!chord.shift, metaKey: !!chord.mod, ctrlKey: false, altKey: !!chord.alt };
  return commandsFor(state).filter((c) => c.id !== id && !!c.chord && (!c.visible || c.visible()) && chordMatches(c.chord, probe));
}
