import { describe, it, expect } from 'vitest';
import { createGroupObject, createProject, type Project } from '@savig/engine';
import { addEllipse, addRect, addText, setKeyframe } from './build';
import { arrangeObject, duplicateObjects, findObjects, renameObject, setStyle, updateObject } from './objects';
import { createIdFactory } from './ids';

function scene(): Project {
  let p = createProject();
  p = addRect(p, { id: 'body', x: 0, y: 0, width: 40, height: 40, style: { fill: '#f00' } }).project;
  p = addEllipse(p, { id: 'eyeL', x: 5, y: 5, width: 6, height: 6 }).project;
  p = addEllipse(p, { id: 'eyeR', x: 25, y: 5, width: 6, height: 6 }).project;
  p = addText(p, { id: 'title', x: 0, y: 60, content: 'Hi' }).project;
  return p;
}

function withHead(p: Project): Project {
  const head = createGroupObject({ id: 'head', name: 'Head', anchorX: 0, anchorY: 0, zOrder: 10 });
  return { ...p, objects: [...p.objects.map((o) => (o.id.startsWith('eye') ? { ...o, parentId: 'head' } : o)), head] };
}

describe('core/objects', () => {
  it('findObjects lists back to front and filters by name, kind and parent', () => {
    const p = withHead(scene());
    expect(findObjects(p).map((r) => r.id)).toEqual(['body', 'eyeL', 'eyeR', 'title', 'head']);
    expect(findObjects(p, { name: 'EYE' }).map((r) => r.id)).toEqual(['eyeL', 'eyeR']);
    expect(findObjects(p, { kind: 'text' }).map((r) => r.id)).toEqual(['title']);
    expect(findObjects(p, { kind: 'group' })[0]).toMatchObject({ id: 'head', name: 'Head', kind: 'group' });
    expect(findObjects(p, { parentId: 'head' }).map((r) => r.id)).toEqual(['eyeL', 'eyeR']);
  });

  it('renameObject trims and rejects empty names and unknown ids', () => {
    const p = renameObject(scene(), 'body', '  torso ');
    expect(p.objects.find((o) => o.id === 'body')!.name).toBe('torso');
    expect(() => renameObject(p, 'body', '  ')).toThrow(/empty/);
    expect(() => renameObject(p, 'nope', 'x')).toThrow(/No object "nope"/);
  });

  it('updateObject patches flags and base, and reports keyed properties as shadowed', () => {
    let p = scene();
    p = setKeyframe(p, { objectId: 'body', property: 'x', time: 0, value: 0 });
    const r = updateObject(p, 'body', { x: 50, y: 7, hidden: true, locked: true, opacity: 0.5 });
    const o = r.project.objects.find((x) => x.id === 'body')!;
    expect(o.base).toMatchObject({ x: 50, y: 7, opacity: 0.5 });
    expect(o.hidden).toBe(true);
    expect(o.locked).toBe(true);
    expect(r.shadowed).toEqual(['x']);
    const back = updateObject(r.project, 'body', { hidden: false, locked: false }).project.objects.find((x) => x.id === 'body')!;
    expect('hidden' in back).toBe(false);
    expect('locked' in back).toBe(false);
    expect(() => updateObject(p, 'body', { x: Number.NaN })).toThrow(/finite/);
  });

  it('setStyle restyles shapes, drops a replaced gradient, and restyles text', () => {
    let p = scene();
    p = {
      ...p,
      assets: p.assets.map((a) =>
        a.id === 'body-asset' && a.kind === 'vector'
          ? { ...a, style: { ...a.style, fillGradient: { type: 'linear', x1: 0, y1: 0, x2: 1, y2: 0, stops: [] } as never } }
          : a,
      ),
    };
    const r = setStyle(p, 'body', { fill: '#00f', strokeWidth: 3, strokeLinejoin: 'round' });
    const a = r.project.assets.find((x) => x.id === 'body-asset')!;
    expect(a.kind === 'vector' && a.style).toMatchObject({ fill: '#00f', strokeWidth: 3, strokeLinejoin: 'round' });
    expect(a.kind === 'vector' && 'fillGradient' in a.style).toBe(false);
    expect(r.animated).toEqual([]);

    const t = setStyle(p, 'title', { content: 'Hello', fontSize: 30, fill: '#111' }).project;
    const ta = t.assets.find((x) => x.kind === 'text')!;
    expect(ta).toMatchObject({ content: 'Hello', fontSize: 30, fill: '#111' });

    expect(() => setStyle(p, 'body', { fontSize: 12 })).toThrow(/only apply to text/);
    expect(() => setStyle(p, 'title', { strokeLinecap: 'round' })).toThrow(/only apply to shapes/);
    expect(() => setStyle(withHead(p), 'head', { fill: '#000' })).toThrow(/is a group/);
  });

  it('setStyle reports a fill that a color track still animates', () => {
    let p = scene();
    p = { ...p, objects: p.objects.map((o) => (o.id === 'body' ? { ...o, colorTracks: { fill: [{ time: 0, value: '#000', easing: 'linear' }] } } : o)) };
    expect(setStyle(p, 'body', { fill: '#fff' }).animated).toEqual(['fill']);
  });

  it('duplicateObjects copies a group with its children, remapping internal references', () => {
    let p = withHead(scene());
    p = { ...p, objects: p.objects.map((o) => (o.id === 'eyeR' ? { ...o, maskedBy: 'eyeL' } : o)) };
    const r = duplicateObjects(p, ['head'], { newId: createIdFactory('c') });
    const head2 = r.project.objects.find((o) => o.id === r.ids[0])!;
    expect(head2.name).toBe('Head copy');
    expect(head2.base.x).toBe(10);
    const kids = r.project.objects.filter((o) => o.parentId === head2.id);
    expect(kids.map((k) => k.name).sort()).toEqual(['eyeL', 'eyeR'].map((id) => p.objects.find((o) => o.id === id)!.name).sort());
    expect(kids).toHaveLength(2);
    const eyeR2 = kids.find((k) => k.id === r.idMap.eyeR)!;
    expect(eyeR2.maskedBy).toBe(r.idMap.eyeL);
    expect(eyeR2.base).toEqual(p.objects.find((o) => o.id === 'eyeR')!.base); // children are not offset
    // each copied vector has its own asset
    expect(new Set(r.project.objects.map((o) => o.assetId).filter(Boolean)).size).toBe(r.project.objects.filter((o) => o.assetId).length);
    // copies stack above everything
    const maxBefore = Math.max(...p.objects.map((o) => o.zOrder));
    expect(Math.min(...Object.values(r.idMap).map((id) => r.project.objects.find((o) => o.id === id)!.zOrder))).toBeGreaterThan(maxBefore);
  });

  it('duplicateObjects keeps a copied child inside its group', () => {
    const p = withHead(scene());
    const r = duplicateObjects(p, ['eyeL'], { offset: 4 });
    const copy = r.project.objects.find((o) => o.id === r.ids[0])!;
    expect(copy.parentId).toBe('head');
    expect(copy.base.x).toBe(p.objects.find((o) => o.id === 'eyeL')!.base.x + 4);
    expect(() => duplicateObjects(p, [])).toThrow(/at least one/);
  });

  it('arrangeObject restacks and is a no-op at the extreme', () => {
    const p = scene();
    const front = arrangeObject(p, 'body', 'front');
    expect(findObjects(front).map((r) => r.id).at(-1)).toBe('body');
    expect(arrangeObject(front, 'body', 'front')).toBe(front);
    expect(() => arrangeObject(p, 'ghost', 'back')).toThrow(/No object/);
  });
});
