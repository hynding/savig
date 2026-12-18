// Art / pattern brushes (roadmap 20): every exporter draws the bent drawing.
import { describe, expect, it } from 'vitest';
import { createProject, createSceneObject, createSymbolAsset, createVectorAsset, type PathData, type Project } from '@savig/engine';
import { renderSvgDocument } from './renderDocument';
import { renderAnimatedSvgDocument } from './animatedSvg';
import { renderCssSvgDocument } from './cssSvg';
import { exportLottie } from './lottie';
import { sanitizeStrokeBrush } from '../persistence/sanitizeStrokeBrush';

const k0: PathData = { closed: false, nodes: [{ anchor: { x: 10, y: 10 } }, { anchor: { x: 60, y: 10 } }] };
const k1: PathData = { closed: false, nodes: [{ anchor: { x: 10, y: 10 } }, { anchor: { x: 90, y: 60 } }] };
const bar: PathData = { closed: true, nodes: [{ anchor: { x: 0, y: 0 } }, { anchor: { x: 20, y: 0 } }, { anchor: { x: 20, y: 6 } }, { anchor: { x: 0, y: 6 } }] };

function fixture(animated: boolean, assetId = 'leaf'): Project {
  const p = createProject({ width: 100, height: 100, fps: 10 });
  p.assets.push(
    createVectorAsset('path', { id: 'bar', path: bar, style: { fill: '#22aa22', stroke: 'none', strokeWidth: 0 } }),
    createSymbolAsset({ id: 'leaf', name: 'Leaf', objects: [createSceneObject('bar', { id: 'b' })], width: 20, height: 6 }),
    createVectorAsset('path', { id: 'va', path: k0, style: { fill: 'none', stroke: '#112233', strokeWidth: 3, strokeBrush: { assetId, mode: 'pattern' } } }),
  );
  const o = createSceneObject('va', { id: 'o' });
  if (animated) o.shapeTrack = [{ time: 0, easing: 'linear', path: k0 }, { time: 1, easing: 'linear', path: k1 }];
  p.objects.push(o);
  p.meta.duration = 1;
  return p;
}

describe('art / pattern brushes in exports', () => {
  it('static SVG draws the shape without a stroke plus the brush pieces', () => {
    const svg = renderSvgDocument(fixture(false));
    expect(svg).toMatch(/<path d="[^"]*" fill="none" stroke="none"\/><g data-savig-brush=""><path d="M[^"]+Z[^"]*" fill="#22aa22" stroke="none"\/><\/g>/);
  });

  it('a missing drawing falls back to the plain stroke', () => {
    const svg = renderSvgDocument(fixture(false, 'gone'));
    expect(svg).not.toContain('data-savig-brush');
    expect(svg).toContain('stroke="#112233"');
  });

  it('SMIL and CSS animate each piece d', () => {
    const smil = renderAnimatedSvgDocument(fixture(true));
    expect(smil.slice(smil.indexOf('data-savig-brush'))).toMatch(/<animate[^>]*attributeName="d"/);
    const css = renderCssSvgDocument(fixture(true));
    expect([...css.matchAll(/@keyframes [\w-]+\{0%\{d:path\(/g)].length).toBe(2);
  });

  it('Lottie warns and keeps the plain stroke', () => {
    const { animation, warnings } = exportLottie(fixture(false));
    expect(warnings.join(' ')).toMatch(/art or pattern brush/);
    expect(JSON.stringify(animation)).toContain('"ty":"st"');
  });

  it('the sanitizer keeps a good brush, clamps numbers and drops bad ones', () => {
    const p = fixture(false);
    const va = p.assets.find((a) => a.id === 'va')!;
    if (va.kind !== 'vector') throw new Error();
    const withBrush = (b: unknown) => ({ ...p, assets: p.assets.map((a) => (a.id === 'va' ? { ...va, style: { ...va.style, strokeBrush: b } } : a)) }) as Project;
    const style = (q: Project) => (q.assets.find((a) => a.id === 'va') as unknown as { style: Record<string, unknown> }).style;
    expect(sanitizeStrokeBrush(p)).toBe(p);
    expect(style(sanitizeStrokeBrush(withBrush({ assetId: 'leaf', mode: 'art', scale: 1e9, spacing: -4, flip: 'yes' }))).strokeBrush).toEqual({ assetId: 'leaf', mode: 'art', scale: 100, spacing: 0 });
    expect(style(sanitizeStrokeBrush(withBrush({ assetId: 'leaf', mode: 'stamp' })))).not.toHaveProperty('strokeBrush');
    expect(style(sanitizeStrokeBrush(withBrush('leaf')))).not.toHaveProperty('strokeBrush');
  });
});
