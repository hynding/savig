// Roadmap 18: bitmap fills in the SVG document, SMIL / CSS SVG, Lottie and the runtime frame.
import { describe, it, expect } from 'vitest';
import { createProject, createSceneObject, createVectorAsset, setBitmapFill } from '@savig/engine';
import type { Project } from '@savig/engine';
import { computeFrame } from '@savig/runtime/frame';
import { renderProjectDocument } from './renderDocument';
import { renderAnimatedSvgDocument } from './animatedSvg';
import { renderCssSvgDocument } from './cssSvg';
import { exportLottie } from './lottie';

const img = { id: 'img', kind: 'image' as const, name: 'Pic', mimeType: 'image/png' as const, dataUrl: 'data:image/png;base64,AA==', width: 4, height: 4 };

function doc(withFill = true): Project {
  const v = createVectorAsset('rect', { id: 'v', style: { fill: '#ff0000', stroke: 'none', strokeWidth: 0 } });
  const o = {
    ...createSceneObject('v', { id: 'o' }),
    colorTracks: { fill: [{ time: 0, value: '#ff0000', easing: 'linear' as const }, { time: 1, value: '#0000ff', easing: 'linear' as const }] },
  };
  const p: Project = { ...createProject(), assets: [img, v], objects: [o] };
  return withFill ? setBitmapFill(p, 'v', { imageId: 'img', rotation: 30 }) : p;
}

describe('bitmap fills across renderers', () => {
  it('the document has the pattern and the shape points at it', () => {
    const svg = renderProjectDocument(doc());
    expect(svg).toContain('<pattern id="savig-grad-o-fill" patternUnits="userSpaceOnUse" width="4" height="4" patternTransform="rotate(30)">');
    expect(svg).toMatch(/<rect[^>]*fill="url\(#savig-grad-o-fill\)"/);
    expect(renderProjectDocument(doc(false))).not.toContain('<pattern');
  });

  it('a fill color track never repaints a bitmap fill', () => {
    expect(computeFrame(doc(), 0.5)[0].fill).toBeUndefined();
    expect(computeFrame(doc(false), 0.5)[0].fill).toBeDefined();
  });

  it('SMIL and CSS SVG keep the pattern and do not animate the fill', () => {
    for (const out of [renderAnimatedSvgDocument(doc()), renderCssSvgDocument(doc())]) {
      expect(out).toContain('<pattern id="savig-grad-o-fill"');
      // (The embedded project metadata still names the track's colors; no paint animates.)
      expect(out).not.toMatch(/attributeName="fill"/);
      expect(out).not.toMatch(/fill:\s*#0000ff/i);
    }
  });

  it('a missing picture falls back to the plain fill', () => {
    const p = doc();
    const broken = { ...p, assets: p.assets.filter((a) => a.id !== 'img') };
    expect(renderProjectDocument(broken)).not.toContain('<pattern');
    expect(computeFrame(broken, 0.5)[0].fill).toBeDefined();
  });

  it('Lottie warns and draws the plain fill', () => {
    const r = exportLottie(doc());
    expect(r.warnings.join(' ')).toMatch(/bitmap fill/);
  });
});
