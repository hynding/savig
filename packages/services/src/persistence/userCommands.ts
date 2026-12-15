// The user's keyboard shortcut overrides and saved commands (roadmap 17 slice 7), kept in local
// storage so they follow the user across documents (in the desktop app, the app's own storage).
// Like the preset library it must never break the editor: missing, full or blocked storage
// degrades to defaults; malformed entries are dropped on load.
export const KEY_BINDINGS_KEY = 'savig-key-bindings';
export const SAVED_COMMANDS_KEY = 'savig-saved-commands';

export interface StoredChordShape {
  mod?: boolean;
  shift?: boolean;
  alt?: boolean;
  key: string;
}
export type ReplayStepShape = { command: string } | { action: string; args: unknown[] };
export interface SavedCommandShape {
  id: string;
  name: string;
  steps: ReplayStepShape[];
}

const MAX_COMMANDS = 500;
const MAX_STEPS = 200;

function chordOf(v: unknown): StoredChordShape | null | undefined {
  if (v === null) return null;
  if (!v || typeof v !== 'object') return undefined;
  const c = v as Record<string, unknown>;
  if (typeof c.key !== 'string' || !c.key || c.key.length > 24) return undefined;
  if (!['mod', 'shift', 'alt'].every((k) => c[k] === undefined || typeof c[k] === 'boolean')) return undefined;
  return { key: c.key, ...(c.mod ? { mod: true } : {}), ...(c.shift ? { shift: true } : {}), ...(c.alt ? { alt: true } : {}) };
}

export function parseKeyBindingsStore(text: string | null): Record<string, StoredChordShape | null> {
  if (!text) return {};
  try {
    const raw = JSON.parse(text) as { bindings?: unknown };
    const b = raw && typeof raw === 'object' ? raw.bindings : undefined;
    if (!b || typeof b !== 'object' || Array.isArray(b)) return {};
    const out: Record<string, StoredChordShape | null> = {};
    for (const [id, v] of Object.entries(b as Record<string, unknown>)) {
      if (id.length > 200) continue;
      const c = chordOf(v);
      if (c !== undefined) out[id] = c;
    }
    return out;
  } catch {
    return {};
  }
}

function stepOf(v: unknown): ReplayStepShape | null {
  if (!v || typeof v !== 'object') return null;
  const s = v as Record<string, unknown>;
  if (typeof s.command === 'string' && s.command) return { command: s.command };
  if (typeof s.action === 'string' && /^[A-Za-z_][A-Za-z0-9_]*$/.test(s.action) && Array.isArray(s.args)) return { action: s.action, args: s.args };
  return null;
}

export function parseSavedCommands(text: string | null): SavedCommandShape[] {
  if (!text) return [];
  try {
    const raw = JSON.parse(text) as { commands?: unknown };
    const list = raw && typeof raw === 'object' && Array.isArray(raw.commands) ? raw.commands : [];
    const seen = new Set<string>();
    const out: SavedCommandShape[] = [];
    for (const c of list.slice(0, MAX_COMMANDS)) {
      if (!c || typeof c !== 'object') continue;
      const r = c as Record<string, unknown>;
      if (typeof r.id !== 'string' || !r.id || seen.has(r.id) || typeof r.name !== 'string' || !r.name.trim() || !Array.isArray(r.steps)) continue;
      const steps = r.steps.slice(0, MAX_STEPS).map(stepOf);
      if (steps.length === 0 || steps.some((s) => !s)) continue;
      seen.add(r.id);
      out.push({ id: r.id, name: r.name.trim().slice(0, 200), steps: steps as ReplayStepShape[] });
    }
    return out;
  } catch {
    return [];
  }
}

export interface UserCommandsStore {
  load(): { keyBindings: Record<string, StoredChordShape | null>; savedCommands: SavedCommandShape[] };
  /** False when the browser refused the write. */
  saveKeyBindings(b: Record<string, StoredChordShape | null>): boolean;
  saveSavedCommands(list: readonly SavedCommandShape[]): boolean;
}

export function createUserCommandsStore(storage: Pick<Storage, 'getItem' | 'setItem'> | null = typeof localStorage === 'undefined' ? null : localStorage): UserCommandsStore {
  const read = (k: string) => {
    try {
      return storage?.getItem(k) ?? null;
    } catch {
      return null;
    }
  };
  const write = (k: string, v: unknown) => {
    try {
      if (!storage) return false;
      storage.setItem(k, JSON.stringify(v));
      return true;
    } catch {
      return false;
    }
  };
  return {
    load: () => ({ keyBindings: parseKeyBindingsStore(read(KEY_BINDINGS_KEY)), savedCommands: parseSavedCommands(read(SAVED_COMMANDS_KEY)) }),
    saveKeyBindings: (b) => write(KEY_BINDINGS_KEY, { version: 1, bindings: b }),
    saveSavedCommands: (list) => write(SAVED_COMMANDS_KEY, { version: 1, commands: list }),
  };
}
