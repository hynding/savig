import { describe, expect, it } from 'vitest';
import { createUserCommandsStore, parseKeyBindingsStore, parseSavedCommands } from './userCommands';

describe('user commands storage (roadmap 17 slice 7)', () => {
  it('round-trips through storage and drops malformed entries', () => {
    const mem = new Map<string, string>();
    const store = createUserCommandsStore({ getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => void mem.set(k, v) });
    expect(store.load()).toEqual({ keyBindings: {}, savedCommands: [] });
    store.saveKeyBindings({ 'edit.undo': { mod: true, key: 'u' }, 'tool.rect': null });
    store.saveSavedCommands([{ id: 'c', name: 'C', steps: [{ action: 'nudgeSelected', args: [1, 0] }] }]);
    expect(store.load()).toEqual({
      keyBindings: { 'edit.undo': { mod: true, key: 'u' }, 'tool.rect': null },
      savedCommands: [{ id: 'c', name: 'C', steps: [{ action: 'nudgeSelected', args: [1, 0] }] }],
    });
    expect(parseKeyBindingsStore('{"bindings":{"a":{"key":""},"b":{"key":"x","mod":"yes"},"c":{"key":"x","shift":true}}}')).toEqual({ c: { key: 'x', shift: true } });
    expect(parseSavedCommands('{"commands":[{"id":"x","name":" ","steps":[{"command":"a"}]},{"id":"y","name":"Y","steps":[{"action":"__proto__.x","args":[]}]},{"id":"z","name":"Z","steps":[{"command":"edit.undo"}]}]}')).toEqual([
      { id: 'z', name: 'Z', steps: [{ command: 'edit.undo' }] },
    ]);
    const broken = createUserCommandsStore({ getItem: () => { throw new Error('blocked'); }, setItem: () => { throw new Error('full'); } });
    expect(broken.load()).toEqual({ keyBindings: {}, savedCommands: [] });
    expect(broken.saveKeyBindings({})).toBe(false);
  });
});
