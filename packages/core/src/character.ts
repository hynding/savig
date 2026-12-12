/** Character rigs for agents (roadmap 15 slice 6, spec 2026-12-12-agent-tooling): the helpers the
 *  sugar-caddy generator grew, as a supported library. A rig is drawn once as named parts hung on
 *  named joints (groups with pivots), plus "swaps" (alternative drawings for one slot, like mouth
 *  shapes or eye states, one shown at a time). A performance is a list of timed keys that turn
 *  joints and pick swaps; each joint property and swap slot is keyed only where a key mentions
 *  it, so independent motions (a walk, a blink, a head turn) merge without disturbing each other.
 *
 *  `buildCharacter` returns a ShortDoc group, so the result goes through the same compiler, schema
 *  and validator as any doc; every id is prefixed with the rig id, so two characters (or one per
 *  scene) never collide. Pure; no project needed. */
import type { Easing, PathData, PathNode } from '@savig/engine';
import { parsePathD } from '@savig/engine';
import type { ShortAnimate, ShortGroup, ShortKeyframe, ShortObject, ShortShape } from './dsl';

// ---------- paths ----------

/** SVG path data (`d`: any absolute or relative commands; arcs become straight segments) as
 *  Savig PathData, optionally scaled about 0,0 and then offset. One subpath. */
export function pathFromSvg(d: string, opts: { dx?: number; dy?: number; scale?: number } = {}): PathData {
  const { dx = 0, dy = 0, scale = 1 } = opts;
  const pt = (x: number, y: number) => ({ x: dx + x * scale, y: dy + y * scale });
  const nodes: PathNode[] = [];
  let closed = false;
  for (const c of parsePathD(d)) {
    if (c.type === 'Z') {
      closed = true;
      break;
    }
    if (c.type === 'M' && nodes.length) break; // first subpath only
    if (c.type === 'M' || c.type === 'L' || c.type === 'A') nodes.push({ anchor: pt(c.x, c.y) });
    else if (c.type === 'C' || c.type === 'Q') {
      const prev = nodes[nodes.length - 1];
      if (!prev) continue;
      const p = pt(c.x, c.y);
      const [c1, c2] =
        c.type === 'C'
          ? [pt(c.x1, c.y1), pt(c.x2, c.y2)]
          : (() => {
              const q = pt(c.x1, c.y1);
              return [
                { x: prev.anchor.x + (2 / 3) * (q.x - prev.anchor.x), y: prev.anchor.y + (2 / 3) * (q.y - prev.anchor.y) },
                { x: p.x + (2 / 3) * (q.x - p.x), y: p.y + (2 / 3) * (q.y - p.y) },
              ];
            })();
      prev.out = { x: c1.x - prev.anchor.x, y: c1.y - prev.anchor.y };
      nodes.push({ anchor: p, in: { x: c2.x - p.x, y: c2.y - p.y } });
    }
  }
  // A closed path whose last node repeats the first: fold the duplicate.
  if (closed && nodes.length > 2) {
    const a = nodes[0].anchor;
    const b = nodes[nodes.length - 1].anchor;
    if (Math.abs(a.x - b.x) < 0.01 && Math.abs(a.y - b.y) < 0.01) {
      const last = nodes.pop()!;
      if (last.in) nodes[0].in = last.in;
    }
  }
  return { nodes, closed };
}

// ---------- IK ----------

/** Two-link inverse kinematics: the rotations (degrees, clockwise, as Savig rotates) of an upper
 *  segment and of the lower one relative to it that put the end at `target`, for segments that
 *  hang straight down at rest (rotation 0). `bend` picks which way the middle joint points:
 *  'left' or 'right' of the line from root to target (as seen on screen). Out-of-reach targets
 *  are reached for in a straight line. */
export function twoLinkIK(
  root: { x: number; y: number },
  lengths: [number, number],
  target: { x: number; y: number },
  bend: 'left' | 'right' = 'left',
): [number, number] {
  const [l1, l2] = lengths;
  const dx = target.x - root.x;
  const dy = target.y - root.y;
  const d = Math.max(1e-6, Math.min(Math.hypot(dx, dy), l1 + l2 - 1e-6, Math.max(Math.abs(l1 - l2) + 1e-6, Math.hypot(dx, dy))));
  const a = Math.atan2(dy, dx);
  const cosB = (l1 * l1 + d * d - l2 * l2) / (2 * l1 * d);
  const b = Math.acos(Math.max(-1, Math.min(1, cosB)));
  // Screen y points down, so a positive offset turns clockwise: 'right' of the root->target line.
  const u = bend === 'right' ? a + b : a - b;
  const ex = root.x + l1 * Math.cos(u);
  const ey = root.y + l1 * Math.sin(u);
  const tx = root.x + d * Math.cos(a);
  const ty = root.y + d * Math.sin(a);
  const f = Math.atan2(ty - ey, tx - ex);
  const deg = (r: number) => (r * 180) / Math.PI;
  const norm = (v: number) => ((((v + 180) % 360) + 360) % 360) - 180;
  return [norm(deg(u) - 90), norm(deg(f) - deg(u))];
}

// ---------- rigs ----------

export interface CharacterJoint {
  /** The joint this one hangs from (absent = the character's root). */
  parent?: string;
  /** Where it turns and scales, in the character's drawing space. */
  pivot: { x: number; y: number };
  name?: string;
}

export interface CharacterRig {
  /** Prefix for every id in the built character (`<id>:<joint or part>`); unique per character. */
  id: string;
  name?: string;
  /** Pivot of the whole character (default: the content's bounding-box centre). */
  pivot?: { x: number; y: number };
  joints?: Record<string, CharacterJoint>;
  /** Drawings, back to front. Each part needs an `id`; `joint` hangs it on a joint. */
  parts: Array<{ joint?: string; shape: ShortShape }>;
  /** Alternative drawings for one slot, one shown at a time (mouths, eyes, hands). Drawn after the
   *  parts, in order; `default` shows at time 0 unless a key says otherwise. */
  swaps?: Record<string, { joint?: string; options: Record<string, ShortShape>; default: string }>;
}

export interface JointPose {
  rotation?: number;
  x?: number;
  y?: number;
  scaleX?: number;
  scaleY?: number;
}

export interface CharacterKey {
  /** Seconds. */
  t: number;
  joints?: Record<string, JointPose>;
  /** Slot -> option to show from this time on. */
  swaps?: Record<string, string>;
  /** The whole character (root group) at this key. */
  root?: JointPose & { opacity?: number };
  /** Easing of the segments that END at this key (default easeInOut). */
  easing?: Easing;
}

export interface BuildCharacterOpts {
  keys?: CharacterKey[];
  /** Seconds a swap takes to cross-fade, ending at its key (default 1/24 s, one frame at 24 fps). */
  swapBlend?: number;
}

const JOINT_PROPS = ['rotation', 'x', 'y', 'scaleX', 'scaleY'] as const;
const REST: Record<(typeof JOINT_PROPS)[number] | 'opacity', number> = { rotation: 0, x: 0, y: 0, scaleX: 1, scaleY: 1, opacity: 1 };

function trackFor(points: Array<{ t: number; v: number; easing?: Easing }>, prop: string): { base?: number; animate?: ShortKeyframe[] } {
  if (points.length === 0) return {};
  const sorted = [...points].sort((a, b) => a.t - b.t);
  const values = new Set(sorted.map((p) => p.v));
  if (values.size === 1) return sorted[0].v === REST[prop as keyof typeof REST] ? {} : { base: sorted[0].v };
  return {
    animate: sorted.map((p) => ({
      t: p.t,
      value: p.v,
      easing: p.easing ?? 'easeInOut',
      ...(prop === 'rotation' ? { rotationMode: 'raw' as const } : {}),
    })),
  };
}

function withMotion(shape: ShortShape | ShortGroup, base: Record<string, number>, animate: ShortAnimate): ShortShape | ShortGroup {
  const out = { ...shape } as { base?: Record<string, number>; animate?: ShortAnimate };
  if (Object.keys(base).length) out.base = { ...(out.base ?? {}), ...base };
  if (Object.keys(animate).length) out.animate = { ...(out.animate ?? {}), ...animate };
  return out as unknown as ShortShape | ShortGroup;
}

/** Build a rig plus its performance as one ShortDoc group (put it in `objects` or a scene). */
export function buildCharacter(rig: CharacterRig, opts: BuildCharacterOpts = {}): ShortGroup {
  const keys = [...(opts.keys ?? [])].sort((a, b) => a.t - b.t);
  const joints = rig.joints ?? {};
  const swaps = rig.swaps ?? {};
  const blend = Math.max(0, opts.swapBlend ?? 1 / 24);
  const pid = (local: string) => `${rig.id}:${local}`;

  // ----- checks -----
  if (!rig.id) throw new Error('buildCharacter: the rig needs an id');
  const names = new Set<string>();
  const claim = (n: string, what: string) => {
    if (names.has(n)) throw new Error(`buildCharacter: "${n}" is used twice (${what}); joint, part and swap option ids must all differ`);
    names.add(n);
  };
  for (const j of Object.keys(joints)) claim(j, 'joint');
  for (const p of rig.parts) {
    if (!p.shape.id) throw new Error('buildCharacter: every part needs an id');
    claim(p.shape.id, 'part');
  }
  for (const [slot, s] of Object.entries(swaps)) {
    if (!(s.default in s.options)) throw new Error(`buildCharacter: swap "${slot}" has no option "${s.default}" for its default`);
    for (const opt of Object.keys(s.options)) claim(`${slot}.${opt}`, `swap option`);
  }
  const needJoint = (j: string | undefined, what: string) => {
    if (j !== undefined && !(j in joints)) throw new Error(`buildCharacter: ${what} names an unknown joint "${j}"`);
  };
  for (const [j, def] of Object.entries(joints)) {
    needJoint(def.parent, `joint "${j}"`);
    for (let p = def.parent, seen = new Set([j]); p; p = joints[p]?.parent) {
      if (seen.has(p)) throw new Error(`buildCharacter: joint "${j}" is its own ancestor`);
      seen.add(p);
    }
  }
  for (const p of rig.parts) needJoint(p.joint, `part "${p.shape.id}"`);
  for (const [slot, s] of Object.entries(swaps)) needJoint(s.joint, `swap "${slot}"`);
  for (const k of keys) {
    for (const j of Object.keys(k.joints ?? {})) needJoint(j, `a key at ${k.t}s`);
    for (const [slot, opt] of Object.entries(k.swaps ?? {})) {
      if (!swaps[slot]) throw new Error(`buildCharacter: a key at ${k.t}s names an unknown swap "${slot}"`);
      if (!(opt in swaps[slot].options)) throw new Error(`buildCharacter: swap "${slot}" has no option "${opt}" (has ${Object.keys(swaps[slot].options).join(', ')})`);
    }
  }

  // ----- drawings, by joint -----
  const byJoint = new Map<string | undefined, ShortObject[]>();
  const put = (joint: string | undefined, o: ShortObject) => byJoint.set(joint, [...(byJoint.get(joint) ?? []), o]);
  for (const p of rig.parts) put(p.joint, { ...p.shape, id: pid(p.shape.id!) } as ShortShape);
  for (const [slot, s] of Object.entries(swaps)) {
    const changes = keys.filter((k) => k.swaps?.[slot] !== undefined).map((k) => ({ t: k.t, opt: k.swaps![slot] }));
    for (const [opt, shape] of Object.entries(s.options)) {
      let shown = s.default === opt ? 1 : 0;
      const start = shown;
      const pts: Array<{ t: number; v: number; easing?: Easing }> = [];
      for (const c of changes) {
        const next = c.opt === opt ? 1 : 0;
        if (c.t === 0) {
          shown = next;
          pts.length = 0;
          continue;
        }
        if (next === shown) continue;
        pts.push({ t: Math.max(0, pts.length ? pts[pts.length - 1].t : 0, c.t - blend), v: shown, easing: 'linear' }, { t: c.t, v: next, easing: 'linear' });
        shown = next;
      }
      const first = changes.find((c) => c.t === 0);
      const initial = first ? (first.opt === opt ? 1 : 0) : start;
      const all = pts.length ? [{ t: 0, v: initial, easing: 'linear' as Easing }, ...pts] : [];
      const tr = all.length ? trackFor(all, 'opacity') : {};
      const base = { opacity: initial, ...(tr.base !== undefined ? { opacity: tr.base } : {}) };
      put(s.joint, withMotion({ ...shape, id: pid(`${slot}.${opt}`), name: shape.name ?? `${slot}: ${opt}` } as ShortShape, base, tr.animate ? { opacity: tr.animate } : {}));
    }
  }

  // ----- joints, as nested groups -----
  const jointMotion = (pick: (k: CharacterKey) => (JointPose & { opacity?: number }) | undefined, props: readonly string[]) => {
    const base: Record<string, number> = {};
    const animate: ShortAnimate = {};
    for (const prop of props) {
      const pts = keys
        .map((k) => ({ k, v: (pick(k) as Record<string, number> | undefined)?.[prop] }))
        .filter((x): x is { k: CharacterKey; v: number } => typeof x.v === 'number')
        .map(({ k, v }) => ({ t: k.t, v, easing: k.easing }));
      const tr = trackFor(pts, prop);
      if (tr.base !== undefined) base[prop] = tr.base;
      if (tr.animate) (animate as Record<string, ShortKeyframe[]>)[prop] = tr.animate;
    }
    return { base, animate };
  };
  const childrenOf = (parent: string | undefined): ShortObject[] => {
    const own = byJoint.get(parent) ?? [];
    const sub = Object.entries(joints)
      .filter(([, def]) => def.parent === parent)
      .map(([j, def]) => {
        const { base, animate } = jointMotion((k) => k.joints?.[j], JOINT_PROPS);
        const children = childrenOf(j);
        if (!children.length) throw new Error(`buildCharacter: joint "${j}" has nothing on it`);
        return withMotion({ type: 'group', id: pid(j), name: def.name ?? j, anchor: { x: def.pivot.x, y: def.pivot.y }, children }, base, animate) as ShortGroup;
      });
    return [...own, ...sub];
  };
  const children = childrenOf(undefined);
  if (!children.length) throw new Error('buildCharacter: the rig draws nothing');
  const rootMotion = jointMotion((k) => k.root, [...JOINT_PROPS, 'opacity']);
  return withMotion(
    { type: 'group', id: rig.id, name: rig.name ?? rig.id, ...(rig.pivot ? { anchor: { x: rig.pivot.x, y: rig.pivot.y } } : {}), children },
    rootMotion.base,
    rootMotion.animate,
  ) as ShortGroup;
}

// ---------- performances ----------

/** Blink keys: `slot` shows `closed` briefly at each time, then `open` again. */
export function blinkKeys(slot: string, times: number[], opts: { open?: string; closed?: string; hold?: number } = {}): CharacterKey[] {
  const open = opts.open ?? 'open';
  const closed = opts.closed ?? 'closed';
  const hold = opts.hold ?? 0.1;
  return times.flatMap((t) => [
    { t, swaps: { [slot]: closed } },
    { t: t + hold, swaps: { [slot]: open } },
  ]);
}

export interface WalkJoints {
  hipL: string;
  kneeL: string;
  hipR: string;
  kneeR: string;
  /** Optional arm swing, opposite to the legs. */
  shoulderL?: string;
  shoulderR?: string;
}

/** A walk cycle: legs swing (hip ± `hipSwing`°), knees bend on the passing pose, arms counter
 *  swing, and the character root bobs `bob` px twice per cycle. `steps` steps of `stepTime` s
 *  starting at `start`. Positive rotation = clockwise on screen, so for a character facing right
 *  pass a positive swing, facing left a negative one. */
export function walkCycleKeys(
  joints: WalkJoints,
  opts: { start?: number; steps?: number; stepTime?: number; hipSwing?: number; kneeBend?: number; armSwing?: number; bob?: number } = {},
): CharacterKey[] {
  const start = opts.start ?? 0;
  const steps = Math.max(1, Math.floor(opts.steps ?? 4));
  const step = opts.stepTime ?? 0.5;
  const hip = opts.hipSwing ?? 25;
  const knee = opts.kneeBend ?? 35;
  const arm = opts.armSwing ?? 20;
  const bob = opts.bob ?? 4;
  const keys: CharacterKey[] = [];
  for (let i = 0; i <= steps * 2; i++) {
    const t = start + (i * step) / 2;
    const contact = i % 2 === 0; // contact pose: legs apart; passing pose: legs together, knee up
    const leftForward = Math.floor(i / 2) % 2 === 0;
    const s = leftForward ? 1 : -1;
    const legs: Record<string, JointPose> = contact
      ? { [joints.hipL]: { rotation: -hip * s }, [joints.hipR]: { rotation: hip * s }, [joints.kneeL]: { rotation: 0 }, [joints.kneeR]: { rotation: 0 } }
      : {
          [joints.hipL]: { rotation: 0 },
          [joints.hipR]: { rotation: 0 },
          [joints.kneeL]: { rotation: leftForward ? 0 : knee },
          [joints.kneeR]: { rotation: leftForward ? knee : 0 },
        };
    if (joints.shoulderL) legs[joints.shoulderL] = { rotation: contact ? arm * s : 0 };
    if (joints.shoulderR) legs[joints.shoulderR] = { rotation: contact ? -arm * s : 0 };
    keys.push({ t, joints: legs, root: { y: contact ? 0 : -bob }, easing: 'easeInOut' });
  }
  return keys;
}

/** A bounce-in on the whole character: drops from `height` px above, squashes on landing, then
 *  settles. Starts at `at` and lasts `duration` s. */
export function bounceInKeys(opts: { at?: number; duration?: number; height?: number; squash?: number } = {}): CharacterKey[] {
  const at = opts.at ?? 0;
  const d = opts.duration ?? 0.8;
  const h = opts.height ?? 120;
  const sq = opts.squash ?? 0.2;
  return [
    { t: at, root: { y: -h, scaleX: 1, scaleY: 1, opacity: 0 } },
    { t: at + d * 0.1, root: { opacity: 1 }, easing: 'linear' },
    { t: at + d * 0.45, root: { y: 0, scaleX: 1, scaleY: 1 }, easing: 'easeIn' },
    { t: at + d * 0.6, root: { scaleX: 1 + sq, scaleY: 1 - sq }, easing: 'easeOut' },
    { t: at + d * 0.8, root: { y: -h * 0.12, scaleX: 1 - sq / 2, scaleY: 1 + sq / 2 }, easing: 'easeOut' },
    { t: at + d, root: { y: 0, scaleX: 1, scaleY: 1 }, easing: 'easeIn' },
  ];
}

// ---------- lip sync from text ----------

/** Mouth shapes used by `textToVisemes`, matching the vowel lip-sync poses. */
export type Viseme = 'rest' | 'MBP' | 'AI' | 'E' | 'O' | 'U' | 'FV';

const LETTER_VISEME: Record<string, Viseme> = {
  a: 'AI', i: 'AI', y: 'E', e: 'E', o: 'O', u: 'U', w: 'U', q: 'U',
  m: 'MBP', b: 'MBP', p: 'MBP', f: 'FV', v: 'FV',
  c: 'E', d: 'E', g: 'E', h: 'AI', j: 'E', k: 'E', l: 'E', n: 'E', r: 'O', s: 'E', t: 'E', x: 'E', z: 'E',
};

/** Rough mouth shapes for a line of dialogue, without audio: one viseme per letter group, timed
 *  at `rate` letters per second (default 14, about conversational speech) from `start`, with a
 *  pause at punctuation and `rest` between words and at the end. Consecutive repeats merge.
 *  Good enough for cartoon dialogue; for real audio use lip_sync. */
export function textToVisemes(text: string, opts: { start?: number; rate?: number } = {}): Array<{ t: number; viseme: Viseme }> {
  const rate = Math.max(1, opts.rate ?? 14);
  let t = opts.start ?? 0;
  const out: Array<{ t: number; viseme: Viseme }> = [];
  const push = (v: Viseme) => {
    if (out.length && out[out.length - 1].viseme === v) return;
    out.push({ t: Math.round(t * 1000) / 1000, viseme: v });
  };
  const lower = text.toLowerCase();
  for (let i = 0; i < lower.length; i++) {
    const ch = lower[i];
    if (/[a-z]/.test(ch)) {
      // Digraphs: "th", "sh", "ch" read as E; "oo" as U; "ph" as FV.
      const pair = lower.slice(i, i + 2);
      if (pair === 'th' || pair === 'sh' || pair === 'ch') {
        push('E');
        i++;
        t += 2 / rate;
        continue;
      }
      if (pair === 'oo') {
        push('U');
        i++;
        t += 2 / rate;
        continue;
      }
      if (pair === 'ph') {
        push('FV');
        i++;
        t += 2 / rate;
        continue;
      }
      push(LETTER_VISEME[ch] ?? 'E');
      t += 1 / rate;
    } else if (/[.,!?;:]/.test(ch)) {
      push('rest');
      t += 4 / rate;
    } else if (/\s/.test(ch)) {
      push('rest');
      t += 0.5 / rate;
    }
  }
  push('rest');
  return out;
}

/** `textToVisemes` as swap keys for a mouth slot whose options are named by viseme (or mapped
 *  through `names`, e.g. { AI: 'open', MBP: 'closed' }). */
export function lipSyncTextKeys(slot: string, text: string, opts: { start?: number; rate?: number; names?: Partial<Record<Viseme, string>> } = {}): CharacterKey[] {
  return textToVisemes(text, opts).map(({ t, viseme }) => ({ t, swaps: { [slot]: opts.names?.[viseme] ?? viseme } }));
}
