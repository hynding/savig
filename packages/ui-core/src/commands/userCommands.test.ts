import { describe, it, expect, beforeEach } from 'vitest';
import { store } from '@savig/editor-state';
import type { Asset, SceneObject } from '@savig/engine';
import { makeKeymapController } from '../controllers/keymap';
import type { KeyEvent, CommandHost } from './types';
import { commandsFor, runCommandById } from './userCommands';
import { chordFromKeyEvent, exportKeyBindings, parseKeyBindings, shortcutConflicts, shortcutsSheetViewModel } from '../viewmodels/shortcutsSheet';
import { commandPaletteViewModel } from '../viewmodels/commandPalette';

const key = (over: Partial<KeyEvent> & { key: string }): KeyEvent => ({ code: '', shiftKey: false, metaKey: false, ctrlKey: false, altKey: false, ...over });

const makeStubHost = () => {
  const calls: string[] = [];
  const host: CommandHost = {
    newProject: () => calls.push('newProject'),
    openProject: () => calls.push('openProject'),
    saveProject: () => calls.push('saveProject'),
    saveProjectAs: () => calls.push('saveProjectAs'),
    exportProject: () => calls.push('exportProject'),
    exportSvg: () => calls.push('exportSvg'),
    exportAnimatedSvg: () => calls.push('exportAnimatedSvg'), exportCssSvg: () => {}, exportLottie: () => {},
    openPalette: () => calls.push('openPalette'),
    openShortcuts: () => calls.push('openShortcuts'),
    openAbout: () => calls.push('openAbout'),
    openTemplates: () => calls.push('openTemplates'),
    openExportVideo: () => calls.push('openExportVideo'),
    openGettingStarted: () => calls.push('openGettingStarted'),
    closeOverlay: () => calls.push('closeOverlay'),
    saveToCloud: () => calls.push('saveToCloud'),
    openCloudProjects: () => calls.push('openCloudProjects'),
    openCloudAccount: () => calls.push('openCloudAccount'),
  };
  return { host, calls };
};


const obj = (id: string): SceneObject => ({ id, name: id, assetId: 'v', zOrder: 0, base: { x: 0, y: 0, scaleX: 1, scaleY: 1, rotation: 0, opacity: 1 }, tracks: {} } as SceneObject);

beforeEach(() => {
  store.setState({ keyBindings: {}, savedCommands: [] });
  store.getState().newProject();
  const v = { id: 'v', kind: 'vector', name: 'V', shapeType: 'rect', style: { fill: '#f00', stroke: 'none', strokeWidth: 0 } } as Asset;
  store.getState().commit({ ...store.getState().history.present, assets: [v], objects: [obj('a')] });
});

describe('user commands (roadmap 17 slice 7)', () => {
  it('overrides move a shortcut in the keymap, palette and sheet', () => {
    const { host } = makeStubHost();
    const k = makeKeymapController(store, host);
    store.getState().selectObject('a');
    store.getState().setKeyBinding('edit.duplicate', { mod: true, key: 'j' });
    expect(k.handleKey(key({ key: 'd', metaKey: true }))).toBe(false);
    expect(store.getState().history.present.objects).toHaveLength(1);
    expect(k.handleKey(key({ key: 'j', metaKey: true }))).toBe(true);
    expect(store.getState().history.present.objects).toHaveLength(2);
    const dup = commandPaletteViewModel(store.getState(), 'duplicate', true).find((r) => r.id === 'edit.duplicate');
    expect(dup?.shortcutLabel).toBe('⌘J');
    const edit = shortcutsSheetViewModel(true, store.getState()).find((g) => g.category === 'Edit')!;
    expect(edit.items.find((i) => i.id === 'edit.duplicate')).toMatchObject({ shortcutLabel: '⌘J', changed: true });
    store.getState().setKeyBinding('edit.duplicate', null);
    expect(commandsFor(store.getState()).find((c) => c.id === 'edit.duplicate')?.chord).toBeUndefined();
  });

  it('saved commands appear as commands, take a shortcut and replay as one step', () => {
    const { host } = makeStubHost();
    store.getState().setSavedCommands([{ id: 'twice', name: 'Duplicate twice', steps: [{ command: 'edit.duplicate' }, { command: 'edit.duplicate' }] }]);
    store.getState().setKeyBinding('saved.twice', { key: 'F9' });
    store.getState().selectObject('a');
    const before = store.getState().history.past.length;
    const k = makeKeymapController(store, host);
    expect(k.handleKey(key({ key: 'F9' }))).toBe(true);
    expect(store.getState().history.present.objects.length).toBe(3);
    expect(store.getState().history.past.length).toBe(before + 1);
    expect(store.getState().historyLabels.present).toBe('Duplicate twice');
    expect(commandPaletteViewModel(store.getState(), 'twice', false)[0]).toMatchObject({ id: 'saved.twice', category: 'Commands', shortcutLabel: 'F9' });
    // A saved command that runs itself stops instead of looping.
    store.getState().setSavedCommands([{ id: 'loop', name: 'Loop', steps: [{ command: 'saved.loop' }, { command: 'edit.duplicate' }] }]);
    expect(runCommandById('saved.loop', store.getState(), host, store.getState)).toBe(true);
  });

  it('records chords from key presses, finds conflicts, round-trips files', () => {
    expect(chordFromKeyEvent(key({ key: 'Shift', shiftKey: true }))).toBeNull();
    expect(chordFromKeyEvent(key({ key: 'K', shiftKey: true, ctrlKey: true, code: 'KeyK' }))).toEqual({ key: 'k', mod: true, shift: true });
    expect(chordFromKeyEvent(key({ key: 'ç', altKey: true, metaKey: true, code: 'KeyC' }))).toEqual({ key: 'c', mod: true, alt: true });
    expect(shortcutConflicts(store.getState(), 'edit.find', { mod: true, key: 'd' })).toContain('Duplicate');
    store.getState().setKeyBinding('edit.duplicate', { mod: true, key: 'j' });
    const file = exportKeyBindings(store.getState());
    expect(parseKeyBindings(file)).toEqual({ 'edit.duplicate': { mod: true, key: 'j' } });
    expect(parseKeyBindings('{"bindings":{"nope":null,"edit.undo":{"key":7},"edit.redo":null}}')).toEqual({ 'edit.redo': null });
    expect(parseKeyBindings('not json')).toBeNull();
  });
});
