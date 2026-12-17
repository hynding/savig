import { describe, expect, it, vi } from 'vitest';
import { createSession, type SessionHost } from './session';
import {
  createProject,
  createSceneObject,
  createVectorAsset,
  createTextAsset,
  createSymbolAsset,
} from '../project';
import type { Behavior, InteractionModel, Project, Scene, SceneObject } from '../types';

function fakeHost(overrides: Partial<SessionHost> = {}): SessionHost & { calls: string[]; time: number; playing: boolean } {
  const state = {
    calls: [] as string[],
    time: 0,
    playing: false,
  };
  const host: SessionHost & { calls: string[]; time: number; playing: boolean } = {
    calls: state.calls,
    get time() {
      return state.time;
    },
    set time(v: number) {
      state.time = v;
    },
    get playing() {
      return state.playing;
    },
    set playing(v: boolean) {
      state.playing = v;
    },
    play: () => {
      state.playing = true;
      state.calls.push('play');
    },
    pause: () => {
      state.playing = false;
      state.calls.push('pause');
    },
    seek: (t: number) => {
      state.time = t;
      state.calls.push(`seek:${t}`);
    },
    now: () => state.time,
    random: () => 0.5,
    warn: (m: string) => {
      state.calls.push(`warn:${m}`);
    },
    ...overrides,
  };
  return host;
}

const rect = createVectorAsset('rect');

function withBehaviors(objects: SceneObject[], interactions?: InteractionModel, assets: Project['assets'] = [rect]): Project {
  return { ...createProject(), assets, objects, interactions };
}

function behaviorObject(id: string, behaviors: Behavior[]): SceneObject {
  return createSceneObject(rect.id, { id, behaviors });
}

describe('createSession — guards', () => {
  it('guard true fires action; guard false / eval-error / non-boolean skips THAT action, later actions still run', () => {
    const obj = behaviorObject('o1', [
      {
        id: 'b1',
        event: 'click',
        actions: [
          { kind: 'setVar', args: { name: 'a', value: '1' }, if: 'true' },
          { kind: 'setVar', args: { name: 'b', value: '1' }, if: 'false' },
          { kind: 'setVar', args: { name: 'c', value: '1' }, if: 'nope(' }, // parse error
          { kind: 'setVar', args: { name: 'd', value: '1' }, if: 'unknownVar' }, // eval error
          { kind: 'setVar', args: { name: 'e', value: '1' }, if: '1' }, // non-boolean
          { kind: 'setVar', args: { name: 'f', value: '1' } }, // no guard, always runs
        ],
      },
    ]);
    const project = withBehaviors([obj]);
    const host = fakeHost();
    const session = createSession(project, host);

    session.firePointer('click', ['o1']);

    const vars = session.vars();
    expect(vars.get('a')).toBe(1);
    expect(vars.has('b')).toBe(false);
    expect(vars.has('c')).toBe(false);
    expect(vars.has('d')).toBe(false);
    expect(vars.has('e')).toBe(false);
    expect(vars.get('f')).toBe(1);
  });
});

describe('createSession — chain walk', () => {
  it('behavior on a group fires when a leaf chain is passed; nearest-first order; array order within object', () => {
    // Ordering via string-concat onto a shared 'order' variable.
    const leaf = createSceneObject(rect.id, {
      id: 'leaf',
      parentId: 'g1',
      behaviors: [
        {
          id: 'b-leaf-1',
          event: 'click',
          actions: [{ kind: 'setVar', args: { name: 'order', value: 'order + "leaf1"' } }],
        },
        {
          id: 'b-leaf-2',
          event: 'click',
          actions: [{ kind: 'setVar', args: { name: 'order', value: 'order + ",leaf2"' } }],
        },
      ],
    });
    const group = createSceneObject('', {
      id: 'g1',
      isGroup: true,
      behaviors: [
        {
          id: 'b-group',
          event: 'click',
          actions: [{ kind: 'setVar', args: { name: 'order', value: 'order + ",group"' } }],
        },
      ],
    });
    const interactions: InteractionModel = { variables: [{ name: 'order', initial: '' }] };
    const project = withBehaviors([leaf, group], interactions);
    const host = fakeHost();
    const session = createSession(project, host);

    session.firePointer('click', ['leaf', 'g1']);

    expect(session.vars().get('order')).toBe('leaf1,leaf2,group');
  });
});

describe('createSession — vars', () => {
  it('undeclared setVar creates; reset() restores declared initials and deletes dynamics', () => {
    const obj = behaviorObject('o1', [
      {
        id: 'b1',
        event: 'click',
        actions: [
          { kind: 'setVar', args: { name: 'declared', value: '"changed"' } },
          { kind: 'setVar', args: { name: 'dynamic', value: '42' } },
        ],
      },
    ]);
    const interactions: InteractionModel = { variables: [{ name: 'declared', initial: 'init' }] };
    const project = withBehaviors([obj], interactions);
    const host = fakeHost();
    const session = createSession(project, host);

    session.firePointer('click', ['o1']);
    expect(session.vars().get('declared')).toBe('changed');
    expect(session.vars().get('dynamic')).toBe(42);

    session.reset();
    expect(session.vars().get('declared')).toBe('init');
    expect(session.vars().has('dynamic')).toBe(false);
  });
});

describe('createSession — overrides', () => {
  it('hide then show yields explicit hidden:false entry', () => {
    const obj = behaviorObject('o1', [
      { id: 'b-hide', event: 'click', actions: [{ kind: 'hide', args: { targetId: 'o1' } }] },
      { id: 'b-show', event: 'pointerup', actions: [{ kind: 'show', args: { targetId: 'o1' } }] },
    ]);
    const project = withBehaviors([obj]);
    const session = createSession(project, fakeHost());

    session.firePointer('click', ['o1']);
    expect(session.overrides().get('o1')).toEqual({ hidden: true });

    session.firePointer('pointerup', ['o1']);
    expect(session.overrides().get('o1')).toEqual({ hidden: false });
  });

  it('setOpacity clamps 0..1', () => {
    const obj = behaviorObject('o1', [
      { id: 'b1', event: 'click', actions: [{ kind: 'setOpacity', args: { targetId: 'o1', value: '5' } }] },
    ]);
    const project = withBehaviors([obj]);
    const session = createSession(project, fakeHost());
    session.firePointer('click', ['o1']);
    expect(session.overrides().get('o1')).toEqual({ opacity: 1 });
  });

  it('setOpacity clamps negative to 0', () => {
    const obj = behaviorObject('o1', [
      { id: 'b1', event: 'click', actions: [{ kind: 'setOpacity', args: { targetId: 'o1', value: '-5' } }] },
    ]);
    const project = withBehaviors([obj]);
    const session = createSession(project, fakeHost());
    session.firePointer('click', ['o1']);
    expect(session.overrides().get('o1')).toEqual({ opacity: 0 });
  });

  it('setText on non-text target is a no-op', () => {
    const obj = behaviorObject('o1', [
      { id: 'b1', event: 'click', actions: [{ kind: 'setText', args: { targetId: 'o1', value: '"hi"' } }] },
    ]);
    const project = withBehaviors([obj]);
    const session = createSession(project, fakeHost());
    session.firePointer('click', ['o1']);
    expect(session.overrides().has('o1')).toBe(false);
  });

  it('setText on a text target sets text; last-write-wins', () => {
    const textAsset = createTextAsset({ id: 'txt' });
    const obj = createSceneObject('txt', {
      id: 't1',
      behaviors: [
        { id: 'b1', event: 'click', actions: [{ kind: 'setText', args: { targetId: 't1', value: '"first"' } }] },
        { id: 'b2', event: 'pointerup', actions: [{ kind: 'setText', args: { targetId: 't1', value: '"second"' } }] },
      ],
    });
    const project = withBehaviors([obj], undefined, [rect, textAsset]);
    const session = createSession(project, fakeHost());
    session.firePointer('click', ['t1']);
    expect(session.overrides().get('t1')).toEqual({ text: 'first' });
    session.firePointer('pointerup', ['t1']);
    expect(session.overrides().get('t1')).toEqual({ text: 'second' });
  });
});

describe('createSession — playback', () => {
  it('play/pause call host', () => {
    const obj = behaviorObject('o1', [
      { id: 'b1', event: 'click', actions: [{ kind: 'play' }] },
      { id: 'b2', event: 'pointerup', actions: [{ kind: 'pause' }] },
    ]);
    const project = withBehaviors([obj]);
    const host = fakeHost();
    const session = createSession(project, host);
    session.firePointer('click', ['o1']);
    expect(host.calls).toContain('play');
    session.firePointer('pointerup', ['o1']);
    expect(host.calls).toContain('pause');
  });

  it('stop = host.pause + host.seek(0); vars survive', () => {
    const obj = behaviorObject('o1', [
      { id: 'b0', event: 'click', actions: [{ kind: 'setVar', args: { name: 'score', value: '10' } }] },
      { id: 'b1', event: 'pointerup', actions: [{ kind: 'stop' }] },
    ]);
    const project = withBehaviors([obj]);
    const host = fakeHost();
    host.time = 5;
    const session = createSession(project, host);
    session.firePointer('click', ['o1']);
    session.firePointer('pointerup', ['o1']);
    expect(host.calls).toContain('pause');
    expect(host.calls).toContain('seek:0');
    expect(session.vars().get('score')).toBe(10);
  });

  it('seek.time expression evaluated, negative clamps to 0', () => {
    const obj = behaviorObject('o1', [
      { id: 'b1', event: 'click', actions: [{ kind: 'seek', args: { time: '0 - 5' } }] },
    ]);
    const project = withBehaviors([obj]);
    const host = fakeHost();
    const session = createSession(project, host);
    session.firePointer('click', ['o1']);
    expect(host.calls).toContain('seek:0');
  });

  it('gotoScene seeks the span start (multi-scene project)', () => {
    const sceneA: Scene = { id: 'sceneA', name: 'A', objects: [], duration: 2 };
    const objB = behaviorObject('gotoB', [
      { id: 'b1', event: 'click', actions: [{ kind: 'gotoScene', args: { sceneId: 'sceneB' } }] },
    ]);
    const sceneAWithBehavior: Scene = { ...sceneA, objects: [objB] };
    const sceneB: Scene = { id: 'sceneB', name: 'B', objects: [], duration: 3 };
    const project: Project = { ...createProject(), assets: [rect], scenes: [sceneAWithBehavior, sceneB] };
    const host = fakeHost();
    const session = createSession(project, host);
    session.firePointer('click', ['gotoB']);
    expect(host.calls).toContain('seek:2');
  });
});

describe('createSession — scene identity', () => {
  function twoScenes(handlers: Behavior[] = []): Project {
    const sceneA: Scene = { id: 'sceneA', name: 'A', objects: [], duration: 2 };
    const sceneB: Scene = { id: 'sceneB', name: 'B', objects: [], duration: 3 };
    return { ...createProject(), assets: [rect], scenes: [sceneA, sceneB], interactions: { handlers } };
  }

  it('session start fires initial sceneStart', () => {
    const order: string[] = [];
    const handlers: Behavior[] = [
      { id: 'h1', event: 'sceneStart', actions: [{ kind: 'setVar', args: { name: 'log', value: '"start"' } }] },
    ];
    const project = twoScenes(handlers);
    const session = createSession(project, fakeHost());
    void order;
    expect(session.vars().get('log')).toBe('start');
  });

  it('tickTo across a span boundary fires sceneEnd(a) then sceneStart(b)', () => {
    const handlers: Behavior[] = [
      { id: 'end', event: 'sceneEnd', actions: [{ kind: 'setVar', args: { name: 'log', value: 'log + "end;"' } }] },
      { id: 'start', event: 'sceneStart', actions: [{ kind: 'setVar', args: { name: 'log', value: 'log + "start;"' } }] },
    ];
    const project: Project = {
      ...twoScenes(handlers),
      interactions: { variables: [{ name: 'log', initial: '' }], handlers },
    };
    const host = fakeHost();
    const session = createSession(project, host);
    // initial sceneStart at t=0 fires 'start' once.
    expect(session.vars().get('log')).toBe('start;');
    session.tickTo(2.5, true); // crosses into sceneB
    expect(session.vars().get('log')).toBe('start;end;start;');
  });

  it('seek-while-paused fires scene identity events too', () => {
    const handlers: Behavior[] = [
      { id: 'start', event: 'sceneStart', actions: [{ kind: 'setVar', args: { name: 'n', value: 'n + 1' } }] },
    ];
    const project: Project = {
      ...twoScenes(handlers),
      interactions: { variables: [{ name: 'n', initial: 0 }], handlers },
    };
    const session = createSession(project, fakeHost());
    expect(session.vars().get('n')).toBe(1); // initial
    session.tickTo(2.5, false); // paused seek across boundary
    expect(session.vars().get('n')).toBe(2);
  });

  it('sceneId-filtered handlers only fire for their scene', () => {
    const handlers: Behavior[] = [
      { id: 'onlyA', event: 'sceneStart', sceneId: 'sceneA', actions: [{ kind: 'setVar', args: { name: 'aCount', value: 'aCount + 1' } }] },
      { id: 'onlyB', event: 'sceneStart', sceneId: 'sceneB', actions: [{ kind: 'setVar', args: { name: 'bCount', value: 'bCount + 1' } }] },
    ];
    const project: Project = {
      ...twoScenes(handlers),
      interactions: { variables: [{ name: 'aCount', initial: 0 }, { name: 'bCount', initial: 0 }], handlers },
    };
    const session = createSession(project, fakeHost());
    expect(session.vars().get('aCount')).toBe(1);
    expect(session.vars().get('bCount')).toBe(0);
    session.tickTo(2.5, false);
    expect(session.vars().get('aCount')).toBe(1);
    expect(session.vars().get('bCount')).toBe(1);
  });
});

describe('createSession — cascade guard & re-entrancy', () => {
  // A leading neutral scene (no handlers) keeps createSession's OWN initial sceneStart from
  // triggering the mutual loop — the cascade under test is provoked only by the explicit
  // tickTo() call below, so the assertions aren't polluted by construction-time side effects.
  function mutualLoopProject(): Project {
    const neutral: Scene = { id: 'neutral', name: 'N', objects: [], duration: 10 };
    const sceneA: Scene = { id: 'sceneA', name: 'A', objects: [], duration: 2 };
    const sceneB: Scene = { id: 'sceneB', name: 'B', objects: [], duration: 2 };
    const handlers: Behavior[] = [
      { id: 'a-to-b', event: 'sceneStart', sceneId: 'sceneA', actions: [{ kind: 'gotoScene', args: { sceneId: 'sceneB' } }] },
      { id: 'b-to-a', event: 'sceneStart', sceneId: 'sceneB', actions: [{ kind: 'gotoScene', args: { sceneId: 'sceneA' } }] },
      { id: 'tick-count', event: 'tick', actions: [{ kind: 'setVar', args: { name: 'ticks', value: 'ticks + 1' } }] },
    ];
    return {
      ...createProject(),
      assets: [rect],
      scenes: [neutral, sceneA, sceneB],
      interactions: { variables: [{ name: 'ticks', initial: 0 }], handlers },
    };
  }

  it('a 2-scene mutual gotoScene loop stops after 8 transitions with exactly ONE host.warn; tick fires at most once', () => {
    const host = fakeHost();
    const session = createSession(mutualLoopProject(), host);
    expect(host.calls.filter((c) => c.startsWith('warn:'))).toHaveLength(0); // construction: neutral scene, no cascade yet

    session.tickTo(10, true); // enters sceneA -> mutual gotoScene loop

    const warnCalls = host.calls.filter((c) => c.startsWith('warn:'));
    expect(warnCalls).toHaveLength(1);
    expect(session.vars().get('ticks')).toBe(1); // tick fired exactly once for this external call
  });

  it('re-entrancy: host.seek synchronously calling session.tickTo does not recurse', () => {
    const log: string[] = [];
    const neutral: Scene = { id: 'neutral', name: 'N', objects: [], duration: 10 };
    const sceneA: Scene = { id: 'sceneA', name: 'A', objects: [], duration: 2 };
    const sceneB: Scene = { id: 'sceneB', name: 'B', objects: [], duration: 2 };
    const handlers: Behavior[] = [
      {
        id: 'go',
        event: 'sceneStart',
        sceneId: 'sceneA',
        actions: [{ kind: 'setVar', args: { name: 'runs', value: 'runs + 1' } }, { kind: 'gotoScene', args: { sceneId: 'sceneB' } }],
      },
    ];
    const project: Project = {
      ...createProject(),
      assets: [rect],
      scenes: [neutral, sceneA, sceneB],
      interactions: { variables: [{ name: 'runs', initial: 0 }], handlers },
    };
    // Forward reference: `host.seek` (built below, closing over `session`) must be able to call
    // `session.tickTo` before `session` itself is assigned below — genuinely needs `let`.
    // eslint-disable-next-line prefer-const
    let session!: ReturnType<typeof createSession>;
    const host = fakeHost({
      seek: (t: number) => {
        log.push(`seek:${t}`);
        session.tickTo(t, false); // simulate a consumer whose seek is synchronous
      },
    });
    session = createSession(project, host);
    log.push('---external tickTo---');
    session.tickTo(10.1, false); // enters sceneA -> handler runs, gotoScene(sceneB)
    log.push('---done---');

    // The handler ('go') ran exactly once — no recursive re-entry via the synchronous seek.
    expect(session.vars().get('runs')).toBe(1);
    expect(log.filter((l) => l === 'seek:12')).toHaveLength(1);
  });
});

describe('createSession — keyboard & hover', () => {
  it("fireKey('keydown', 'ArrowLeft') matches only handlers with that key", () => {
    const handlers: Behavior[] = [
      { id: 'left', event: 'keydown', key: 'ArrowLeft', actions: [{ kind: 'setVar', args: { name: 'left', value: 'true' } }] },
      { id: 'right', event: 'keydown', key: 'ArrowRight', actions: [{ kind: 'setVar', args: { name: 'right', value: 'true' } }] },
    ];
    const project: Project = { ...createProject(), assets: [rect], interactions: { handlers } };
    const session = createSession(project, fakeHost());
    session.fireKey('keydown', 'ArrowLeft');
    expect(session.vars().get('left')).toBe(true);
    expect(session.vars().has('right')).toBe(false);
  });

  it('hoverEnter/hoverLeave via pointerAt chain diffs; no spurious leave/enter for a shared group', () => {
    const group = createSceneObject('', { id: 'g1', isGroup: true });
    const leafA = createSceneObject(rect.id, {
      id: 'a',
      parentId: 'g1',
      behaviors: [
        { id: 'aEnter', event: 'hoverEnter', actions: [{ kind: 'setVar', args: { name: 'log', value: 'log + "aEnter;"' } }] },
        { id: 'aLeave', event: 'hoverLeave', actions: [{ kind: 'setVar', args: { name: 'log', value: 'log + "aLeave;"' } }] },
      ],
    });
    const leafB = createSceneObject(rect.id, {
      id: 'b',
      parentId: 'g1',
      behaviors: [
        { id: 'bEnter', event: 'hoverEnter', actions: [{ kind: 'setVar', args: { name: 'log', value: 'log + "bEnter;"' } }] },
        { id: 'bLeave', event: 'hoverLeave', actions: [{ kind: 'setVar', args: { name: 'log', value: 'log + "bLeave;"' } }] },
      ],
    });
    group.behaviors = [
      { id: 'gEnter', event: 'hoverEnter', actions: [{ kind: 'setVar', args: { name: 'log', value: 'log + "gEnter;"' } }] },
      { id: 'gLeave', event: 'hoverLeave', actions: [{ kind: 'setVar', args: { name: 'log', value: 'log + "gLeave;"' } }] },
    ];
    const project: Project = {
      ...createProject(),
      assets: [rect],
      objects: [leafA, leafB, group],
      interactions: { variables: [{ name: 'log', initial: '' }] },
    };
    const session = createSession(project, fakeHost());

    session.pointerAt(['a', 'g1']);
    expect(session.vars().get('log')).toBe('aEnter;gEnter;');

    // Move to sibling leaf b, still within group g1 — no spurious group leave/enter.
    session.pointerAt(['b', 'g1']);
    expect(session.vars().get('log')).toBe('aEnter;gEnter;aLeave;bEnter;');

    session.pointerAt(null);
    expect(session.vars().get('log')).toBe('aEnter;gEnter;aLeave;bEnter;bLeave;gLeave;');
  });

  it("reset() clears hover without synthetic hoverLeave", () => {
    const leafA = createSceneObject(rect.id, {
      id: 'a',
      behaviors: [
        { id: 'aLeave', event: 'hoverLeave', actions: [{ kind: 'setVar', args: { name: 'log', value: 'log + "aLeave;"' } }] },
      ],
    });
    const project: Project = {
      ...createProject(),
      assets: [rect],
      objects: [leafA],
      interactions: { variables: [{ name: 'log', initial: '' }] },
    };
    const session = createSession(project, fakeHost());
    session.pointerAt(['a']);
    session.reset();
    expect(session.vars().get('log')).toBe(''); // no synthetic hoverLeave fired
    // Confirm hover state was actually cleared: re-entering 'a' fires hoverEnter's absence of a
    // spurious leave means a subsequent leave-of-'a' should fire once more (not be suppressed).
    session.pointerAt(['a']);
    session.pointerAt(null);
    expect(session.vars().get('log')).toBe('aLeave;');
  });
});

describe('createSession — onChange', () => {
  it('fires when vars/overrides change, not for a no-op event; unsub works', () => {
    const obj = behaviorObject('o1', [
      { id: 'b1', event: 'click', actions: [{ kind: 'setVar', args: { name: 'x', value: '1' } }] },
      { id: 'b2', event: 'pointerup', actions: [] }, // no-op
    ]);
    const project = withBehaviors([obj]);
    const session = createSession(project, fakeHost());
    const cb = vi.fn();
    const unsub = session.onChange(cb);

    session.firePointer('pointerup', ['o1']); // no-op, no vars/overrides change
    expect(cb).not.toHaveBeenCalled();

    session.firePointer('click', ['o1']);
    expect(cb).toHaveBeenCalledTimes(1);

    unsub();
    session.firePointer('click', ['o1']);
    expect(cb).toHaveBeenCalledTimes(1); // still 1, unsub worked
  });
});

// --- xOf/yOf session wiring: sampled positions at the object's scene-local time --------------
describe('xOf/yOf via session env', () => {
  it('guards can read a keyframed object position at the current time', () => {
    // car x: 0 at t=0 → 400 at t=4 (linear); at t=2 the sampled x is 200.
    const car = createSceneObject(rect.id, {
      id: 'car',
      tracks: { x: [{ time: 0, value: 0, easing: 'linear' }, { time: 4, value: 400, easing: 'linear' }] },
    });
    const project = withBehaviors([car], {
      variables: [{ name: 'hit', initial: 0 }],
      handlers: [{
        id: 'h1',
        event: 'tick',
        actions: [{ kind: 'setVar', args: { name: 'hit', value: '1' }, if: "xOf('car') > 150 && xOf('car') < 250" }],
      }],
    });
    const host = fakeHost();
    const session = createSession(project, host);
    host.time = 2;
    session.tickTo(2, true);
    expect(session.vars().get('hit')).toBe(1);
  });

  it('yOf reads the static base when no track animates y', () => {
    const car = createSceneObject(rect.id, { id: 'car' });
    const baseY = car.base.y;
    const project = withBehaviors([car], {
      variables: [{ name: 'seen', initial: -1 }],
      handlers: [{
        id: 'h1',
        event: 'tick',
        actions: [{ kind: 'setVar', args: { name: 'seen', value: "yOf('car')" } }],
      }],
    });
    const session = createSession(project, fakeHost());
    session.tickTo(0, true);
    expect(session.vars().get('seen')).toBe(baseY);
  });

  it('unknown id in xOf makes the guard eval-error → action skipped', () => {
    const project = withBehaviors([], {
      variables: [{ name: 'hit', initial: 0 }],
      handlers: [{
        id: 'h1',
        event: 'tick',
        actions: [{ kind: 'setVar', args: { name: 'hit', value: '1' }, if: "xOf('ghost') > 0" }],
      }],
    });
    const session = createSession(project, fakeHost());
    session.tickTo(1, true);
    expect(session.vars().get('hit')).toBe(0);
  });
  it('multi-scene: xOf samples the referenced object at ITS OWN scene-local clock', () => {
    // sceneA (2s) holds the handler; sceneB (3s) holds a car keyframed x: 0→300 over its
    // local 0..3s. At master t=3 (1s into sceneB's span) xOf('carB') must read 100 —
    // proving the span-start subtraction, not the master clock, feeds the sample.
    const carB = createSceneObject(rect.id, {
      id: 'carB',
      tracks: { x: [{ time: 0, value: 0, easing: 'linear' }, { time: 3, value: 300, easing: 'linear' }] },
    });
    const sceneA: Scene = { id: 'sceneA', name: 'A', objects: [], duration: 2 };
    const sceneB: Scene = { id: 'sceneB', name: 'B', objects: [carB], duration: 3 };
    const project: Project = {
      ...createProject(),
      assets: [rect],
      scenes: [sceneA, sceneB],
      interactions: {
        variables: [{ name: 'seen', initial: -1 }],
        handlers: [{ id: 'h1', event: 'tick', actions: [{ kind: 'setVar', args: { name: 'seen', value: "xOf('carB')" } }] }],
      },
    };
    const host = fakeHost();
    const session = createSession(project, host);
    host.time = 3; // master 3s = sceneB local 1s
    session.tickTo(3, true);
    expect(session.vars().get('seen')).toBe(100);

    // Before sceneB's span starts, the local clock clamps to 0 → sampled x is 0.
    host.time = 1;
    session.tickTo(1, true);
    expect(session.vars().get('seen')).toBe(0);
  });
});

describe('sounds from scripts and buttons (roadmap 19)', () => {
  const soundHost = () => {
    const sounds: string[] = [];
    const host = fakeHost({
      playSound: (id, v) => sounds.push(`play:${id}:${v}`),
      stopSound: (id) => sounds.push(`stop:${id ?? '*'}`),
    });
    return { host, sounds };
  };

  it('playSound evaluates its volume and clamps it; stopSound and stopAllSounds reach the host', () => {
    const { host, sounds } = soundHost();
    const obj = behaviorObject('b', [{
      id: 'h', event: 'click',
      actions: [
        { kind: 'playSound', args: { assetId: 'beep', volume: '0.25 * 2' } },
        { kind: 'playSound', args: { assetId: 'beep', volume: '3' } },
        { kind: 'playSound', args: { volume: '1' } },
        { kind: 'stopSound', args: { assetId: 'beep' } },
        { kind: 'stopAllSounds' },
      ],
    }]);
    createSession(withBehaviors([obj]), host).firePointer('click', ['b']);
    expect(sounds).toEqual(['play:beep:0.5', 'play:beep:1', 'stop:beep', 'stop:*']);
  });

  it('a host without sound support stays silent', () => {
    const obj = behaviorObject('b', [{ id: 'h', event: 'click', actions: [{ kind: 'playSound', args: { assetId: 'x' } }, { kind: 'stopAllSounds' }] }]);
    expect(() => createSession(withBehaviors([obj]), fakeHost()).firePointer('click', ['b'])).not.toThrow();
  });

  it('a button instance plays its state sounds as it enters Over and Down', () => {
    const { host, sounds } = soundHost();
    const sym = { id: 'btn', kind: 'symbol' as const, name: 'B', objects: [createSceneObject(rect.id, { id: 'face' })], width: 10, height: 10, duration: 0, button: true, buttonSounds: { over: 'hover', down: 'click' } };
    const inst = createSceneObject('btn', { id: 'i' });
    const session = createSession({ ...createProject(), assets: [rect, sym], objects: [inst] }, host);
    session.pointerAt(['i']);
    session.firePointer('pointerdown', ['i']);
    session.firePointer('pointerup', ['i']);
    session.pointerAt(null);
    expect(sounds).toEqual(['play:hover:1', 'play:click:1', 'play:hover:1']);
  });
});

// --- Movie-clip control (roadmap 20) ------------------------------------------------------------
describe('createSession — movie clips', () => {
  function clipSetup(actions: Behavior['actions'], timing?: SceneObject['symbolTime']) {
    const inner = createSceneObject(rect.id, { id: 'r' });
    const layer = createSceneObject(rect.id, {
      id: 'layer', isGroup: true,
      frames: { keys: [{ id: 'k1', time: 0 }, { id: 'k2', time: 1, label: 'walk' }], end: 2 },
    });
    const sym = createSymbolAsset({ id: 'sym', name: 'Walker', objects: [inner, layer], width: 10, height: 10, duration: 2 });
    const inst = createSceneObject('sym', { id: 'inst', ...(timing ? { symbolTime: timing } : {}) });
    const button = behaviorObject('btn', [{ id: 'b', event: 'click', actions }]);
    const project = withBehaviors([inst, button], undefined, [rect, sym]);
    let wall = 100;
    const host = fakeHost({ wallNow: () => wall });
    const session = createSession(project, host);
    return { session, host, setWall: (w: number) => { wall = w; } };
  }

  it('is empty and idle until a clip action runs', () => {
    const { session } = clipSetup([{ kind: 'clipStop', args: { targetId: 'inst' } }]);
    expect(session.clipTimes().size).toBe(0);
    expect(session.animating()).toBe(false);
  });

  it('clipStop holds the frame it was on; clipPlay runs on the wall clock while the main timeline is stopped', () => {
    const { session, host, setWall } = clipSetup([{ kind: 'clipStop', args: { targetId: 'inst' } }]);
    host.time = 0.5; // authored internal time = 0.5
    session.firePointer('click', ['btn']);
    expect(session.clipTimes().get('inst')).toBeCloseTo(0.5);
    expect(session.animating()).toBe(false);
    setWall(150);
    expect(session.clipTimes().get('inst')).toBeCloseTo(0.5);

    const play = clipSetup([{ kind: 'clipPlay', args: { targetId: 'inst' } }]);
    play.session.firePointer('click', ['btn']);
    expect(play.session.animating()).toBe(true);
    play.setWall(100.75);
    expect(play.session.clipTimes().get('inst')).toBeCloseTo(0.75);
    play.setWall(102.25); // wraps the 2 s clip
    expect(play.session.clipTimes().get('inst')).toBeCloseTo(0.25);
  });

  it('a play-once instance holds its last frame and stops animating', () => {
    const { session, setWall } = clipSetup([{ kind: 'clipPlay', args: { targetId: 'inst' } }], { startOffset: 0, loop: false, speed: 1 });
    session.firePointer('click', ['btn']);
    setWall(105);
    expect(session.clipTimes().get('inst')).toBe(2);
    expect(session.animating()).toBe(false);
  });

  it('clipGoto jumps to a frame or a label, then plays or stops', () => {
    const byFrame = clipSetup([{ kind: 'clipGoto', args: { targetId: 'inst', frame: '16' } }]);
    byFrame.session.firePointer('click', ['btn']);
    expect(byFrame.session.clipTimes().get('inst')).toBeCloseTo(0.5); // frame 16 at 30 fps
    expect(byFrame.session.animating()).toBe(false);

    const byLabel = clipSetup([{ kind: 'clipGoto', args: { targetId: 'inst', label: 'walk', play: 'true' } }]);
    byLabel.session.firePointer('click', ['btn']);
    expect(byLabel.session.clipTimes().get('inst')).toBeCloseTo(1);
    expect(byLabel.session.animating()).toBe(true);

    const missing = clipSetup([{ kind: 'clipGoto', args: { targetId: 'inst', label: 'nope' } }]);
    missing.session.firePointer('click', ['btn']);
    expect(missing.session.clipTimes().size).toBe(0);
    expect(missing.host.calls).toContain('warn:clipGoto: no frame label "nope" in "inst"');
  });

  it('clipStep moves frames and wraps on a looping clip', () => {
    const { session } = clipSetup([{ kind: 'clipStep', args: { targetId: 'inst', by: '-1' } }]);
    session.firePointer('click', ['btn']);
    expect(session.clipTimes().get('inst')).toBeCloseTo(59 / 30); // frame 1 back to the last (60)
    session.firePointer('click', ['btn']);
    expect(session.clipTimes().get('inst')).toBeCloseTo(58 / 30);
  });

  it('frameOf reads a clip’s current frame; non-instances warn and do nothing', () => {
    const { session } = clipSetup([
      { kind: 'clipGoto', args: { targetId: 'inst', frame: '10' } },
      { kind: 'setVar', args: { name: 'f', value: "frameOf('inst')" } },
      { kind: 'clipPlay', args: { targetId: 'btn' } },
    ]);
    session.firePointer('click', ['btn']);
    expect(session.vars().get('f')).toBe(10);
    expect(session.clipTimes().has('btn')).toBe(false);
  });

  it('reset hands every clip back to its authored timing', () => {
    const { session } = clipSetup([{ kind: 'clipPlay', args: { targetId: 'inst' } }]);
    session.firePointer('click', ['btn']);
    session.reset();
    expect(session.clipTimes().size).toBe(0);
    expect(session.animating()).toBe(false);
  });
});

// --- Drag and drop (roadmap 20) -----------------------------------------------------------------
describe('createSession — drag and drop', () => {
  function dragSetup(behaviors: Behavior[], extra: SceneObject[] = []) {
    const piece = behaviorObject('piece', behaviors);
    const project = withBehaviors([piece, ...extra]);
    const boxes: Record<string, { x: number; y: number; width: number; height: number }> = {
      piece: { x: 0, y: 0, width: 20, height: 20 },
      slot: { x: 100, y: 100, width: 40, height: 40 },
    };
    const host = fakeHost({
      bounds: (id) => {
        const b = boxes[id];
        if (!b) return undefined;
        const o = session.overrides().get(id);
        return { ...b, x: b.x + (o?.dx ?? 0), y: b.y + (o?.dy ?? 0) };
      },
    });
    const session = createSession(project, host);
    return { session, host };
  }

  it('startDrag on press follows the pointer; the release drops it and fires drop', () => {
    const { session } = dragSetup([
      { id: 'd', event: 'pointerdown', actions: [{ kind: 'startDrag' }] },
      { id: 'p', event: 'drop', actions: [{ kind: 'setVar', args: { name: 'onSlot', value: "hitTest('piece', 'slot')" } }] },
    ], [behaviorObject('slot', [])]);
    session.pointerMove(10, 10);
    session.firePointer('pointerdown', ['piece']);
    expect(session.dragging()).toBe('piece');
    session.pointerMove(120, 115);
    expect(session.overrides().get('piece')).toMatchObject({ dx: 110, dy: 105 });
    session.firePointer('pointerup', []);
    expect(session.dragging()).toBeNull();
    expect(session.vars().get('onSlot')).toBe(true);
    // Moving after the drop no longer moves it.
    session.pointerMove(0, 0);
    expect(session.overrides().get('piece')).toMatchObject({ dx: 110, dy: 105 });
  });

  it('a drag started by a click runs until the next release; lockCenter centres it on the pointer', () => {
    const { session } = dragSetup([{ id: 'c', event: 'click', actions: [{ kind: 'startDrag', args: { lockCenter: 'true' } }] }]);
    session.pointerMove(50, 60);
    session.firePointer('pointerup', ['piece']);
    session.firePointer('click', ['piece']);
    expect(session.dragging()).toBe('piece');
    expect(session.overrides().get('piece')).toMatchObject({ dx: 40, dy: 50 }); // centre (10,10) -> (50,60)
    session.pointerMove(60, 60);
    expect(session.overrides().get('piece')).toMatchObject({ dx: 50, dy: 50 });
    session.firePointer('pointerup', []);
    expect(session.dragging()).toBeNull();
  });

  it('stopDrag ends a drag from a handler; mouseX / mouseY read the pointer', () => {
    const { session } = dragSetup([
      { id: 'd', event: 'pointerdown', actions: [{ kind: 'startDrag' }, { kind: 'setVar', args: { name: 'mx', value: 'mouseX + mouseY' } }] },
      { id: 'h', event: 'hoverLeave', actions: [{ kind: 'stopDrag' }] },
    ]);
    session.pointerMove(3, 4);
    session.firePointer('pointerdown', ['piece']);
    expect(session.vars().get('mx')).toBe(7);
    session.pointerAt(['piece']);
    session.pointerAt(null);
    expect(session.dragging()).toBeNull();
  });

  it('hitTest errors on an object the host cannot measure', () => {
    const { session, host } = dragSetup([{ id: 'c', event: 'click', actions: [{ kind: 'setVar', args: { name: 'h', value: "hitTest('piece', 'ghost')" } }] }]);
    session.firePointer('click', ['piece']);
    expect(session.vars().has('h')).toBe(false);
    expect(host.calls.some((c) => c.includes('hitTest'))).toBe(true);
  });
});

// --- Timers, links and looks (roadmap 20) -------------------------------------------------------
describe('createSession — timers, links and looks', () => {
  function setup(objBehaviors: Behavior[], handlers: Behavior[] = []) {
    const project = withBehaviors([behaviorObject('o', objBehaviors)], { variables: [{ name: 'n', initial: 0 }], handlers });
    let wall = 0;
    const opened: string[] = [];
    const host = fakeHost({
      wallNow: () => wall,
      bounds: () => ({ x: 10, y: 20, width: 40, height: 60 }),
      openUrl: (url, nw) => void opened.push(`${url}|${nw}`),
    });
    const session = createSession(project, host);
    return { session, host, opened, setWall: (w: number) => { wall = w; } };
  }

  it('a one-shot timer fires its timer handlers once; a repeating one keeps firing until stopped', () => {
    const { session, setWall } = setup(
      [{ id: 'c', event: 'click', actions: [{ kind: 'startTimer', args: { name: 't', seconds: '0.5', repeat: 'true' } }] }],
      [
        { id: 'h', event: 'timer', key: 't', actions: [{ kind: 'setVar', args: { name: 'n', value: 'n + 1' } }, { kind: 'stopTimer', args: { name: 't' }, if: 'n >= 3' }] },
      ],
    );
    session.firePointer('click', ['o']);
    expect(session.animating()).toBe(true);
    for (const w of [0.4, 0.5, 1.0, 1.5, 2.0, 2.5]) {
      setWall(w);
      session.tickTo(0, false);
    }
    expect(session.vars().get('n')).toBe(3);
    expect(session.animating()).toBe(false);
  });

  it('a repeating timer that fell far behind fires once, not in a burst', () => {
    const { session, setWall } = setup(
      [{ id: 'c', event: 'click', actions: [{ kind: 'startTimer', args: { name: 't', seconds: '1', repeat: 'true' } }] }],
      [{ id: 'h', event: 'timer', key: 't', actions: [{ kind: 'setVar', args: { name: 'n', value: 'n + 1' } }] }],
    );
    session.firePointer('click', ['o']);
    setWall(10);
    session.tickTo(0, false);
    expect(session.vars().get('n')).toBe(1);
  });

  it('openUrl passes only web and mail links', () => {
    const { session, opened, host } = setup([{ id: 'c', event: 'click', actions: [
      { kind: 'openUrl', args: { url: 'https://example.com/a', newWindow: 'true' } },
      { kind: 'openUrl', args: { url: 'mailto:hi@example.com' } },
      { kind: 'openUrl', args: { url: 'javascript:alert(1)' } },
    ] }]);
    session.firePointer('click', ['o']);
    expect(opened).toEqual(['https://example.com/a|true', 'mailto:hi@example.com|false']);
    expect(host.calls.some((c) => c.startsWith('warn:openUrl'))).toBe(true);
  });

  it('setRotation / setScale turn about the drawn centre; setFill takes colours only', () => {
    const { session } = setup([{ id: 'c', event: 'click', actions: [
      { kind: 'setRotation', args: { value: '30' } },
      { kind: 'setScale', args: { x: '2' } },
      { kind: 'setFill', args: { value: "'#ff0000'" } },
      { kind: 'setFill', args: { value: "'url(#x)'" } },
    ] }]);
    session.firePointer('click', ['o']);
    expect(session.overrides().get('o')).toEqual({ pivotX: 30, pivotY: 50, rotation: 30, scaleX: 2, scaleY: 2, fill: '#ff0000' });
  });

  it('reset clears timers', () => {
    const { session } = setup([{ id: 'c', event: 'click', actions: [{ kind: 'startTimer', args: { name: 't', seconds: '5' } }] }]);
    session.firePointer('click', ['o']);
    session.reset();
    expect(session.animating()).toBe(false);
  });
});
