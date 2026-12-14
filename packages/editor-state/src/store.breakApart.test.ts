import { describe, it, expect, beforeEach } from 'vitest';
import { store } from './store';
import { textOutlineKey } from '@savig/interaction';

beforeEach(() => store.getState().newProject());

const project = () => store.getState().history.present;
const objects = () => project().objects;
const square: [number, number, number, number] = [0, 0, 20, 20];

function rect(x: number): string {
  store.getState().addVectorShape('rect', { x, y: square[1], width: square[2], height: square[3] });
  return store.getState().selectedObjectId!;
}

describe('break apart / distribute to layers (editor)', () => {
  it('splits a text into letters as one labelled undo step', () => {
    store.getState().addTextObject(50, 50);
    store.getState().setTextAssetFields({ content: 'Hey' });
    store.getState().breakApartSelected();
    expect(objects().map((o) => o.name)).toEqual(['H', 'e', 'y']);
    expect(store.getState().selectedObjectIds).toHaveLength(3);
    expect(store.getState().historyLabels.present).toBe('Break apart');
    store.getState().undo();
    expect(objects()).toHaveLength(1);
  });

  it('outlines a letter with host-measured outlines, and skips it without them', () => {
    store.getState().addTextObject(50, 50);
    store.getState().setTextAssetFields({ content: 'A' });
    const a = project().assets.find((x) => x.kind === 'text');
    if (a?.kind !== 'text') throw new Error('text');
    store.getState().breakApartSelected();
    expect(store.getState().toasts.some((t) => /outline isn't available/.test(t.message))).toBe(true);
    expect(project().assets.some((x) => x.kind === 'vector')).toBe(false);
    const key = textOutlineKey({ content: 'A', fontSize: a.fontSize, fontFamily: a.fontFamily, textAnchor: a.textAnchor });
    const tri = { closed: true, nodes: [{ anchor: { x: 0, y: 20 } }, { anchor: { x: 10, y: 0 } }, { anchor: { x: 20, y: 20 } }] };
    store.getState().breakApartSelected({ [key]: [{ path: tri, rings: [] }] });
    const obj = objects()[0];
    const shape = project().assets.find((x) => x.id === obj.assetId);
    expect(shape?.kind).toBe('vector');
  });

  it('turns a symbol instance into a group and distributes its parts', () => {
    const a = rect(0);
    const b = rect(50);
    store.getState().selectObjects([a, b]);
    store.getState().createSymbol();
    const inst = store.getState().selectedObjectId!;
    store.getState().breakApartSelected();
    expect(objects().find((o) => o.id === inst)?.isGroup).toBe(true);
    store.getState().distributeSelectedToLayers();
    expect(objects().every((o) => !o.parentId)).toBe(true);
    expect(objects()).toHaveLength(2);
    expect(store.getState().historyLabels.present).toBe('Distribute to layers');
  });

  it('explains when there is nothing to do', () => {
    rect(0);
    store.getState().breakApartSelected();
    expect(store.getState().toasts.some((t) => /already a shape/.test(t.message))).toBe(true);
    store.getState().selectObjects([]);
    store.getState().distributeSelectedToLayers();
    expect(store.getState().toasts.some((t) => /Select the objects/.test(t.message))).toBe(true);
  });
});
