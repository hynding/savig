// Art / pattern brushes (roadmap 20): the runtime re-drives each brush piece.
import { describe, expect, it } from 'vitest';
import { brushSource, brushStrokeDs, createProject, createSceneObject, createSymbolAsset, createVectorAsset, type PathData, type Project } from '@savig/engine';
import { applyFrameToNodes, computeFrame } from './frame';

const k0: PathData = { closed: false, nodes: [{ anchor: { x: 0, y: 0 } }, { anchor: { x: 50, y: 0 } }] };
const k1: PathData = { closed: false, nodes: [{ anchor: { x: 0, y: 0 } }, { anchor: { x: 100, y: 40 } }] };
const bar: PathData = { closed: true, nodes: [{ anchor: { x: 0, y: 0 } }, { anchor: { x: 20, y: 0 } }, { anchor: { x: 20, y: 6 } }, { anchor: { x: 0, y: 6 } }] };
const brush = { assetId: 'leaf', mode: 'art' as const };

function project(morph: boolean, color = false): Project {
  return {
    ...createProject(),
    assets: [
      createVectorAsset('path', { id: 'bar', path: bar, style: { fill: '#22aa22', stroke: 'none', strokeWidth: 0 } }),
      createSymbolAsset({ id: 'leaf', objects: [createSceneObject('bar', { id: 'b' })], width: 20, height: 6 }),
      createVectorAsset('path', { id: 'va', path: k0, style: { fill: 'none', stroke: '#000000', strokeWidth: 2, strokeBrush: brush } }),
    ],
    objects: [
      createSceneObject('va', {
        id: 'o',
        ...(morph ? { shapeTrack: [{ time: 0, easing: 'linear' as const, path: k0 }, { time: 1, easing: 'linear' as const, path: k1 }] } : {}),
        ...(color ? { colorTracks: { stroke: [{ time: 0, value: '#000000', easing: 'linear' as const }, { time: 1, value: '#ffffff', easing: 'linear' as const }] } } : {}),
      }),
    ],
  };
}

describe('computeFrame with an art brush', () => {
  it('a morphing path carries each piece d; a static one none; stroke colour is ignored', () => {
    const p = project(true, true);
    const item = computeFrame(p, 1)[0];
    expect(item.brushD).toEqual(brushStrokeDs(k1, brush, brushSource(p.assets, 'leaf')!));
    expect(item.stroke).toBeUndefined();
    expect(computeFrame(project(false), 0.5)[0].brushD).toBeUndefined();
  });

  it('applyFrameToNodes updates the piece paths', () => {
    const NS = 'http://www.w3.org/2000/svg';
    const g = document.createElementNS(NS, 'g');
    const shape = document.createElementNS(NS, 'path');
    const group = document.createElementNS(NS, 'g');
    group.setAttribute('data-savig-brush', '');
    const piece = document.createElementNS(NS, 'path');
    group.append(piece);
    g.append(shape, group);
    const items = computeFrame(project(true), 1);
    applyFrameToNodes(new Map([['o', g]]), items);
    expect(piece.getAttribute('d')).toBe(items[0].brushD![0]);
  });
});
