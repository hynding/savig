import { describe, it, expect } from 'vitest';
import { sampleObject } from '@savig/engine';
import { compileShort, decompileProject, type ShortDoc, type ShortGroup, type ShortObject, type ShortShape } from './dsl';
import { validateProject } from './validate';
import { checkShortDoc } from './schemaCheck';
import { renderFrameRgba } from './node/render';
import {
  buildCharacter,
  blinkKeys,
  bounceInKeys,
  lipSyncTextKeys,
  pathFromSvg,
  textToVisemes,
  twoLinkIK,
  walkCycleKeys,
  type CharacterRig,
} from './character';

/** A stick figure: body, a head with eyes (swap), two legs of two segments. */
function rig(id = 'bob'): CharacterRig {
  const seg = (pid: string, x: number, y: number) => ({ type: 'rect' as const, id: pid, x: x - 4, y, width: 8, height: 40, style: { fill: '#333333' } });
  return {
    id,
    name: 'Bob',
    joints: {
      head: { pivot: { x: 100, y: 60 } },
      hipL: { pivot: { x: 90, y: 120 } },
      kneeL: { parent: 'hipL', pivot: { x: 90, y: 160 } },
      hipR: { pivot: { x: 110, y: 120 } },
      kneeR: { parent: 'hipR', pivot: { x: 110, y: 160 } },
    },
    parts: [
      { shape: { type: 'rect', id: 'body', x: 80, y: 60, width: 40, height: 60, style: { fill: '#3366ff' } } },
      { joint: 'head', shape: { type: 'ellipse', id: 'face', x: 100, y: 40, width: 40, height: 40, style: { fill: '#ffcc99' } } },
      { joint: 'hipL', shape: seg('thighL', 90, 120) },
      { joint: 'kneeL', shape: seg('shinL', 90, 160) },
      { joint: 'hipR', shape: seg('thighR', 110, 120) },
      { joint: 'kneeR', shape: seg('shinR', 110, 160) },
    ],
    swaps: {
      eyes: {
        joint: 'head',
        default: 'open',
        options: {
          open: { type: 'rect', x: 90, y: 34, width: 20, height: 8, style: { fill: '#00aa00' } },
          closed: { type: 'rect', x: 90, y: 37, width: 20, height: 2, style: { fill: '#ff0000' } },
        },
      },
    },
  };
}

function ids(o: ShortObject, out: string[] = []): string[] {
  if (o.id) out.push(o.id);
  if (o.type === 'group') for (const c of o.children) ids(c, out);
  return out;
}

const doc = (g: ShortGroup, duration = 2): ShortDoc => ({ meta: { width: 200, height: 220, fps: 24, duration }, objects: [g] });

describe('buildCharacter', () => {
  it('builds nested joint groups with rig-prefixed, unique ids', () => {
    const g = buildCharacter(rig());
    expect(g.id).toBe('bob');
    const all = ids(g);
    expect(new Set(all).size).toBe(all.length);
    expect(all).toEqual(
      expect.arrayContaining(['bob:body', 'bob:head', 'bob:face', 'bob:eyes.open', 'bob:eyes.closed', 'bob:hipL', 'bob:kneeL', 'bob:shinL']),
    );
    const hipL = g.children.find((c) => c.id === 'bob:hipL') as ShortGroup;
    expect(hipL.type).toBe('group');
    expect(hipL.anchor).toEqual({ x: 90, y: 120 });
    expect(hipL.children.map((c) => c.id)).toEqual(['bob:thighL', 'bob:kneeL']);
  });

  it('compiles to a project that passes the schema and validate with no errors', () => {
    const g = buildCharacter(rig(), { keys: [...walkCycleKeys({ hipL: 'hipL', kneeL: 'kneeL', hipR: 'hipR', kneeR: 'kneeR' }, { steps: 2 }), ...blinkKeys('eyes', [0.7])] });
    const d = doc(g);
    expect(checkShortDoc(d)).toEqual([]);
    const p = compileShort(d);
    expect(validateProject(p).filter((i) => i.severity === 'error')).toEqual([]);
    // the knee hangs from the hip group
    const knee = p.objects.find((o) => o.id === 'bob:kneeL')!;
    expect(knee.parentId).toBe('bob:hipL');
  });

  it('two characters from one rig do not collide', () => {
    const d: ShortDoc = { meta: { width: 200, height: 220 }, objects: [buildCharacter(rig('a')), buildCharacter(rig('b'))] };
    const p = compileShort(d);
    expect(validateProject(p).filter((i) => i.severity === 'error')).toEqual([]);
    expect(p.objects.filter((o) => o.id.startsWith('a:')).length).toBe(p.objects.filter((o) => o.id.startsWith('b:')).length);
  });

  it('keys each joint property only where a key mentions it (independent motions merge)', () => {
    const g = buildCharacter(rig(), {
      keys: [
        { t: 0, joints: { head: { rotation: 0 } } },
        { t: 1, joints: { head: { rotation: 20 } } },
        { t: 0.5, joints: { hipL: { rotation: -10 } } },
        { t: 1.5, joints: { hipL: { rotation: 10 } } },
      ],
    });
    const head = g.children.find((c) => c.id === 'bob:head') as ShortGroup;
    const hip = g.children.find((c) => c.id === 'bob:hipL') as ShortGroup;
    expect(head.animate?.rotation?.map((k) => k.t)).toEqual([0, 1]);
    expect(hip.animate?.rotation?.map((k) => k.t)).toEqual([0.5, 1.5]);
    expect(head.animate?.x).toBeUndefined();
    // rotation tracks are raw so -170 -> 170 turns the long way, as written
    expect(head.animate?.rotation?.every((k) => k.rotationMode === 'raw')).toBe(true);
    const p = compileShort(doc(g));
    const headObj = p.objects.find((o) => o.id === 'bob:head')!;
    expect(sampleObject(headObj, 0.5).rotation).toBeGreaterThan(0);
    expect(sampleObject(headObj, 0.5).rotation).toBeLessThan(20);
  });

  it('a constant pose becomes a base value, not a track', () => {
    const g = buildCharacter(rig(), { keys: [{ t: 0, joints: { head: { rotation: 15 } } }] });
    const head = g.children.find((c) => c.id === 'bob:head') as ShortGroup;
    expect(head.base).toEqual({ rotation: 15 });
    expect(head.animate).toBeUndefined();
  });

  it('swaps show one option at a time and cross-fade into each change', () => {
    const g = buildCharacter(rig(), { keys: blinkKeys('eyes', [1], { hold: 0.25 }) });
    const p = compileShort(doc(g));
    const open = p.objects.find((o) => o.id === 'bob:eyes.open')!;
    const closed = p.objects.find((o) => o.id === 'bob:eyes.closed')!;
    const at = (t: number) => [sampleObject(open, t).opacity, sampleObject(closed, t).opacity];
    expect(at(0.5)).toEqual([1, 0]);
    expect(at(1.1)).toEqual([0, 1]);
    expect(at(1.5)).toEqual([1, 0]);
    const mid = at(1 - 1 / 48);
    expect(mid[0]).toBeGreaterThan(0);
    expect(mid[0]).toBeLessThan(1);
  });

  it('a swap with no keys stays on its default without any track', () => {
    const g = buildCharacter(rig());
    const head = g.children.find((c) => c.id === 'bob:head') as ShortGroup;
    const closed = head.children.find((c) => c.id === 'bob:eyes.closed') as ShortShape;
    expect(closed.base).toEqual({ opacity: 0 });
    expect(closed.animate).toBeUndefined();
  });

  it('renders the shown swap in Node', () => {
    const g = buildCharacter(rig(), { keys: blinkKeys('eyes', [1], { hold: 0.5 }) });
    const p = compileShort(doc(g));
    const px = (t: number) => {
      const { width, pixels } = renderFrameRgba(p, t);
      const i = (38 * width + 100) * 4;
      return [pixels[i], pixels[i + 1], pixels[i + 2]];
    };
    const [r0, g0] = px(0.25);
    expect(g0).toBeGreaterThan(r0); // green open eyes
    const [r1, g1] = px(1.25);
    expect(r1).toBeGreaterThan(g1); // red closed eyes
  });

  it('round-trips through decompile', () => {
    const g = buildCharacter(rig(), { keys: [{ t: 0, joints: { hipL: { rotation: -170 } } }, { t: 1, joints: { hipL: { rotation: 170 } } }] });
    const p = compileShort(doc(g));
    const again = compileShort(decompileProject(p));
    const hip = again.objects.find((o) => o.id === 'bob:hipL')!;
    expect(sampleObject(hip, 0.5).rotation).toBeCloseTo(0, 5);
  });

  it('refuses bad rigs and keys with a clear message', () => {
    const r = rig();
    expect(() => buildCharacter({ ...r, joints: { ...r.joints, kneeL: { parent: 'nope', pivot: { x: 0, y: 0 } } } })).toThrow(/unknown joint "nope"/);
    expect(() => buildCharacter({ ...r, parts: [...r.parts, { shape: { type: 'rect', id: 'head', x: 0, y: 0, width: 1, height: 1 } }] })).toThrow(/"head" is used twice/);
    expect(() => buildCharacter(r, { keys: [{ t: 1, swaps: { eyes: 'wink' } }] })).toThrow(/no option "wink"/);
    expect(() => buildCharacter(r, { keys: [{ t: 1, swaps: { mouth: 'O' } }] })).toThrow(/unknown swap "mouth"/);
    expect(() =>
      buildCharacter({ ...r, joints: { ...r.joints, hipL: { parent: 'kneeL', pivot: { x: 0, y: 0 } } } }),
    ).toThrow(/its own ancestor/);
  });
});

describe('performance helpers', () => {
  it('walkCycleKeys alternates contact and passing poses with a bob', () => {
    const keys = walkCycleKeys({ hipL: 'hl', kneeL: 'kl', hipR: 'hr', kneeR: 'kr', shoulderL: 'sl' }, { steps: 2, stepTime: 0.5, hipSwing: 20, bob: 5 });
    expect(keys.map((k) => k.t)).toEqual([0, 0.25, 0.5, 0.75, 1]);
    expect(keys[0].joints!.hl.rotation).toBe(-20);
    expect(keys[0].joints!.hr.rotation).toBe(20);
    expect(keys[1].root!.y).toBe(-5);
    expect(keys[2].joints!.hl.rotation).toBe(20);
    expect(keys[0].joints!.sl.rotation).toBe(20);
  });

  it('bounceInKeys lands and settles at rest', () => {
    const keys = bounceInKeys({ at: 1, duration: 1, height: 100 });
    expect(keys[0]).toMatchObject({ t: 1, root: { y: -100, opacity: 0 } });
    expect(keys[keys.length - 1]).toMatchObject({ t: 2, root: { y: 0, scaleX: 1, scaleY: 1 } });
  });

  it('textToVisemes maps letters to mouth shapes and rests at pauses', () => {
    const v = textToVisemes('Moo, fee!', { rate: 10 });
    expect(v.map((x) => x.viseme)).toEqual(['MBP', 'U', 'rest', 'FV', 'E', 'rest']);
    expect(v[0].t).toBe(0);
    expect(v[1].t).toBe(0.1);
    expect(v.every((x, i) => i === 0 || x.t > v[i - 1].t)).toBe(true);
  });

  it('lipSyncTextKeys keys a mouth slot, with optional names', () => {
    const keys = lipSyncTextKeys('mouth', 'ma', { names: { MBP: 'closed', AI: 'open' } });
    expect(keys.map((k) => k.swaps!.mouth)).toEqual(['closed', 'open', 'rest']);
  });
});

describe('twoLinkIK', () => {
  const end = (root: { x: number; y: number }, [l1, l2]: [number, number], [a, b]: [number, number]) => {
    // rotation 0 hangs straight down; positive is clockwise on screen (y down)
    const r = (deg: number) => (deg * Math.PI) / 180;
    const u = r(a) + Math.PI / 2;
    const f = u + r(b);
    return { x: root.x + l1 * Math.cos(u) + l2 * Math.cos(f), y: root.y + l1 * Math.sin(u) + l2 * Math.sin(f) };
  };

  it('puts the end on a reachable target, bending either way', () => {
    const root = { x: 0, y: 0 };
    const target = { x: 30, y: 50 };
    for (const bend of ['left', 'right'] as const) {
      const angles = twoLinkIK(root, [40, 40], target, bend);
      const e = end(root, [40, 40], angles);
      expect(e.x).toBeCloseTo(30, 4);
      expect(e.y).toBeCloseTo(50, 4);
    }
    const [, kneeL] = twoLinkIK(root, [40, 40], target, 'left');
    const [, kneeR] = twoLinkIK(root, [40, 40], target, 'right');
    expect(Math.sign(kneeL)).toBe(-Math.sign(kneeR));
  });

  it('reaches straight toward an out-of-reach target', () => {
    const [a, b] = twoLinkIK({ x: 0, y: 0 }, [40, 40], { x: 0, y: 500 });
    expect(Math.abs(a)).toBeLessThan(0.1);
    expect(Math.abs(b)).toBeLessThan(0.1);
  });

  it('is at rest for a target straight below at full reach', () => {
    const [a, b] = twoLinkIK({ x: 10, y: 10 }, [30, 20], { x: 10, y: 60 });
    expect(Math.abs(a)).toBeLessThan(0.5);
    expect(Math.abs(b)).toBeLessThan(0.5);
  });
});

describe('pathFromSvg', () => {
  it('reads lines and curves into nodes, folding a closing duplicate', () => {
    const p = pathFromSvg('M0 0 L10 0 C10 5 5 10 0 10 Z');
    expect(p.closed).toBe(true);
    expect(p.nodes.map((n) => n.anchor)).toEqual([{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 0, y: 10 }]);
    expect(p.nodes[1].out).toEqual({ x: 0, y: 5 });
    expect(p.nodes[2].in).toEqual({ x: 5, y: 0 });
  });

  it('scales then offsets, and keeps relative commands', () => {
    const p = pathFromSvg('m1 1 l2 0', { scale: 10, dx: 5, dy: 0 });
    expect(p.closed).toBe(false);
    expect(p.nodes.map((n) => n.anchor)).toEqual([{ x: 15, y: 10 }, { x: 35, y: 10 }]);
  });

  it('turns a quadratic into the equivalent cubic handles', () => {
    const p = pathFromSvg('M0 0 Q 15 15 30 0');
    expect(p.nodes[0].out).toEqual({ x: 10, y: 10 });
    expect(p.nodes[1].in).toEqual({ x: -10, y: 10 });
  });
});
