// Notes, tags and timeline markers (roadmap 15 slice 7): store verbs.
import { describe, it, expect, beforeEach } from 'vitest';
import { store } from './store';
import { createProject } from '@savig/engine';

const st = () => store.getState();
const present = () => st().history.present;

beforeEach(() => {
  st().setProject(createProject());
});

describe('notes verbs', () => {
  it('sets object notes and tags on the selection as one undo step each, named', () => {
    st().addVectorShape('rect', { x: 0, y: 0, width: 10, height: 10 });
    const id = st().selectedObjectId!;
    st().setObjectNotes({ notes: 'the hero', tags: ['hero', 'Hero', ' main '] });
    expect(present().objects.find((o) => o.id === id)).toMatchObject({ notes: 'the hero', tags: ['hero', 'main'] });
    expect(st().historyLabels.present).toBe('Set object notes');
    const before = st().history;
    st().setObjectNotes({ notes: 'the hero' }); // no change, no step
    expect(st().history).toBe(before);
    st().setObjectNotes({ tags: [] });
    expect('tags' in present().objects.find((o) => o.id === id)!).toBe(false);
    st().undo();
    expect(present().objects.find((o) => o.id === id)!.tags).toEqual(['hero', 'main']);
  });

  it('sets document and scene notes', () => {
    st().setDocumentNotes({ notes: 'Pitch for the client', tags: ['draft'] });
    expect(present()).toMatchObject({ notes: 'Pitch for the client', tags: ['draft'] });
    st().addScene();
    const sceneId = present().scenes![1].id;
    st().setSceneNotes(sceneId, { notes: 'the chase' });
    expect(present().scenes![1].notes).toBe('the chase');
    expect(present().notes).toBe('Pitch for the client');
  });
});

describe('marker verbs', () => {
  it('adds at the playhead, renames, moves and removes markers on the active timeline', () => {
    st().seek(0.5);
    const id = st().addMarker()!;
    expect(present().markers).toEqual([{ id, time: 0.5, label: 'Marker 1' }]);
    st().updateMarker(id, { label: 'beat', time: 1.25 });
    expect(present().markers).toEqual([{ id, time: 1.25, label: 'beat' }]);
    st().updateMarker(id, { label: '   ' }); // a marker keeps its name
    expect(present().markers![0].label).toBe('beat');
    st().removeMarker(id);
    expect('markers' in present()).toBe(false);
    st().undo();
    expect(present().markers).toHaveLength(1);
  });

  it('puts markers on the selected scene of a multi-scene project', () => {
    st().addScene();
    const second = present().scenes![1].id;
    st().selectScene(second);
    st().addMarker(0, 'cut');
    expect(present().scenes![1].markers).toEqual([expect.objectContaining({ time: 0, label: 'cut' })]);
    expect(present().scenes![0].markers).toBeUndefined();
  });

  it('refuses markers inside a symbol', () => {
    st().addVectorShape('rect', { x: 0, y: 0, width: 10, height: 10 });
    st().createSymbol();
    const symId = present().assets.find((a) => a.kind === 'symbol')!.id;
    st().enterSymbol(symId);
    expect(st().addMarker()).toBeNull();
    expect(present().markers).toBeUndefined();
  });
});
