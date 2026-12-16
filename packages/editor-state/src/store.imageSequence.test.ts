// Image-sequence import (spec 2026-11-16-image-sequence): the store verb.
import { beforeEach, expect, it } from 'vitest';
import { createProject, type ImageAsset } from '@savig/engine';
import { store } from './store';

const st = () => store.getState();
const img = (id: string): ImageAsset => ({ id, kind: 'image', name: `${id}.png`, mimeType: 'image/png', dataUrl: 'data:image/png;base64,AAAA', width: 20, height: 10 });

beforeEach(() => st().setProject(createProject({ fps: 10, width: 100, height: 100 })));

it('builds a centred frame layer from the playhead, shares identical pictures, and undoes in one step', () => {
  st().seek(0.3);
  st().importImageSequence([img('a'), img('b'), img('a')], { hold: 2 });
  const p = st().history.present;
  const layer = p.objects.find((o) => o.frames)!;
  expect(st().selectedObjectId).toBe(layer.id);
  expect(layer.frames!.keys.map((k) => k.time)).toEqual([0.3, 0.5, 0.7]);
  expect(layer.base).toMatchObject({ x: 40, y: 45 });
  expect(p.assets.filter((a) => a.kind === 'image').map((a) => a.id)).toEqual(['a', 'b']);
  expect(p.objects.filter((o) => o.parentId === layer.id)).toHaveLength(3);
  st().undo();
  expect(st().history.present.objects).toHaveLength(0);
  expect(st().history.present.assets).toHaveLength(0);
});

it('imports a video as a guide frame layer with its sound in one undo step', () => {
  st().seek(0.2);
  const audio = { id: 'snd', kind: 'audio' as const, name: 'clip sound', mimeType: 'audio/wav', duration: 0.4 };
  st().importVideo([img('a'), img('b')], { name: 'clip', hold: 2, guide: true, audio: { asset: audio, bytes: new Uint8Array([1, 2]) } });
  const p = st().history.present;
  const layer = p.objects.find((o) => o.frames)!;
  expect(layer).toMatchObject({ name: 'clip', guide: true });
  expect(layer.frames!.keys.map((k) => k.time)).toEqual([0.2, 0.4]);
  expect(p.audioClips).toEqual([expect.objectContaining({ assetId: 'snd', startTime: 0.2, inPoint: 0, outPoint: 0.4 })]);
  expect(st().binaries.snd).toEqual(new Uint8Array([1, 2]));
  expect(st().history.past.at(-1)).toBeDefined();
  st().undo();
  expect(st().history.present.objects).toHaveLength(0);
  expect(st().history.present.audioClips).toHaveLength(0);
});

it('imports a video without guide or sound like an image sequence', () => {
  st().importVideo([img('a')], { name: 'v' });
  const layer = st().history.present.objects.find((o) => o.frames)!;
  expect(layer.guide).toBeUndefined();
  expect(st().history.present.audioClips).toHaveLength(0);
});
