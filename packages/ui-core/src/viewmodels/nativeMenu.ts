// The desktop app's native menu bar, derived from the command registry (Roadmap 14 slice 5). One
// source of truth: every palette command appears in a menu with its shortcut and greys out exactly
// when the palette would. Framework- and Electron-neutral: the main process turns this plain data
// into a Menu, and clicks come back as command ids for `runCommandById`.
import type { EditorState } from '@savig/editor-state';
import { withHistoryLabel } from '@savig/editor-state';
import { COMMANDS } from '../commands/registry';
import { formatChord } from '../commands/chord';
import type { Command, CommandCategory, CommandHost, KeyChord } from '../commands/types';

export interface NativeMenuItem {
  id: string;
  label: string;
  /** Electron accelerator, e.g. 'CmdOrCtrl+Shift+Z'. Only for shortcuts the page itself claims
   *  (preventDefault), so a key never runs twice: the page sees it first and the menu only
   *  catches it when the page let it through. */
  accelerator?: string;
  enabled: boolean;
}

export interface NativeMenuSection {
  title: string;
  /** Items in order; null = a separator between category groups. */
  items: Array<NativeMenuItem | null>;
}

/** Top-level menus and the registry categories each one gathers, in menu-bar order. */
const SECTIONS: Array<{ title: string; categories: CommandCategory[] }> = [
  { title: 'File', categories: ['File'] },
  { title: 'Edit', categories: ['Edit'] },
  { title: 'View', categories: ['View'] },
  { title: 'Modify', categories: ['Arrange', 'Symbols', 'Boolean', 'Path', 'Effects'] },
  { title: 'Animation', categories: ['Animation', 'Scenes'] },
  { title: 'Tools', categories: ['Tools'] },
];

const ACCELERATOR_KEYS: Record<string, string> = {
  ' ': 'Space',
  ArrowLeft: 'Left',
  ArrowRight: 'Right',
  ArrowUp: 'Up',
  ArrowDown: 'Down',
  Escape: 'Esc',
  Delete: 'Delete',
  Backspace: 'Backspace',
  Enter: 'Enter',
  Tab: 'Tab',
  '+': 'Plus',
};

/** Electron accelerator for a chord, or undefined when it has none worth registering. */
export function chordToAccelerator(chord: KeyChord): string | undefined {
  if (chord.anyMod) return undefined;
  const key = chord.key ?? chord.keys?.[0];
  if (!key) return undefined;
  const k = ACCELERATOR_KEYS[key] ?? (key.length === 1 ? key.toUpperCase() : /^F\d{1,2}$/.test(key) ? key : undefined);
  if (!k) return undefined;
  const mods = [chord.mod && 'CmdOrCtrl', chord.alt && 'Alt', chord.shift && 'Shift'].filter(Boolean);
  return [...mods, k].join('+');
}

function menuItem(cmd: Command, state: EditorState, isMac: boolean): NativeMenuItem {
  const enabled = !cmd.when || cmd.when(state);
  const accelerator = cmd.chord && cmd.preventDefault ? chordToAccelerator(cmd.chord) : undefined;
  // Shortcuts the menu can't own (tool letters, Space) still show, in the label.
  const label = !accelerator && cmd.chord ? `${cmd.title} (${formatChord(cmd.chord, isMac)})` : cmd.title;
  return { id: cmd.id, label, ...(accelerator ? { accelerator } : {}), enabled };
}

export function nativeMenuVM(state: EditorState, opts: { isMac: boolean }): NativeMenuSection[] {
  const visible = COMMANDS.filter((c) => !c.visible || c.visible());
  return SECTIONS.map(({ title, categories }) => {
    const items: Array<NativeMenuItem | null> = [];
    for (const category of categories) {
      const group = visible.filter((c) => c.category === category);
      if (group.length === 0) continue;
      if (items.length > 0) items.push(null);
      items.push(...group.map((c) => menuItem(c, state, opts.isMac)));
    }
    return { title, items };
  }).filter((s) => s.items.length > 0);
}

/** Run a command by id the way the keyboard does: only if visible and available, naming its undo
 *  step after the command. Returns whether it ran. */
export function runCommandById(id: string, state: EditorState, host: CommandHost): boolean {
  const cmd = COMMANDS.find((c) => c.id === id && (!c.visible || c.visible()));
  if (!cmd || (cmd.when && !cmd.when(state))) return false;
  withHistoryLabel(cmd.title, () => cmd.run({ state, host }));
  return true;
}

/** When a text field has focus, menu items bound to the standard editing shortcuts should act on
 *  the field (its own undo and clipboard), not the document. Returns the field action for a
 *  command whose shortcut is one of those, else null. */
export function textEditActionFor(id: string): 'undo' | 'redo' | 'copy' | 'cut' | 'paste' | 'selectAll' | null {
  const chord = COMMANDS.find((c) => c.id === id)?.chord;
  if (!chord?.mod || chord.alt) return null;
  const key = (chord.key ?? chord.keys?.[0] ?? '').toLowerCase();
  if (key === 'z') return chord.shift ? 'redo' : 'undo';
  if (chord.shift) return null;
  return ({ c: 'copy', x: 'cut', v: 'paste', a: 'selectAll' } as const)[key as 'c' | 'x' | 'v' | 'a'] ?? null;
}
