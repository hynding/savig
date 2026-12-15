import { describe, expect, test } from 'vitest';
import { findInProject, findQueryError, replaceInProject } from './findReplace';
import { ROOT_SCENE_ID } from './scenes';
import type { Project, SceneObject, SymbolAsset, TextAsset, VectorAsset } from './types';

const vec = (id: string, fill: string, extra: Partial<VectorAsset['style']> = {}): VectorAsset => ({
  id, kind: 'vector', name: `${id} shape`, shapeType: 'rect', style: { fill, stroke: '#000000', strokeWidth: 1, ...extra },
});
const text = (id: string, content: string, extra: Partial<TextAsset> = {}): TextAsset => ({ id, kind: 'text', name: id, content, fontSize: 12, fill: '#333333', ...extra });
const obj = (id: string, assetId: string, extra: Partial<SceneObject> = {}): SceneObject => ({
  id, name: id, assetId, zOrder: 0, base: { x: 0, y: 0, scaleX: 1, scaleY: 1, rotation: 0, opacity: 1 }, tracks: {}, ...extra,
} as SceneObject);

function project(): Project {
  const sym: SymbolAsset = { id: 'sym', kind: 'symbol', name: 'Bird', objects: [obj('wing', 'w'), obj('caption', 'tc')] } as unknown as SymbolAsset;
  return {
    meta: { version: 1, name: 'p', width: 100, height: 100, fps: 24, duration: 1, background: '#fff' },
    assets: [
      vec('r', '#ff0000'),
      vec('w', '#fe0101', { fillGradient: { type: 'linear', x1: 0, y1: 0, x2: 1, y2: 0, stops: [{ offset: 0, color: '#ff0000' }, { offset: 1, color: '#0000ff' }] } }),
      vec('linked', '#ff0000', { fillSwatch: 'sw1' }),
      text('t', 'Hello world, hello!', { fontFamily: 'Arial', styles: [{ start: 0, end: 5, fontFamily: 'Arial Black', fill: '#ff0000' }] }),
      text('tc', 'Tweet hello'),
      sym,
      text('orphan', 'hello from nowhere'),
    ],
    objects: [
      obj('box', 'r', { colorTracks: { fill: [{ time: 0, value: '#ff0000', easing: 'linear' }, { time: 1, value: '#00ff00', easing: 'linear' }] } }),
      obj('title', 't'),
      obj('bird', 'sym'),
      obj('swatched', 'linked'),
    ],
    audioClips: [],
    swatches: [{ id: 'sw1', name: 'Brand red', color: '#ff0000', global: true }],
  } as unknown as Project;
}

describe('findInProject (roadmap 17 slice 5)', () => {
  test('text: case-insensitive by default, counts matches, locates symbol contents', () => {
    const hits = findInProject(project(), { kind: 'text', find: 'hello' });
    expect(hits.map((h) => [h.id, h.matches])).toEqual([['text:t', 2], ['text:tc', 1], ['text:orphan', 1]]);
    expect(hits[1]).toMatchObject({ sceneId: ROOT_SCENE_ID, path: ['sym'], objectId: 'caption' });
    expect(hits[2].objectId).toBeUndefined();
    expect(findInProject(project(), { kind: 'text', find: 'Hello', matchCase: true }).map((h) => h.id)).toEqual(['text:t']);
    expect(findInProject(project(), { kind: 'text', find: 'hell', wholeWord: true })).toEqual([]);
    expect(findInProject(project(), { kind: 'text', find: 'h\\w+o', regex: true })[0].matches).toBe(2);
  });

  test('scoped to a scene: unused assets are left out', () => {
    expect(findInProject(project(), { kind: 'text', find: 'hello', sceneId: ROOT_SCENE_ID }).map((h) => h.id)).toEqual(['text:t', 'text:tc']);
  });

  test('fonts include styled runs', () => {
    expect(findInProject(project(), { kind: 'font', find: 'arial' }).map((h) => h.id)).toEqual(['font:t', 'font:t.style0']);
    expect(findInProject(project(), { kind: 'font', find: 'Arial', wholeWord: true, regex: false }).length).toBe(2);
  });

  test('colors: tolerance, gradients, keys, styled runs; swatch links reported', () => {
    const exact = findInProject(project(), { kind: 'color', find: '#f00' }).map((h) => h.id);
    expect(exact).toContain('color:r.fill');
    expect(exact).toContain('color:w.fillGradient.stop0');
    expect(exact).toContain('color:t.style0');
    expect(exact.some((id) => id.startsWith(`color:obj:${ROOT_SCENE_ID}::box.fill0`))).toBe(true);
    expect(exact).not.toContain('color:w.fill');
    expect(findInProject(project(), { kind: 'color', find: '#ff0000', tolerance: 2 }).map((h) => h.id)).toContain('color:w.fill');
    const linked = findInProject(project(), { kind: 'color', find: '#ff0000' }).find((h) => h.id === 'color:linked.fill');
    expect(linked?.swatch).toBe('Brand red');
  });

  test('names: objects (incl. symbol contents), library items', () => {
    const ids = findInProject(project(), { kind: 'name', find: 'bird' }).map((h) => h.id);
    expect(ids).toEqual([`object:${ROOT_SCENE_ID}::bird`, 'asset:sym']);
  });

  test('query errors', () => {
    expect(findQueryError({ kind: 'text', find: '' })).toMatch(/nothing/);
    expect(findQueryError({ kind: 'text', find: '(', regex: true })).toMatch(/invalid pattern/);
    expect(findQueryError({ kind: 'text', find: 'a*', regex: true })).toMatch(/empty/);
    expect(findQueryError({ kind: 'color', find: 'red' })).toMatch(/hex/);
    expect(() => findInProject(project(), { kind: 'color', find: '#fff', tolerance: 300 })).toThrow(/tolerance/);
  });
});

describe('replaceInProject', () => {
  test('replace all text keeps styles on their characters and is pure', () => {
    const p = project();
    const r = replaceInProject(p, { kind: 'text', find: 'hello' }, 'bye');
    expect(r.replaced).toBe(3);
    const t = r.project.assets.find((a) => a.id === 't') as TextAsset;
    expect(t.content).toBe('bye world, bye!');
    expect(t.styles?.[0].start).toBe(0);
    expect((p.assets.find((a) => a.id === 't') as TextAsset).content).toBe('Hello world, hello!');
  });

  test('regex groups and only some hits', () => {
    const r = replaceInProject(project(), { kind: 'text', find: '(h)ello', regex: true }, '$1i', ['text:tc']);
    expect(r.replaced).toBe(1);
    expect((r.project.assets.find((a) => a.id === 'tc') as TextAsset).content).toBe('Tweet hi');
    expect((r.project.assets.find((a) => a.id === 't') as TextAsset).content).toBe('Hello world, hello!');
  });

  test('colors skip swatch-linked paints', () => {
    const r = replaceInProject(project(), { kind: 'color', find: '#ff0000' }, '#00f');
    expect(r.skipped.map((h) => h.id)).toEqual(['color:linked.fill']);
    const a = (id: string) => r.project.assets.find((x) => x.id === id) as VectorAsset;
    expect(a('r').style.fill).toBe('#0000ff');
    expect(a('linked').style.fill).toBe('#ff0000');
    expect(a('w').style.fillGradient!.stops[0].color).toBe('#0000ff');
    expect(r.project.objects[0].colorTracks!.fill![0].value).toBe('#0000ff');
  });

  test('names never become empty; nothing to do returns the same project', () => {
    const p = project();
    const r = replaceInProject(p, { kind: 'name', find: 'title' }, '');
    expect(r.replaced).toBe(0);
    expect(r.project).toBe(p);
    expect(() => replaceInProject(p, { kind: 'color', find: '#f00' }, 'blue')).toThrow(/hex/);
  });
});
