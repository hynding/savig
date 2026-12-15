import { describe, it, expect, beforeEach } from 'vitest';
import { store } from '../store';
import { historyStepOf, withHistoryLabel } from '../historyLabels';
import { sampleObject, type Asset, type SceneObject, type VectorAsset } from '@savig/engine';

const vec = (id: string): VectorAsset => ({ id, kind: 'vector', name: id, shapeType: 'rect', style: { fill: '#ff0000', stroke: 'none', strokeWidth: 0 } });
const obj = (id: string, assetId: string): SceneObject => ({
  id, name: id, assetId, zOrder: 0, base: { x: 0, y: 0, scaleX: 1, scaleY: 1, rotation: 0, opacity: 1 }, tracks: {},
} as SceneObject);
const present = () => store.getState().history.present;
const x = (id: string) => sampleObject(present().objects.find((o) => o.id === id)!, 0).x;
const fill = (id: string) => present().objects.find((o) => o.id === id)!.colorTracks?.fill?.[0]?.value ?? '#ff0000';

beforeEach(() => {
  store.setState({ keyBindings: {}, savedCommands: [], autoKey: true });
  store.getState().newProject();
  store.getState().commit({ ...present(), assets: [vec('va'), vec('vb')] as Asset[], objects: [obj('a', 'va'), obj('b', 'vb')] });
});

describe('saved commands (roadmap 17 slice 7)', () => {
  it('records action steps, saves them and replays on another selection as one undo step', () => {
    const s = store.getState();
    s.selectObject('a');
    s.nudgeSelected(5, 0);
    s.setVectorColor('fill', '#00ff00');
    expect(historyStepOf(present())).toEqual({ action: 'setVectorColor', args: ['fill', '#00ff00'] });
    const h = store.getState().history;
    const id = s.saveHistoryStepsAsCommand('Nudge and paint', [h.past.length - 1, h.past.length]);
    expect(id).toBeTruthy();
    const saved = store.getState().savedCommands[0];
    expect(saved).toMatchObject({ name: 'Nudge and paint', steps: [{ action: 'nudgeSelected', args: [5, 0] }, { action: 'setVectorColor', args: ['fill', '#00ff00'] }] });

    store.getState().selectObject('b');
    const before = store.getState().history.past.length;
    expect(store.getState().runReplaySteps(saved.steps, saved.name, () => {}, { command: `saved.${id}` })).toBe(true);
    expect(x('b')).toBe(5);
    expect(fill('b')).toBe('#00ff00');
    expect(store.getState().history.past.length).toBe(before + 1);
    expect(store.getState().historyLabels.present).toBe('Nudge and paint');
    store.getState().undo();
    expect(x('b')).toBe(0);
    expect(fill('b')).toBe('#ff0000');
  });

  it('command steps replay through the runner; whole-document edits are not replayable', () => {
    const s = store.getState();
    s.selectObject('a');
    withHistoryLabel('Duplicate', () => store.getState().duplicateSelected(), { command: 'edit.duplicate' });
    expect(historyStepOf(present())).toEqual({ command: 'edit.duplicate' });
    s.commit({ ...present() });
    expect(historyStepOf(present())).toBeUndefined();
    const ran: string[] = [];
    store.getState().runReplaySteps([{ command: 'edit.duplicate' }], 'Dup', (cid) => ran.push(cid));
    expect(ran).toEqual(['edit.duplicate']);
    const n = store.getState().history.past.length;
    expect(store.getState().saveHistoryStepsAsCommand('Bad', [n])).toBeNull();
  });

  it('key bindings: set, reset one, reset all; deleting a saved command drops its binding', () => {
    const s = store.getState();
    s.setKeyBinding('edit.duplicate', { mod: true, key: 'j' });
    s.setKeyBinding('edit.undo', null);
    expect(store.getState().keyBindings).toEqual({ 'edit.duplicate': { mod: true, key: 'j' }, 'edit.undo': null });
    s.resetKeyBinding('edit.undo');
    expect(Object.keys(store.getState().keyBindings)).toEqual(['edit.duplicate']);
    s.setSavedCommands([{ id: 'c1', name: 'C', steps: [{ command: 'edit.duplicate' }] }]);
    s.setKeyBinding('saved.c1', { key: 'F9' });
    s.renameSavedCommand('c1', ' Clone ');
    expect(store.getState().savedCommands[0].name).toBe('Clone');
    s.deleteSavedCommand('c1');
    expect(store.getState().savedCommands).toEqual([]);
    expect('saved.c1' in store.getState().keyBindings).toBe(false);
    s.resetAllKeyBindings();
    expect(store.getState().keyBindings).toEqual({});
  });
});
