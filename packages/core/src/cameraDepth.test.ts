import { describe, expect, it } from 'vitest';
import { createProject } from '@savig/engine';
import { addRect } from './build';
import { setDepth } from './cameraDepth';
import { compileShort, decompileProject } from './dsl';
import { describeProject } from './describe';
import { validateProject } from './validate';
import { setCamera } from './camera';

const base = () => {
  let p = createProject({ width: 400, height: 300 });
  p = addRect(p, { id: 'sky', x: 0, y: 0, width: 400, height: 100 }).project;
  p = addRect(p, { id: 'hud', x: 10, y: 10, width: 40, height: 10 }).project;
  return p;
};

describe('setDepth (roadmap 16)', () => {
  it('sets, attaches, detaches and clears', () => {
    let p = setDepth(base(), ['sky'], { depth: 800 });
    p = setDepth(p, ['hud'], { attachToCamera: true });
    expect(p.objects.map((o) => [o.depth, o.attachToCamera])).toEqual([[800, undefined], [undefined, true]]);
    p = setDepth(p, ['sky', 'hud'], { depth: null, attachToCamera: false });
    expect(p.objects.every((o) => !('depth' in o) && !('attachToCamera' in o))).toBe(true);
  });

  it('fails loud', () => {
    expect(() => setDepth(base(), ['sky'], {})).toThrow(/needs depth/);
    expect(() => setDepth(base(), ['sky'], { depth: Number.NaN })).toThrow(/finite/);
    expect(() => setDepth(base(), ['sky'], { depth: 1e6 })).toThrow(/between/);
    expect(() => setDepth(base(), ['x'], { depth: 1 })).toThrow(/no object "x"/);
    expect(() => setDepth(base(), [], { depth: 1 })).toThrow(/at least one/);
  });

  it('describe and validate report it', () => {
    const p = setDepth(setDepth(base(), ['sky'], { depth: 1000 }), ['hud'], { attachToCamera: true });
    const text = describeProject(p);
    expect(text).toContain('depth=1000 (pans 50%)');
    expect(text).toContain('ATTACHED to camera');
    expect(validateProject(p).map((i) => i.code)).toEqual(['depth-no-camera', 'depth-no-camera']);
    expect(validateProject(setCamera(p, { x: 210 })).filter((i) => i.code.startsWith('depth'))).toEqual([]);
    const bad = { ...p, objects: p.objects.map((o) => (o.id === 'sky' ? { ...o, depth: 'far' as never } : o)) };
    expect(validateProject(bad).some((i) => i.code === 'depth-invalid' && i.severity === 'error')).toBe(true);
    const inSymbol = { ...p, assets: [...p.assets, { id: 's', kind: 'symbol', name: 'S', width: 1, height: 1, objects: [{ ...p.objects[0], depth: 5 }] } as never] };
    expect(validateProject(inSymbol).some((i) => i.code === 'depth-in-symbol')).toBe(true);
  });
});

describe('DSL depth / attachToCamera', () => {
  it('compiles and round-trips', () => {
    const p = compileShort({
      width: 400, height: 300,
      camera: { x: 200, y: 150, zoom: 1 },
      objects: [
        { type: 'rect', id: 'sky', x: 0, y: 0, width: 400, height: 100, depth: 1200 },
        { type: 'text', id: 'score', x: 10, y: 10, content: '0', attachToCamera: true },
      ],
    } as never);
    expect(p.objects.find((o) => o.id === 'sky')?.depth).toBe(1200);
    expect(p.objects.find((o) => o.id === 'score')?.attachToCamera).toBe(true);
    const doc = decompileProject(p);
    const objs = doc.objects as Array<{ id: string; depth?: number; attachToCamera?: boolean }>;
    expect(objs.find((o) => o.id === 'sky')?.depth).toBe(1200);
    expect(objs.find((o) => o.id === 'score')?.attachToCamera).toBe(true);
    expect(compileShort(doc).objects.map((o) => [o.depth, o.attachToCamera])).toEqual(p.objects.map((o) => [o.depth, o.attachToCamera]));
    expect(() => compileShort({ objects: [{ type: 'rect', id: 'r', x: 0, y: 0, width: 1, height: 1, attachToCamera: 'yes' }] } as never)).toThrow(/boolean/);
  });
});
