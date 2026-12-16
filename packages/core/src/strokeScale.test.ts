import { describe, expect, it } from 'vitest';
import { createProject, createSceneObject, createVectorAsset, type VectorAsset } from '@savig/engine';
import { setStyle } from './objects';
import { describeProject } from './describe';
import { validateProject } from './validate';
import { compileShort, decompileProject } from './dsl';

const base = () => ({
  ...createProject(),
  assets: [createVectorAsset('rect', { id: 'v', style: { fill: '#f00', stroke: '#000', strokeWidth: 2 } })],
  objects: [createSceneObject('v', { id: 'r', shapeBase: { width: 10, height: 10 } })],
});

describe('stroke scale for agents (roadmap 19)', () => {
  it('setStyle sets and clears it; describe and validate report it', () => {
    let p = setStyle(base(), 'r', { strokeScale: 'none' }).project;
    expect((p.assets[0] as VectorAsset).style.strokeScale).toBe('none');
    expect(describeProject(p)).toContain('stroke-scale none');
    p = setStyle(p, 'r', { strokeScale: 'normal' }).project;
    expect('strokeScale' in (p.assets[0] as VectorAsset).style).toBe(false);
    expect(() => setStyle(p, 'r', { strokeScale: 'sideways' as never })).toThrow(/strokeScale/);
    const bad = { ...p, assets: [{ ...(p.assets[0] as VectorAsset), style: { ...(p.assets[0] as VectorAsset).style, strokeScale: 'sideways' as never } }] };
    expect(validateProject(bad).some((i) => i.code === 'stroke-scale')).toBe(true);
  });

  it('the DSL carries it both ways', () => {
    const p = compileShort({ objects: [{ type: 'rect', id: 'r', x: 0, y: 0, width: 10, height: 10, style: { stroke: '#000', strokeWidth: 3, strokeScale: 'hairline' } }] });
    const a = p.assets.find((x) => x.kind === 'vector') as VectorAsset;
    expect(a.style.strokeScale).toBe('hairline');
    expect(JSON.stringify(decompileProject(p))).toContain('"strokeScale":"hairline"');
  });
});
