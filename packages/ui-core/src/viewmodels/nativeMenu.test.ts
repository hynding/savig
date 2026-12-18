import { beforeEach, describe, expect, it, vi } from 'vitest';
import { store } from '@savig/editor-state';
import { COMMANDS } from '../commands/registry';
import type { CommandHost } from '../commands/types';
import { chordToAccelerator, nativeMenuVM, runCommandById, textEditActionFor } from './nativeMenu';

const s = () => store.getState();
beforeEach(() => s().newProject());

describe('chordToAccelerator', () => {
  it('maps chords to Electron accelerators', () => {
    expect(chordToAccelerator({ mod: true, key: 's' })).toBe('CmdOrCtrl+S');
    expect(chordToAccelerator({ mod: true, shift: true, key: 'z' })).toBe('CmdOrCtrl+Shift+Z');
    expect(chordToAccelerator({ mod: true, alt: true, key: 's' })).toBe('CmdOrCtrl+Alt+S');
    expect(chordToAccelerator({ mod: true, keys: [']', '}'] })).toBe('CmdOrCtrl+]');
    expect(chordToAccelerator({ key: 'Delete' })).toBe('Delete');
    expect(chordToAccelerator({ key: 'ArrowLeft', anyMod: true })).toBeUndefined();
    expect(chordToAccelerator({ mod: true, key: '+' })).toBe('CmdOrCtrl+Plus');
  });
});

describe('nativeMenuVM', () => {
  it('lists every visible command exactly once, grouped into menus', () => {
    const menus = nativeMenuVM(s(), { isMac: true });
    expect(menus.map((m) => m.title)).toEqual(['File', 'Edit', 'View', 'Modify', 'Animation', 'Tools', 'Window']);
    const ids = menus.flatMap((m) => m.items).filter((i) => i !== null).map((i) => i!.id);
    const visible = COMMANDS.filter((c) => !c.visible || c.visible()).map((c) => c.id);
    expect([...ids].sort()).toEqual([...visible].sort());
  });

  it('gives Save its accelerator and greys out commands whose `when` fails', () => {
    const items = nativeMenuVM(s(), { isMac: false }).flatMap((m) => m.items).filter((i) => i !== null);
    expect(items.find((i) => i!.id === 'file.save')).toEqual({ id: 'file.save', label: 'Save project', accelerator: 'CmdOrCtrl+S', enabled: true });
    expect(items.find((i) => i!.id === 'arrange.createSymbol')?.enabled).toBe(false); // nothing selected
  });

  it('shows shortcuts the menu does not own in the label instead', () => {
    const items = nativeMenuVM(s(), { isMac: true }).flatMap((m) => m.items).filter((i) => i !== null);
    const select = items.find((i) => i!.id === 'tool.select')!;
    expect(select.accelerator).toBeUndefined();
    expect(select.label).toBe('Select tool (V)');
  });
});

describe('runCommandById', () => {
  it('runs available commands and refuses unavailable or unknown ones', () => {
    const host = { saveProject: vi.fn() } as unknown as CommandHost;
    expect(runCommandById('file.save', s(), host)).toBe(true);
    expect(host.saveProject).toHaveBeenCalledOnce();
    expect(runCommandById('arrange.createSymbol', s(), host)).toBe(false); // nothing selected
    expect(runCommandById('nope', s(), host)).toBe(false);
  });
});

describe('textEditActionFor', () => {
  it('maps the standard editing shortcuts to field actions', () => {
    expect(textEditActionFor('edit.undo')).toBe('undo');
    expect(textEditActionFor('edit.redo')).toBe('redo');
    expect(textEditActionFor('edit.copyObject')).toBe('copy');
    expect(textEditActionFor('edit.pasteKeyframe')).toBe('paste');
    expect(textEditActionFor('file.save')).toBeNull();
    expect(textEditActionFor('tool.select')).toBeNull();
  });
});
