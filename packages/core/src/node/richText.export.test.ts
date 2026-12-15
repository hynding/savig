// Rich text (roadmap 17, spec 2026-12-15-rich-text-design): every export draws the same lines.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createProject, setTextRunMeasurer, type Project, type TextAsset } from '@savig/engine';
import { withMeasuredBreaks } from '@savig/interaction';
import { RUNTIME_JS } from '@savig/runtime/runtimeSource.generated';
import { computeFrame } from '@savig/runtime/frame';
import { addText } from '../build';
import { setTextAnimation } from '../textAnimator';
import { renderFrameRgba, renderFrameSvg } from './render';
import { renderAnimatedSvgNode, renderCssSvgNode } from './animatedSvg';
import { installNodeTextMetrics, resvgRunWidth } from './textMetrics';

beforeAll(() => installNodeTextMetrics());
afterAll(() => setTextRunMeasurer(null));

const CONTENT = 'The quick brown fox jumps over the lazy dog. Pack my box with five dozen liquor jugs.\nSecond paragraph.';

function rich(over: Partial<TextAsset> = {}): Project {
  const p = addText(createProject({ width: 400, height: 300, fps: 10 }), { content: CONTENT, x: 20, y: 20, id: 't', fontSize: 20 }).project;
  return {
    ...p,
    assets: p.assets.map((a) => (a.kind === 'text' ? withMeasuredBreaks({ ...a, width: 200, fill: '#000000', ...over }) : a)),
  };
}

describe('rich text exports', () => {
  it('measures runs with resvg', () => {
    const w = resvgRunWidth('Hello', { fontSize: 20, bold: false, italic: false, underline: false, fill: '#000', letterSpacing: 0 });
    expect(w).toBeGreaterThan(20);
    expect(w).toBeLessThan(80);
  });
  it('raster wraps inside the box (breaks baked with real metrics)', () => {
    const p = rich();
    const svg = renderFrameSvg(p, 0);
    const lines = svg.match(/<tspan x="0" y="/g) ?? [];
    expect(lines.length).toBeGreaterThanOrEqual(4);
    const img = renderFrameRgba(p, 0, { width: 400 });
    let maxX = 0;
    let maxY = 0;
    for (let y = 0; y < img.height; y++)
      for (let x = 0; x < img.width; x++) if (img.pixels[(y * img.width + x) * 4] < 128) {
        maxX = Math.max(maxX, x);
        maxY = Math.max(maxY, y);
      }
    expect(maxX).toBeLessThanOrEqual(20 + 200 + 2);
    expect(maxY).toBeGreaterThan(20 + 20 * 1.2 * 3); // several lines down
  });
  it('a per-character animator nests its pieces in the lines in every format', () => {
    const p = setTextAnimation(rich(), 't', { preset: 'fadeUp', start: 0 });
    const pieces = (renderFrameSvg(p, 0).match(/data-savig-unit/g) ?? []).length;
    expect(pieces).toBeGreaterThan(CONTENT.length - 30); // spaces at line ends and the newline drop
    const units = computeFrame(p, 0.1).find((i) => i.objectId === 't')?.textUnits ?? [];
    expect(units).toHaveLength(pieces);
    expect(renderAnimatedSvgNode(p)).toMatch(/<tspan x="0" y="[\d.]+"><tspan data-savig-unit="0"[^>]*>T<animate attributeName="dy"/);
    expect(renderCssSvgNode(p)).toMatch(/fill-opacity/);
      expect(RUNTIME_JS).toContain('function textPieces');
  });
  it('a plain text keeps its one-line markup', () => {
    const p = addText(createProject(), { content: 'Plain', x: 0, y: 0, id: 't' }).project;
    expect(renderFrameSvg(p, 0)).toMatch(/<text x="0" y="0" font-size="[\d.]+"[^>]*dominant-baseline="text-before-edge">Plain<\/text>/);
  });
});
