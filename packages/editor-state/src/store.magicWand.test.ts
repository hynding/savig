// Roadmap 18: Magic Wand in the store.
import { describe, it, expect, beforeEach } from 'vitest';
import { store } from './store';
import { createProject, createSceneObject, wandRegion } from '@savig/engine';

const st = () => store.getState();
const img = { id: 'img', kind: 'image' as const, name: 'Pic', mimeType: 'image/png' as const, dataUrl: 'data:,', width: 4, height: 4 };
const raster = { width: 4, height: 4, data: new Uint8Array(64).fill(255) };

beforeEach(() => {
  st().setProject({ ...createProject(), assets: [img], objects: [createSceneObject('img', { id: 'p' })] });
  st().setWandFill('picture');
});

describe('magicWand', () => {
  it('adds a selected cutout in one undo step', () => {
    st().magicWand('p', wandRegion(raster, 1, 1));
    const objs = st().history.present.objects;
    expect(objs).toHaveLength(2);
    expect(st().selectedObjectId).toBe(objs[1].id);
    st().undo();
    expect(st().history.present.objects).toHaveLength(1);
  });
  it('options clamp; a bad target is a toast', () => {
    st().setWandTolerance(250);
    expect(st().wandTolerance).toBe(100);
    st().setLassoMode('wand');
    expect(st().lassoMode).toBe('wand');
    st().magicWand('p', null);
    expect(st().toasts[0]?.message).toMatch(/Nothing to cut out/);
  });
});
