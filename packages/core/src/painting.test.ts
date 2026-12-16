import { describe, it, expect } from 'vitest';
import { createProject } from '@savig/engine';
import { addRect } from './build';
import { brushPath, setFillPicture } from './painting';
import { describeProject } from './describe';

const line = Array.from({ length: 30 }, (_, i) => ({ x: 10 + i * 5, y: 50 + Math.sin(i / 3) * 10 }));

describe('brushPath', () => {
  it('a plain brush is a round stroked path of its size and color', () => {
    const r = brushPath(createProject(), { points: line, brush: 'marker', color: '#ff0000', id: 'b' });
    expect(r.outline).toBe(false);
    const a = r.project.assets.find((x) => x.id === r.project.objects[0].assetId)!;
    expect(a.kind === 'vector' && a.style).toMatchObject({ stroke: '#ff0000', strokeWidth: 10, fill: 'none', strokeLinecap: 'round' });
  });
  it('a tapered or pressure brush bakes to a filled outline', () => {
    const r = brushPath(createProject(), { points: line.map((p, i) => ({ ...p, pressure: i / 30 })), brush: 'Inker', color: '#112233' });
    expect(r.outline).toBe(true);
    const a = r.project.assets.find((x) => x.id === r.project.objects[0].assetId)!;
    expect(a.kind === 'vector' && a.style).toMatchObject({ fill: '#112233', stroke: 'none' });
    expect(a.kind === 'vector' && a.path!.closed).toBe(true);
  });
  it('overrides apply; bad input fails loud', () => {
    const r = brushPath(createProject(), { points: line, size: 7 });
    const a = r.project.assets.find((x) => x.id === r.project.objects[0].assetId)!;
    expect(a.kind === 'vector' && a.style.strokeWidth).toBe(7);
    expect(() => brushPath(createProject(), { points: line, brush: 'Crayon' })).toThrow(/no brush "Crayon"/);
    expect(() => brushPath(createProject(), { points: line, taperIn: 0.9 })).toThrow(/taperIn must be 0..0.5/);
    expect(() => brushPath(createProject(), { points: [line[0]] })).toThrow(/two points/);
    expect(() => brushPath(createProject(), { points: line, color: 'red' })).toThrow(/hex color/);
  });
});

describe('setFillPicture', () => {
  it('fills a shape with a picture, describes it, and clears it', () => {
    let p = createProject();
    p.assets.push({ id: 'img', kind: 'image', name: 'Bricks', mimeType: 'image/png', dataUrl: 'data:,', width: 4, height: 4 });
    p = addRect(p, { x: 0, y: 0, width: 10, height: 10, id: 'r' }).project;
    p = setFillPicture(p, 'r', { imageId: 'img', scale: 2 });
    expect(describeProject(p)).toContain('fill=picture img (Bricks) scale 2');
    const cleared = setFillPicture(p, 'r', null);
    expect(describeProject(cleared)).not.toContain('fill=picture');
    expect(() => setFillPicture(p, 'r', { imageId: 'nope' })).toThrow(/no picture "nope".*Bricks/);
    expect(() => setFillPicture(p, 'zz', null)).toThrow(/no object/);
  });
});
