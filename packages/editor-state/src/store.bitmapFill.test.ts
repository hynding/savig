// Roadmap 18: bitmap fills in the store.
import { describe, it, expect, beforeEach } from 'vitest';
import { store } from './store';
import { createProject, createSceneObject, createVectorAsset } from '@savig/engine';
import type { Project } from '@savig/engine';

const st = () => store.getState();
const img = { id: 'img', kind: 'image' as const, name: 'Pic', mimeType: 'image/png' as const, dataUrl: 'data:image/png;base64,AA==', width: 4, height: 4 };
const img2 = { ...img, id: 'img2', name: 'Pic 2' };
const style = { fill: '#f00', stroke: 'none', strokeWidth: 0 };

beforeEach(() => {
  const p: Project = {
    ...createProject(),
    assets: [img, img2, createVectorAsset('rect', { id: 'va', style }), createVectorAsset('rect', { id: 'vb', style })],
    objects: [createSceneObject('va', { id: 'a' }), createSceneObject('vb', { id: 'b' })],
  };
  st().setProject(p);
});
const fillOf = (id: string) => {
  const a = st().history.present.assets.find((x) => x.id === id)!;
  return a.kind === 'vector' ? a.style.fillBitmap : undefined;
};

describe('setBitmapFill', () => {
  it('fills every selected shape in one undo step and patches the fill', () => {
    st().selectObjects(['a', 'b']);
    st().setBitmapFill({ imageId: 'img' });
    expect(fillOf('va')).toEqual({ imageId: 'img' });
    expect(fillOf('vb')).toEqual({ imageId: 'img' });
    st().setBitmapFill({ scale: 2 });
    expect(fillOf('va')).toEqual({ imageId: 'img', scale: 2 });
    st().setBitmapFill({ imageId: 'img2' });
    expect(fillOf('vb')).toEqual({ imageId: 'img2', scale: 2 });
    st().undo();
    expect(fillOf('vb')).toEqual({ imageId: 'img', scale: 2 });
    st().setBitmapFill(null);
    expect(fillOf('va')).toBeUndefined();
    st().undo();
    st().undo();
    st().undo();
    expect(fillOf('va')).toBeUndefined();
  });

  it('a patch without a picture does nothing; a missing picture is an error toast', () => {
    st().selectObjects(['a']);
    const before = st().history.present;
    st().setBitmapFill({ scale: 3 });
    expect(st().history.present).toBe(before);
    st().setBitmapFill({ imageId: 'gone' });
    expect(st().history.present).toBe(before);
    expect(st().toasts[0]?.message).toMatch(/no bitmap/);
  });
});
