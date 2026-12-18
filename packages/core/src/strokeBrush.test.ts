import { describe, it, expect } from 'vitest';
import { createProject, createSceneObject, createSymbolAsset, createVectorAsset, type PathData, type Project } from '@savig/engine';
import { setStrokeBrush } from './strokeBrush';
import { describeProject } from './describe';
import { validateProject } from './validate';
import { compileShort, decompileProject } from './dsl';

const bar: PathData = { closed: true, nodes: [{ anchor: { x: 0, y: 0 } }, { anchor: { x: 20, y: 0 } }, { anchor: { x: 20, y: 6 } }, { anchor: { x: 0, y: 6 } }] };
const line: PathData = { closed: false, nodes: [{ anchor: { x: 0, y: 0 } }, { anchor: { x: 100, y: 0 } }] };

function fixture(): Project {
  const p = createProject();
  p.assets.push(
    createVectorAsset('path', { id: 'bar', path: bar, style: { fill: '#22aa22', stroke: 'none', strokeWidth: 0 } }),
    createSymbolAsset({ id: 'leaf', name: 'Leaf', objects: [createSceneObject('bar', { id: 'b' })], width: 20, height: 6 }),
    createVectorAsset('path', { id: 'va', path: line, style: { fill: 'none', stroke: '#000000', strokeWidth: 2 } }),
  );
  p.objects.push(createSceneObject('va', { id: 'vine' }));
  return p;
}

const styleOf = (p: Project) => (p.assets.find((a) => a.id === 'va') as unknown as { style: Record<string, unknown> }).style;

describe('setStrokeBrush (core)', () => {
  it('sets, describes and clears a pattern brush', () => {
    const p = setStrokeBrush(fixture(), 'vine', { symbol: 'leaf', mode: 'pattern', spacing: 3, flip: true });
    expect(styleOf(p).strokeBrush).toEqual({ assetId: 'leaf', mode: 'pattern', spacing: 3, flip: true });
    expect(describeProject(p)).toContain('brush pattern "leaf" (Leaf) spacing=3 flipped');
    expect(validateProject(p).filter((i) => i.code === 'stroke-brush-missing')).toEqual([]);
    expect(styleOf(setStrokeBrush(p, 'vine', null))).not.toHaveProperty('strokeBrush');
    expect(styleOf(setStrokeBrush(fixture(), 'vine', { symbol: 'leaf' })).strokeBrush).toEqual({ assetId: 'leaf', mode: 'art' });
  });

  it('fails loud on bad input and validate flags a missing brush', () => {
    expect(() => setStrokeBrush(fixture(), 'ghost', { symbol: 'leaf' })).toThrow(/no object "ghost"/);
    expect(() => setStrokeBrush(fixture(), 'vine', { symbol: 'nope' })).toThrow(/no symbol "nope"/);
    expect(() => setStrokeBrush(fixture(), 'vine', { symbol: 'leaf', mode: 'stamp' as never })).toThrow(/mode must be one of art, pattern/);
    expect(() => setStrokeBrush(fixture(), 'vine', { symbol: 'leaf', scale: 0 })).toThrow(/scale must be above 0/);
    expect(() => setStrokeBrush(fixture(), 'vine', { symbol: 'va' })).toThrow(/its own drawing/);
    const p = setStrokeBrush(fixture(), 'vine', { symbol: 'leaf' });
    const gone = { ...p, assets: p.assets.filter((a) => a.id !== 'leaf') };
    expect(validateProject(gone).some((i) => i.code === 'stroke-brush-missing')).toBe(true);
    expect(describeProject(gone)).toContain('brush art "leaf" (missing)');
  });

  it('round-trips through the ShortDoc DSL', () => {
    const p = setStrokeBrush(fixture(), 'vine', { symbol: 'leaf', mode: 'pattern', scale: 2 });
    const short = decompileProject(p);
    expect(JSON.stringify(short)).toContain('"strokeBrush":{"assetId":"leaf","mode":"pattern","scale":2}');
    const back = compileShort(short);
    const va = back.assets.find((a) => a.kind === 'vector' && a.style.strokeBrush);
    expect(va && va.kind === 'vector' ? va.style.strokeBrush : null).toEqual({ assetId: 'leaf', mode: 'pattern', scale: 2 });
  });
});
