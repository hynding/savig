// Stroke scale modes (roadmap 19): every renderer draws the compensated width.
import { describe, expect, it } from 'vitest';
import { createKeyframe, createProject, createSceneObject, createVectorAsset, type Project } from '@savig/engine';
import { computeFrame } from '@savig/runtime/frame';
import { renderSvgDocument } from './renderDocument';
import { renderAnimatedSvgDocument } from './animatedSvg';
import { renderCssSvgDocument } from './cssSvg';
import { exportLottie } from './lottie';

function fixture(mode: 'none' | undefined, animated = true): Project {
  const p = createProject({ width: 100, height: 100, fps: 10 });
  p.assets.push(createVectorAsset('rect', { id: 'va', style: { fill: '#f00', stroke: '#000', strokeWidth: 4, ...(mode ? { strokeScale: mode } : {}) } }));
  const o = createSceneObject('va', { id: 'r', shapeBase: { width: 20, height: 20 } });
  o.base = { ...o.base, scaleX: 2, scaleY: 2 };
  if (animated) o.tracks = { scaleX: [createKeyframe(0, 2), createKeyframe(1, 4)], scaleY: [createKeyframe(0, 2), createKeyframe(1, 4)] };
  p.objects.push(o);
  p.meta.duration = 1;
  return p;
}

describe('stroke scale in renderers', () => {
  it('normal strokes are untouched (parity)', () => {
    expect(computeFrame(fixture(undefined), 0.5)[0].strokeWidth).toBeUndefined();
    expect(renderSvgDocument(fixture(undefined))).toContain('stroke-width="4"');
  });

  it('computeFrame and the static SVG divide by the scale', () => {
    const p = fixture('none');
    expect(computeFrame(p, 0)[0].strokeWidth).toBe('2');
    expect(computeFrame(p, 1)[0].strokeWidth).toBe('1');
    expect(renderSvgDocument(p)).toContain('stroke-width="2"');
  });

  it('SMIL and CSS animate stroke-width; Lottie animates w', () => {
    const p = fixture('none');
    expect(renderAnimatedSvgDocument(p)).toMatch(/<animate[^>]*attributeName="stroke-width"/);
    expect(renderCssSvgDocument(p)).toMatch(/stroke-width:\s*1(\.0+)?;?/);
    const json = JSON.stringify(exportLottie(p).animation);
    expect(json).toMatch(/"ty":"st"/);
    expect(json).toMatch(/"w":\{"a":1/);
    expect(JSON.stringify(exportLottie(fixture('none', false)).animation)).toContain('"w":{"a":0,"k":2}');
  });
});
