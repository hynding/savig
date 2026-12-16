// Document tabs (roadmap 18): several documents open at once, each with its own undo history,
// selection, playhead, file and saved state.
import { beforeEach, describe, expect, it } from 'vitest';
import { createProject, createSceneObject } from '@savig/engine';
import { store } from './store';
import { selectAnyDocumentDirty, selectDocumentDirty } from './selectors';

const st = () => store.getState();

beforeEach(() => {
  while (st().documentTabs.length > 1) st().closeDocumentTab(st().documentTabs.at(-1)!.id);
  st().closeDocumentTab(st().activeDocumentId);
});

describe('document tabs', () => {
  it('keeps each document’s history, selection, time and file apart', () => {
    const a = createProject({ name: 'A' });
    st().openDocumentTab(a, {}, { name: 'a.savig' }); // replaces the pristine Untitled
    expect(st().documentTabs).toHaveLength(1);
    st().commit({ ...a, objects: [createSceneObject('x', { id: 'o1', zOrder: 0 })] });
    st().selectObject('o1');
    st().seek(0.5);
    const firstId = st().activeDocumentId;

    st().newDocumentTab();
    expect(st().documentTabs).toHaveLength(2);
    expect(st().history.present.objects).toHaveLength(0);
    expect(st().selectedObjectId).toBeNull();
    expect(st().time).toBe(0);
    expect(st().documentFile).toBeNull();
    expect(selectDocumentDirty(st())).toBe(false);
    expect(selectAnyDocumentDirty(st())).toBe(true); // tab A has an unsaved edit

    st().switchDocumentTab(firstId);
    expect(st().history.present.objects.map((o) => o.id)).toEqual(['o1']);
    expect(st().selectedObjectId).toBe('o1');
    expect(st().time).toBe(0.5);
    expect(st().documentFile?.name).toBe('a.savig');
    st().undo();
    expect(st().history.present.objects).toHaveLength(0);
  });

  it('opens a file beside a document with content, and cycles and closes tabs', () => {
    st().commit({ ...st().history.present, objects: [createSceneObject('x', { id: 'o1', zOrder: 0 })] });
    const first = st().activeDocumentId;
    st().openDocumentTab(createProject({ name: 'B' }), {}, { name: 'b.savig' });
    expect(st().documentTabs).toHaveLength(2);
    expect(st().history.present.meta.name).toBe('B');
    st().cycleDocumentTab(1);
    expect(st().activeDocumentId).toBe(first);
    st().cycleDocumentTab(-1);
    expect(st().history.present.meta.name).toBe('B');
    st().closeDocumentTab(st().activeDocumentId);
    expect(st().documentTabs).toEqual([{ id: first }]);
    expect(st().history.present.objects.map((o) => o.id)).toEqual(['o1']);
    st().closeDocumentTab(first); // the last tab becomes a fresh Untitled
    expect(st().documentTabs).toHaveLength(1);
    expect(st().history.present.objects).toHaveLength(0);
  });

  it('closes a background tab without touching the active one', () => {
    st().newDocumentTab();
    const second = st().activeDocumentId;
    st().newDocumentTab();
    const third = st().activeDocumentId;
    st().closeDocumentTab(second);
    expect(st().documentTabs.map((t) => t.id)).toEqual([st().documentTabs[0].id, third]);
    expect(st().activeDocumentId).toBe(third);
  });

  it('ends edit modes and playback when switching', () => {
    st().newDocumentTab();
    const second = st().activeDocumentId;
    st().newDocumentTab();
    st().setPlaying(true);
    st().switchDocumentTab(second);
    expect(st().playing).toBe(false);
  });
});

describe('copy and paste between tabs', () => {
  it('brings a symbol’s nested symbols and pictures along', () => {
    const p = createProject();
    const img = { id: 'pic', kind: 'image' as const, name: 'pic', mimeType: 'image/png', dataUrl: 'data:image/png;base64,AAAA', width: 2, height: 2 };
    const inner = { id: 'inner', kind: 'symbol' as const, name: 'Inner', objects: [createSceneObject('pic', { id: 'i1', zOrder: 0 })], duration: 1 };
    const outer = { id: 'outer', kind: 'symbol' as const, name: 'Outer', objects: [createSceneObject('inner', { id: 'o1', zOrder: 0 })], duration: 1 };
    st().commit({ ...p, assets: [img, inner, outer] as never, objects: [createSceneObject('outer', { id: 'inst', zOrder: 0 })] });
    st().selectObject('inst');
    st().copySelected();
    st().newDocumentTab();
    st().paste();
    const ids = st().history.present.assets.map((a) => a.id).sort();
    expect(ids).toEqual(['inner', 'outer', 'pic']);
    expect(st().history.present.objects).toHaveLength(1);
  });
});
