// Keyboard shortcuts sheet and editor (roadmap 17 slice 7 made it editable). Lists every command
// with its effective shortcut (the user's override, else the registry default), grouped by
// category in a fixed order; saved commands come last. Editing records a key press, warns about
// commands already using it, resets one or all, and exports/imports the overrides as JSON.
import type { EditorState, StoredChord } from '@savig/editor-state';
import type { CommandCategory, KeyChord, KeyEvent } from '../commands/types';
import { COMMANDS } from '../commands/registry';
import { formatChord } from '../commands/chord';
import { chordConflicts, commandsFor, defaultChord } from '../commands/userCommands';

export interface ShortcutRow {
  id: string;
  title: string;
  /** '' when the command has no shortcut. */
  shortcutLabel: string;
  /** The user changed it from the default. */
  changed: boolean;
}
export interface ShortcutGroup {
  category: CommandCategory;
  items: ShortcutRow[];
}

const CATEGORY_ORDER: CommandCategory[] = [
  'Tools',
  'Edit',
  'Arrange',
  'Boolean',
  'Path',
  'Shape',
  'Effects',
  'Animation',
  'Symbols',
  'Scenes',
  'View',
  'Window',
  'File',
  'Commands',
];

type Bindings = Pick<EditorState, 'keyBindings' | 'savedCommands'>;
const NO_USER: Bindings = { keyBindings: {}, savedCommands: [] };

/** The shortcuts sheet: with `all`, every command (shortcut or not) and a filter; otherwise only
 *  commands that have a shortcut. Empty groups are omitted. */
export function shortcutsSheetViewModel(isMac: boolean, state: Bindings = NO_USER, opts: { all?: boolean; filter?: string } = {}): ShortcutGroup[] {
  const needle = (opts.filter ?? '').trim().toLowerCase();
  const list = commandsFor(state).filter((c) => !c.visible || c.visible());
  return CATEGORY_ORDER.map((category) => ({
    category,
    items: list
      .filter((c) => c.category === category && (opts.all || !!c.chord || category === 'Commands'))
      .filter((c) => !needle || c.title.toLowerCase().includes(needle) || (c.chord ? formatChord(c.chord, isMac).toLowerCase().includes(needle) : false))
      .map((c) => ({
        id: c.id,
        title: c.title,
        shortcutLabel: c.chord ? formatChord(c.chord, isMac) : '',
        changed: c.id in (state.keyBindings ?? {}),
      })),
  })).filter((g) => g.items.length > 0);
}

const MODIFIER_KEYS = new Set(['Shift', 'Control', 'Meta', 'Alt', 'AltGraph', 'CapsLock', 'Fn', 'OS', 'Hyper', 'Super']);

/** The chord a key press records in the editor, or null while only modifiers are down. Letters are
 *  stored lower-case; Alt-composed letters are read from the physical key. */
export function chordFromKeyEvent(e: KeyEvent): StoredChord | null {
  if (MODIFIER_KEYS.has(e.key) || e.key === 'Dead' || e.key === 'Unidentified') return null;
  let key = e.key;
  if (/^Key[A-Z]$/.test(e.code) && (e.altKey || key.length !== 1)) key = e.code.slice(3);
  if (key.length === 1) key = key.toLowerCase();
  const chord: StoredChord = { key };
  if (e.metaKey || e.ctrlKey) chord.mod = true;
  if (e.shiftKey) chord.shift = true;
  if (e.altKey) chord.alt = true;
  return chord;
}

/** Who already uses `chord` (besides `id`): command titles. */
export function shortcutConflicts(state: EditorState, id: string, chord: StoredChord): string[] {
  return chordConflicts(state, id, chord).map((c) => c.title);
}

export const KEY_BINDINGS_FILE_VERSION = 1;

/** The user's overrides as a JSON file body. */
export function exportKeyBindings(state: Bindings): string {
  return JSON.stringify({ savig: 'keyboard-shortcuts', version: KEY_BINDINGS_FILE_VERSION, bindings: state.keyBindings ?? {} }, null, 2);
}

function isStoredChord(v: unknown): v is StoredChord {
  if (!v || typeof v !== 'object') return false;
  const c = v as Record<string, unknown>;
  return typeof c.key === 'string' && c.key.length > 0 && c.key.length <= 24 && ['mod', 'shift', 'alt'].every((k) => c[k] === undefined || typeof c[k] === 'boolean');
}

/** Overrides from an exported file: unknown command ids and malformed chords are dropped (saved
 *  command ids are kept, since they may be saved later from this machine's library). */
export function parseKeyBindings(text: string): Record<string, StoredChord | null> | null {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return null;
  }
  const b = raw && typeof raw === 'object' ? (raw as { bindings?: unknown }).bindings : undefined;
  if (!b || typeof b !== 'object' || Array.isArray(b)) return null;
  const known = new Set(COMMANDS.map((c) => c.id));
  const out: Record<string, StoredChord | null> = {};
  for (const [id, v] of Object.entries(b as Record<string, unknown>)) {
    if (!known.has(id) && !id.startsWith('saved.')) continue;
    if (v === null) out[id] = null;
    else if (isStoredChord(v)) out[id] = { key: v.key, ...(v.mod ? { mod: true } : {}), ...(v.shift ? { shift: true } : {}), ...(v.alt ? { alt: true } : {}) };
  }
  return out;
}

/** The registry default shown beside a changed shortcut ("default ⌘G"). */
export function defaultShortcutLabel(id: string, isMac: boolean): string {
  const c: KeyChord | undefined = defaultChord(id);
  return c ? formatChord(c, isMac) : 'none';
}
