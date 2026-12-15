// Pure unit tests for `inspectorViewModel` — no React. Drives the real vanilla
// `@savig/editor-state` store through its actions (same store the app uses) and asserts on
// the resulting descriptor, mirroring how `Inspector.tsx` consumes it at runtime.
import { store } from '@savig/editor-state';
import { createProject, createSceneObject, createSymbolAsset, createTextAsset, createVectorAsset } from '@savig/engine';
import { inspectorViewModel, inspectorIntents, inferVariableInitial, STAGE_PRESETS, BLEND_MODE_OPTIONS } from './inspector';

beforeEach(() => {
  store.getState().newProject();
});

describe('inspectorViewModel — empty selection', () => {
  it('returns kind "empty" when nothing is selected', () => {
    store.getState().selectObject(null);
    const vm = inspectorViewModel(store.getState());
    expect(vm.kind).toBe('empty');
  });

  it('reports root dims + scope at the root artboard', () => {
    store.getState().selectObject(null);
    const vm = inspectorViewModel(store.getState());
    if (vm.kind !== 'empty') throw new Error('expected empty');
    expect(vm.scope).toBe('root');
    expect(vm.dims).toEqual({ width: 1280, height: 720 });
  });

  it('reports symbol dims + scope in symbol-edit mode', () => {
    const sym = createSymbolAsset({ id: 'sym', objects: [], width: 100, height: 80 });
    store.getState().addAsset(sym);
    store.getState().enterSymbol('sym');
    store.getState().selectObject(null);
    const vm = inspectorViewModel(store.getState());
    if (vm.kind !== 'empty') throw new Error('expected empty');
    expect(vm.scope).toBe('symbol');
    expect(vm.dims).toEqual({ width: 100, height: 80 });
  });
});

describe('inspectorViewModel — single object', () => {
  it('folds autoKey + node-edit-row visibility (slice 4 minor)', () => {
    store.getState().addVectorShape('rect', { x: 0, y: 0, width: 10, height: 10 });
    let vm = inspectorViewModel(store.getState());
    if (vm.kind !== 'single') throw new Error('expected single');
    expect(vm.autoKey).toBe(store.getState().autoKey);
    expect(vm.showNodeEditButtons).toBe(false); // not the node tool

    store.getState().setActiveTool('node');
    store.getState().selectNode(0, 0); // a node selected in the node tool
    vm = inspectorViewModel(store.getState());
    if (vm.kind !== 'single') throw new Error('expected single');
    expect(vm.showNodeEditButtons).toBe(true);
  });

  it('describes a selected rect vector: sampled geometry, transform, canCreateSymbol', () => {
    store.getState().addVectorShape('rect', { x: 5, y: 10, width: 40, height: 20 });
    const vm = inspectorViewModel(store.getState());
    expect(vm.kind).toBe('single');
    if (vm.kind !== 'single') throw new Error('expected single');
    expect(vm.vector?.shapeType).toBe('rect');
    expect(vm.geometry.width).toBe(40);
    expect(vm.geometry.height).toBe(20);
    expect(vm.transform.x).toBe(5);
    expect(vm.transform.y).toBe(10);
    expect(vm.canCreateSymbol).toBe(true); // unlocked, no ancestor group
    expect(vm.isInstance).toBe(false);
    expect(vm.symbol).toBeNull();
  });

  it('disables Create Symbol when an ancestor group is locked (lock cascade)', () => {
    // Locking an object directly drops it from the selection (store behavior), so the
    // realistic case this gate defends is a locked ANCESTOR GROUP with a child still
    // selected — isLockedInTree cascades the lock down to the child.
    store.getState().addVectorShape('rect', { x: 0, y: 0, width: 10, height: 10 });
    const a = store.getState().selectedObjectId!;
    store.getState().addVectorShape('rect', { x: 20, y: 0, width: 10, height: 10 });
    const b = store.getState().selectedObjectId!;
    store.getState().selectObjects([a, b]);
    store.getState().groupSelected();
    const groupId = store.getState().selectedObjectId!;
    store.getState().toggleObjectLock(groupId);
    store.getState().selectObject(a);
    const vm = inspectorViewModel(store.getState());
    if (vm.kind !== 'single') throw new Error('expected single');
    expect(vm.canCreateSymbol).toBe(false);
  });

  it('rounds sampled transform values to 3 decimal places', () => {
    store.getState().addVectorShape('rect', { x: 0, y: 0, width: 10, height: 10 });
    store.getState().setProperty('x', 1.23456789);
    const vm = inspectorViewModel(store.getState());
    if (vm.kind !== 'single') throw new Error('expected single');
    expect(vm.transform.x).toBe(1.235);
  });

  it('exposes the FROM-node correspondence summary for a corresponded shape keyframe', () => {
    store.getState().addVectorPath({
      nodes: [{ anchor: { x: 0, y: 0 } }, { anchor: { x: 10, y: 0 } }],
      closed: false,
    });
    store.getState().addShapeKeyframe();
    const id = store.getState().selectedObjectId!;
    store.getState().seek(1);
    store.getState().addShapeKeyframe();
    store.getState().selectShapeKeyframe({ objectId: id, time: 0 });
    const vm = inspectorViewModel(store.getState());
    if (vm.kind !== 'single') throw new Error('expected single');
    expect(vm.keyframe?.kind).toBe('shape');
    expect(vm.keyframe?.correspondence?.summary).toMatch(/auto · 2 nodes/);
  });

  it('returns no keyframe descriptor when nothing is selected as a keyframe', () => {
    store.getState().addVectorShape('rect', { x: 0, y: 0, width: 10, height: 10 });
    const vm = inspectorViewModel(store.getState());
    if (vm.kind !== 'single') throw new Error('expected single');
    expect(vm.keyframe).toBeNull();
  });

  it('reports primitive rotation in degrees, converted from the spec radians', () => {
    store.getState().addPrimitive({
      kind: 'star', cx: 50, cy: 50, radius: 40, rotation: Math.PI / 2,
      points: 5, innerRatio: 0.5, cornerRadius: 0,
    });
    const vm = inspectorViewModel(store.getState());
    if (vm.kind !== 'single') throw new Error('expected single');
    expect(vm.primitive?.rotation).toBe(90);
  });

  it('prefers the playhead-sampled primitiveRotation track over the static spec value', () => {
    store.getState().addPrimitive({
      kind: 'star', cx: 50, cy: 50, radius: 40, rotation: Math.PI / 2, // spec = 90deg
      points: 5, innerRatio: 0.5, cornerRadius: 0,
    });
    expect(store.getState().autoKey).toBe(true); // default ON: keyframes the track, spec untouched
    store.getState().setPrimitiveParam('rotation', 45);
    const vm = inspectorViewModel(store.getState());
    if (vm.kind !== 'single') throw new Error('expected single');
    expect(vm.primitive?.rotation).toBe(45); // sampled track wins over the untouched 90deg spec
  });

  it('prefers the playhead-sampled starPoints track over the static spec value (points)', () => {
    store.getState().addPrimitive({
      kind: 'star', cx: 50, cy: 50, radius: 40, rotation: 0, // spec points = 5
      points: 5, innerRatio: 0.5, cornerRadius: 0,
    });
    expect(store.getState().autoKey).toBe(true); // default ON: keyframes the track, spec untouched
    store.getState().setPrimitiveParam('points', 7);
    const vm = inspectorViewModel(store.getState());
    if (vm.kind !== 'single') throw new Error('expected single');
    expect(vm.primitive?.points).toBe(7); // sampled track wins over the untouched spec of 5
  });

  it('reads the static points spec when no starPoints track exists (regression)', () => {
    store.getState().addPrimitive({
      kind: 'star', cx: 50, cy: 50, radius: 40, rotation: 0,
      points: 5, innerRatio: 0.5, cornerRadius: 0,
    });
    const vm = inspectorViewModel(store.getState());
    if (vm.kind !== 'single') throw new Error('expected single');
    expect(vm.primitive?.points).toBe(5);
  });

  it('prefers the playhead-sampled cornerRadius track over the static spec value (shared-name track)', () => {
    store.getState().addPrimitive({
      kind: 'star', cx: 50, cy: 50, radius: 40, rotation: 0,
      points: 5, innerRatio: 0.5, cornerRadius: 2,
    });
    store.getState().setPrimitiveParam('cornerRadius', 9);
    const vm = inspectorViewModel(store.getState());
    if (vm.kind !== 'single') throw new Error('expected single');
    expect(vm.primitive?.cornerRadius).toBe(9); // sampled track wins over the untouched spec of 2
  });
});

describe('inspectorViewModel — trim path', () => {
  it('samples trimEnd at the playhead (interpolated) with trimActive true', () => {
    store.getState().addVectorShape('rect', { x: 0, y: 0, width: 40, height: 30 });
    store.getState().drawOn(); // endTrack: 0 -> 0, 1 -> 1
    store.getState().seek(0.5);
    const vm = inspectorViewModel(store.getState());
    if (vm.kind !== 'single') throw new Error('expected single');
    expect(vm.trimEnd).toBe(0.5);
    expect(vm.trimStart).toBe(0);
    expect(vm.trimOffset).toBe(0);
    expect(vm.trimActive).toBe(true);
  });

  it('returns identity defaults ({0,1,0}) and trimActive false when the object has no trim', () => {
    store.getState().addVectorShape('rect', { x: 0, y: 0, width: 40, height: 30 });
    const vm = inspectorViewModel(store.getState());
    if (vm.kind !== 'single') throw new Error('expected single');
    expect(vm.trimStart).toBe(0);
    expect(vm.trimEnd).toBe(1);
    expect(vm.trimOffset).toBe(0);
    expect(vm.trimActive).toBe(false);
  });

  it('selected trim keyframe -> kind "trim" with the prop in the header; last keyframe is inert', () => {
    store.getState().addVectorShape('rect', { x: 0, y: 0, width: 40, height: 30 });
    const id = store.getState().selectedObjectId!;
    store.getState().drawOn();
    store.getState().selectTrimKeyframe({ objectId: id, prop: 'end', time: 0 });
    let vm = inspectorViewModel(store.getState());
    if (vm.kind !== 'single') throw new Error('expected single');
    expect(vm.keyframe?.kind).toBe('trim');
    expect(vm.keyframe?.header).toBe('trim end @ 0s');
    expect(vm.keyframe?.inert).toBe(false);

    store.getState().selectTrimKeyframe({ objectId: id, prop: 'end', time: 1 });
    vm = inspectorViewModel(store.getState());
    if (vm.kind !== 'single') throw new Error('expected single');
    expect(vm.keyframe?.kind).toBe('trim');
    expect(vm.keyframe?.header).toBe('trim end @ 1s');
    expect(vm.keyframe?.inert).toBe(true);
  });

  it('exposes `dashed` (dasharray set) for the Task 8 dash/trim mutual gate', () => {
    store.getState().addVectorShape('rect', { x: 0, y: 0, width: 40, height: 30 });
    let vm = inspectorViewModel(store.getState());
    if (vm.kind !== 'single') throw new Error('expected single');
    expect(vm.dashed).toBe(false);

    store.getState().setStrokeDasharray([4, 2]);
    vm = inspectorViewModel(store.getState());
    if (vm.kind !== 'single') throw new Error('expected single');
    expect(vm.dashed).toBe(true);
  });
});

describe('inspectorViewModel — group container', () => {
  it('returns kind "group" with the container name for a selected group', () => {
    store.getState().addVectorShape('rect', { x: 0, y: 0, width: 10, height: 10 });
    const a = store.getState().selectedObjectId!;
    store.getState().addVectorShape('rect', { x: 20, y: 0, width: 10, height: 10 });
    const b = store.getState().selectedObjectId!;
    store.getState().selectObjects([a, b]);
    store.getState().groupSelected();
    const vm = inspectorViewModel(store.getState());
    expect(vm.kind).toBe('group');
  });
});

describe('inspectorViewModel — multi-select', () => {
  it('reports count/canAlign/canDistribute for a 2-object selection', () => {
    store.getState().addVectorShape('rect', { x: 0, y: 0, width: 10, height: 10 });
    const a = store.getState().selectedObjectId!;
    store.getState().addVectorShape('rect', { x: 60, y: 0, width: 10, height: 10 });
    const b = store.getState().selectedObjectId!;
    store.getState().selectObjects([a, b]);
    const vm = inspectorViewModel(store.getState());
    expect(vm.kind).toBe('multi');
    if (vm.kind !== 'multi') throw new Error('expected multi');
    expect(vm.count).toBe(2);
    expect(vm.canAlign).toBe(true);
    expect(vm.canDistribute).toBe(false); // needs >=3 movable
    expect(vm.canCreateSymbol).toBe(true);
  });

  it('is boolean-eligible (canBool) for 2 vector shapes', () => {
    store.getState().addVectorShape('rect', { x: 0, y: 0, width: 10, height: 10 });
    const a = store.getState().selectedObjectId!;
    store.getState().addVectorShape('rect', { x: 5, y: 5, width: 10, height: 10 });
    const b = store.getState().selectedObjectId!;
    store.getState().selectObjects([a, b]);
    const vm = inspectorViewModel(store.getState());
    if (vm.kind !== 'multi') throw new Error('expected multi');
    expect(vm.canBool).toBe(true);
  });

  it('a group counts as ONE boolean operand (its vector leaves union)', () => {
    store.getState().addVectorShape('rect', { x: 0, y: 0, width: 10, height: 10 });
    const a = store.getState().selectedObjectId!;
    store.getState().addVectorShape('rect', { x: 20, y: 0, width: 10, height: 10 });
    const b = store.getState().selectedObjectId!;
    store.getState().addVectorShape('rect', { x: 40, y: 0, width: 10, height: 10 });
    const c = store.getState().selectedObjectId!;
    store.getState().selectObjects([a, b]);
    store.getState().groupSelected();
    const groupId = store.getState().selectedObjectId!;
    store.getState().selectObjects([groupId, c]);
    const vm = inspectorViewModel(store.getState());
    if (vm.kind !== 'multi') throw new Error('expected multi');
    expect(vm.canBool).toBe(true);
  });

  it('gates canDistribute on the MOVABLE count, not the raw selection size', () => {
    store.getState().addVectorShape('rect', { x: 0, y: 0, width: 10, height: 10 });
    const a = store.getState().selectedObjectId!;
    store.getState().addVectorShape('rect', { x: 60, y: 0, width: 10, height: 10 });
    const b = store.getState().selectedObjectId!;
    store.getState().addVectorShape('rect', { x: 120, y: 0, width: 10, height: 10 });
    const c = store.getState().selectedObjectId!;
    store.getState().toggleObjectLock(c); // 3 selected but only 2 movable
    store.getState().selectObjects([a, b, c]);
    const vm = inspectorViewModel(store.getState());
    if (vm.kind !== 'multi') throw new Error('expected multi');
    expect(vm.canDistribute).toBe(false);
    expect(vm.canAlign).toBe(true);
  });

  it('canBlend: true for exactly 2 vector paths (art-tools #9, task 3)', () => {
    store.getState().addVectorPath({ closed: false, nodes: [{ anchor: { x: 0, y: 0 } }, { anchor: { x: 100, y: 0 } }] });
    const a = store.getState().selectedObjectId!;
    store.getState().addVectorPath({ closed: false, nodes: [{ anchor: { x: 0, y: 40 } }, { anchor: { x: 100, y: 40 } }] });
    const b = store.getState().selectedObjectId!;
    store.getState().selectObjects([a, b]);
    const vm = inspectorViewModel(store.getState());
    if (vm.kind !== 'multi') throw new Error('expected multi');
    expect(vm.canBlend).toBe(true);
  });

  it('canBlend: false when one of the two is not a plain vector path (e.g. a rect shape)', () => {
    store.getState().addVectorPath({ closed: false, nodes: [{ anchor: { x: 0, y: 0 } }, { anchor: { x: 100, y: 0 } }] });
    const a = store.getState().selectedObjectId!;
    store.getState().addVectorShape('rect', { x: 0, y: 0, width: 10, height: 10 });
    const b = store.getState().selectedObjectId!;
    store.getState().selectObjects([a, b]);
    const vm = inspectorViewModel(store.getState());
    if (vm.kind !== 'multi') throw new Error('expected multi');
    expect(vm.canBlend).toBe(false);
  });

  it('the blendSelected intent dispatches state.blendSelected(count, easing)', () => {
    store.getState().addVectorPath({ closed: false, nodes: [{ anchor: { x: 0, y: 0 } }, { anchor: { x: 100, y: 0 } }] });
    const a = store.getState().selectedObjectId!;
    store.getState().addVectorPath({ closed: false, nodes: [{ anchor: { x: 0, y: 40 } }, { anchor: { x: 100, y: 40 } }] });
    const b = store.getState().selectedObjectId!;
    store.getState().selectObjects([a, b]);
    const intents = inspectorIntents(store);
    intents.blendSelected(4, 'easeIn');
    expect(store.getState().selectedObjectIds).toHaveLength(4); // 4 new intermediates selected
  });

  // Task 1 hardening: the intent forwards `easing` all the way to computeBlendSteps (engine
  // tests show the technique — easeIn(0.5) = 0.25 vs linear(0.5) = 0.5) — assert that here at
  // the VM boundary too, not just that the count of created objects is right.
  it('the blendSelected intent threads easing through to the actual placement (easeIn != linear)', () => {
    const addPair = () => {
      store.getState().addVectorPath({ closed: false, nodes: [{ anchor: { x: 0, y: 0 } }, { anchor: { x: 10, y: 0 } }] });
      const a = store.getState().selectedObjectId!;
      store.getState().addVectorPath({ closed: false, nodes: [{ anchor: { x: 0, y: 100 } }, { anchor: { x: 10, y: 100 } }] });
      const b = store.getState().selectedObjectId!;
      store.getState().selectObjects([a, b]);
    };
    const intents = inspectorIntents(store);

    addPair();
    intents.blendSelected(1, 'linear');
    const linearId = store.getState().selectedObjectIds[0];
    const linearY = store.getState().history.present.objects.find((o) => o.id === linearId)!.base.y;

    store.getState().newProject();
    addPair();
    intents.blendSelected(1, 'easeIn');
    const easeInId = store.getState().selectedObjectIds[0];
    const easeInY = store.getState().history.present.objects.find((o) => o.id === easeInId)!.base.y;

    expect(easeInY).not.toBeCloseTo(linearY, 6);
  });
});

describe('inspectorViewModel — symbol instance', () => {
  it('exposes default timing (not looping, no remap) for a plain instance', () => {
    const inner = createVectorAsset('rect', { id: 'inner-asset', shapeType: 'rect' });
    const sym = createSymbolAsset({
      id: 'sym',
      objects: [createSceneObject('inner-asset', { id: 'inner' })],
      width: 10,
      height: 10,
    });
    const p = createProject();
    p.assets = [inner, sym];
    p.objects = [createSceneObject('sym', { id: 'a' })];
    store.getState().commit(p);
    store.getState().selectObject('a');
    const vm = inspectorViewModel(store.getState());
    if (vm.kind !== 'single') throw new Error('expected single');
    expect(vm.isInstance).toBe(true);
    expect(vm.symbol).not.toBeNull();
    expect(vm.symbol?.loop).toBe(false);
    expect(vm.symbol?.remapOn).toBe(false);
    expect(vm.symbol?.timingDisabled).toBe(false);
  });

  it('lists other symbols as swap targets, excluding the instance\'s own symbol', () => {
    const rectAsset = createVectorAsset('rect', { id: 'rect-asset', shapeType: 'rect' });
    const symP = createSymbolAsset({ id: 'symP', name: 'P', objects: [createSceneObject('rect-asset', { id: 'p-leaf' })], width: 10, height: 10 });
    const symQ = createSymbolAsset({ id: 'symQ', name: 'Q', objects: [createSceneObject('rect-asset', { id: 'q-leaf' })], width: 10, height: 10 });
    const p = createProject();
    p.assets = [rectAsset, symP, symQ];
    p.objects = [createSceneObject('symP', { id: 'inst' })];
    store.getState().commit(p);
    store.getState().selectObject('inst');
    const vm = inspectorViewModel(store.getState());
    if (vm.kind !== 'single') throw new Error('expected single');
    expect(vm.symbol?.swapTargets).toEqual([{ id: 'symQ', name: 'Q' }]);
  });
});

describe('inspectorViewModel — repeater (art-tools #3, task 5)', () => {
  it('eligible leaf, repeat off -> on:false with the RepeatSpec defaults', () => {
    store.getState().addVectorShape('rect', { x: 0, y: 0, width: 10, height: 10 });
    const vm = inspectorViewModel(store.getState());
    if (vm.kind !== 'single') throw new Error('expected single');
    expect(vm.repeat).toEqual({ on: false, count: 2, dx: 0, dy: 0, rotate: 0, scale: 1, stagger: 0 });
  });

  it('eligible leaf, repeat on -> on:true with the live spec values', () => {
    store.getState().addVectorShape('rect', { x: 0, y: 0, width: 10, height: 10 });
    store.getState().setRepeat({ count: 5, dx: 12, dy: -3, rotate: 15, scale: 1.5, stagger: 0.2 });
    const vm = inspectorViewModel(store.getState());
    if (vm.kind !== 'single') throw new Error('expected single');
    expect(vm.repeat).toEqual({ on: true, count: 5, dx: 12, dy: -3, rotate: 15, scale: 1.5, stagger: 0.2 });
  });

  it('toggleRepeat flips on/off through the store, VM defaults on re-enable', () => {
    store.getState().addVectorShape('rect', { x: 0, y: 0, width: 10, height: 10 });
    store.getState().toggleRepeat();
    let vm = inspectorViewModel(store.getState());
    if (vm.kind !== 'single') throw new Error('expected single');
    expect(vm.repeat?.on).toBe(true);
    expect(vm.repeat?.count).toBe(2);

    store.getState().toggleRepeat();
    vm = inspectorViewModel(store.getState());
    if (vm.kind !== 'single') throw new Error('expected single');
    expect(vm.repeat).toEqual({ on: false, count: 2, dx: 0, dy: 0, rotate: 0, scale: 1, stagger: 0 });
  });

  it('a symbol instance is ineligible -> repeat is null (canRepeat gate)', () => {
    const inner = createVectorAsset('rect', { id: 'inner-asset', shapeType: 'rect' });
    const sym = createSymbolAsset({
      id: 'sym',
      objects: [createSceneObject('inner-asset', { id: 'inner' })],
      width: 10,
      height: 10,
    });
    const p = createProject();
    p.assets = [inner, sym];
    p.objects = [createSceneObject('sym', { id: 'a' })];
    store.getState().commit(p);
    store.getState().selectObject('a');
    const vm = inspectorViewModel(store.getState());
    if (vm.kind !== 'single') throw new Error('expected single');
    expect(vm.repeat).toBeNull();
  });

  it('a group container never reaches the "single" repeat surface (kind "group" — canRepeat n/a)', () => {
    store.getState().addVectorShape('rect', { x: 0, y: 0, width: 10, height: 10 });
    const a = store.getState().selectedObjectId!;
    store.getState().addVectorShape('rect', { x: 20, y: 0, width: 10, height: 10 });
    const b = store.getState().selectedObjectId!;
    store.getState().selectObjects([a, b]);
    store.getState().groupSelected();
    const vm = inspectorViewModel(store.getState());
    // A group CONTAINER has no `repeat` field at all (InspectorGroupVM) — the store's own
    // canRepeat(obj, assets) also returns false for obj.isGroup, so a group is ineligible
    // by construction even though the VM never reaches the `single` branch to surface it.
    expect(vm.kind).toBe('group');
  });
});

describe('inspectorViewModel — text content/style panel (add-text tool, task 3)', () => {
  it('is null for a non-text object', () => {
    store.getState().addVectorShape('rect', { x: 0, y: 0, width: 10, height: 10 });
    const vm = inspectorViewModel(store.getState());
    if (vm.kind !== 'single') throw new Error('expected single');
    expect(vm.text).toBeNull();
  });

  it('reports the text asset fields, defaulting absent fontFamily/textAnchor', () => {
    const textAsset = createTextAsset({ id: 'text-a', content: 'Hello', fontSize: 48, fill: '#123456' });
    const p = createProject();
    p.assets = [textAsset];
    p.objects = [createSceneObject('text-a', { id: 'text1', name: 'Text 1', zOrder: 0 })];
    store.getState().commit(p);
    store.getState().selectObject('text1');
    const vm = inspectorViewModel(store.getState());
    if (vm.kind !== 'single') throw new Error('expected single');
    expect(vm.text).toEqual({
      content: 'Hello',
      fontSize: 48,
      fill: '#123456',
      fontFamily: '',
      textAnchor: 'start',
      scope: 'block',
      bold: false,
      italic: false,
      underline: false,
      letterSpacing: 0,
      align: 'left',
      width: null,
      lineHeight: 1.2,
      paragraphSpacing: 0,
      editing: false,
      field: null,
    });
  });

  it('reports fontFamily/textAnchor when set on the asset', () => {
    const textAsset = createTextAsset({ id: 'text-a', fontFamily: 'Georgia', textAnchor: 'middle' });
    const p = createProject();
    p.assets = [textAsset];
    p.objects = [createSceneObject('text-a', { id: 'text1', zOrder: 0 })];
    store.getState().commit(p);
    store.getState().selectObject('text1');
    const vm = inspectorViewModel(store.getState());
    if (vm.kind !== 'single') throw new Error('expected single');
    expect(vm.text?.fontFamily).toBe('Georgia');
    expect(vm.text?.textAnchor).toBe('middle');
  });

  it('setTextAssetFields intent dispatches to the store', () => {
    const textAsset = createTextAsset({ id: 'text-a', content: 'Hello' });
    const p = createProject();
    p.assets = [textAsset];
    p.objects = [createSceneObject('text-a', { id: 'text1', zOrder: 0 })];
    store.getState().commit(p);
    store.getState().selectObject('text1');
    const intents = inspectorIntents(store);
    intents.setTextAssetFields({ content: 'World' });
    const asset = store.getState().history.present.assets.find((a) => a.id === 'text-a');
    expect(asset?.kind === 'text' && asset.content).toBe('World');
  });
});

describe('inspectorViewModel — text-on-path (task 3)', () => {
  const STRAIGHT_PATH = { closed: false, nodes: [{ anchor: { x: 0, y: 0 } }, { anchor: { x: 100, y: 0 } }] };

  it('is null for a non-text object', () => {
    store.getState().addVectorShape('rect', { x: 0, y: 0, width: 10, height: 10 });
    const vm = inspectorViewModel(store.getState());
    if (vm.kind !== 'single') throw new Error('expected single');
    expect(vm.textPath).toBeNull();
  });

  it('unbound text: bound false, boundName null, offset 0, lists eligible path targets excluding non-paths, boolean results, and other text objects', () => {
    const textAsset = createTextAsset({ id: 'text-a' });
    const pathAsset = createVectorAsset('path', { id: 'path-a', path: STRAIGHT_PATH });
    const rectAsset = createVectorAsset('rect', { id: 'rect-a' });
    const boolPathAsset = createVectorAsset('path', { id: 'bool-path-a', path: STRAIGHT_PATH });
    const otherTextAsset = createTextAsset({ id: 'text-b' });
    const p = createProject();
    p.assets = [textAsset, pathAsset, rectAsset, boolPathAsset, otherTextAsset];
    p.objects = [
      createSceneObject('text-a', { id: 'text1', name: 'Text 1', zOrder: 0 }),
      createSceneObject('path-a', { id: 'path1', name: 'Path 1', zOrder: 1 }),
      createSceneObject('rect-a', { id: 'rect1', name: 'Rect 1', zOrder: 2 }),
      createSceneObject('bool-path-a', { id: 'bool1', name: 'Bool 1', zOrder: 3, boolean: { op: 'union', operandIds: ['x', 'y'] } }),
      createSceneObject('text-b', { id: 'text2', name: 'Text 2', zOrder: 4 }),
    ];
    store.getState().commit(p);
    store.getState().selectObject('text1');
    const vm = inspectorViewModel(store.getState());
    if (vm.kind !== 'single') throw new Error('expected single');
    expect(vm.textPath).toEqual({
      bound: false,
      boundName: null,
      offset: 0,
      pathTargets: [{ id: 'path1', name: 'Path 1' }],
      danglingTarget: false,
    });
  });

  it('bound text: bound true, boundName resolves the target, offset falls back to the static base', () => {
    const textAsset = createTextAsset({ id: 'text-a' });
    const pathAsset = createVectorAsset('path', { id: 'path-a', path: STRAIGHT_PATH });
    const p = createProject();
    p.assets = [textAsset, pathAsset];
    p.objects = [
      createSceneObject('text-a', { id: 'text1', name: 'Text 1', zOrder: 0, textPath: { pathObjectId: 'path1', startOffset: 0.4 } }),
      createSceneObject('path-a', { id: 'path1', name: 'Path 1', zOrder: 1 }),
    ];
    store.getState().commit(p);
    store.getState().selectObject('text1');
    const vm = inspectorViewModel(store.getState());
    if (vm.kind !== 'single') throw new Error('expected single');
    expect(vm.textPath?.bound).toBe(true);
    expect(vm.textPath?.boundName).toBe('Path 1');
    expect(vm.textPath?.offset).toBe(0.4);
    expect(vm.textPath?.danglingTarget).toBe(false);
  });

  it('danglingTarget: true only when bound to a pathObjectId that no longer resolves in the active scope', () => {
    const textAsset = createTextAsset({ id: 'text-a' });
    const p = createProject();
    p.assets = [textAsset];
    p.objects = [
      createSceneObject('text-a', { id: 'text1', name: 'Text 1', zOrder: 0, textPath: { pathObjectId: 'missing-path', startOffset: 0.2 } }),
    ];
    store.getState().commit(p);
    store.getState().selectObject('text1');
    const vm = inspectorViewModel(store.getState());
    if (vm.kind !== 'single') throw new Error('expected single');
    expect(vm.textPath?.bound).toBe(true);
    expect(vm.textPath?.boundName).toBeNull();
    expect(vm.textPath?.danglingTarget).toBe(true);
  });

  it('offset is track-sampled (interpolated) at the playhead when tracks.textPathOffset is non-empty', () => {
    const textAsset = createTextAsset({ id: 'text-a' });
    const pathAsset = createVectorAsset('path', { id: 'path-a', path: STRAIGHT_PATH });
    const p = createProject();
    p.assets = [textAsset, pathAsset];
    p.objects = [
      createSceneObject('text-a', { id: 'text1', zOrder: 0, textPath: { pathObjectId: 'path1', startOffset: 0 } }),
      createSceneObject('path-a', { id: 'path1', zOrder: 1 }),
    ];
    store.getState().commit(p);
    store.getState().selectObject('text1');
    store.getState().seek(0);
    store.getState().setTextPathOffset(0);
    store.getState().seek(2);
    store.getState().setTextPathOffset(1);
    store.getState().seek(1); // midpoint -> interpolated, not the 0 base
    const vm = inspectorViewModel(store.getState());
    if (vm.kind !== 'single') throw new Error('expected single');
    expect(vm.textPath?.offset).toBe(0.5);
  });

  it('bindTextPath/unbindTextPath/setTextPathOffset intents dispatch to the store', () => {
    const textAsset = createTextAsset({ id: 'text-a' });
    const pathAsset = createVectorAsset('path', { id: 'path-a', path: STRAIGHT_PATH });
    const p = createProject();
    p.assets = [textAsset, pathAsset];
    p.objects = [
      createSceneObject('text-a', { id: 'text1', zOrder: 0 }),
      createSceneObject('path-a', { id: 'path1', zOrder: 1 }),
    ];
    store.getState().commit(p);
    store.getState().selectObject('text1');
    const intents = inspectorIntents(store);
    intents.bindTextPath('path1');
    expect(store.getState().history.present.objects.find((o) => o.id === 'text1')?.textPath).toEqual({
      pathObjectId: 'path1',
      startOffset: 0,
    });
    intents.setTextPathOffset(0.7);
    intents.unbindTextPath();
    expect(store.getState().history.present.objects.find((o) => o.id === 'text1')?.textPath).toBeUndefined();
  });
});

describe('stage-size intent + presets', () => {
  it('exposes the stage presets', () => {
    expect(STAGE_PRESETS.map((p) => p.label)).toEqual(['720p', '1080p', 'Square', 'Portrait']);
  });

  it('setStageSize intent resizes the active artboard', () => {
    inspectorIntents(store).setStageSize(500, 400);
    expect(store.getState().history.present.meta.width).toBe(500);
    expect(store.getState().history.present.meta.height).toBe(400);
  });
});

describe('inferVariableInitial (M9)', () => {
  it('infers boolean from exact "true"/"false"', () => {
    expect(inferVariableInitial('true')).toBe(true);
    expect(inferVariableInitial('false')).toBe(false);
  });

  it('infers number from a numeric string', () => {
    expect(inferVariableInitial('42')).toBe(42);
    expect(inferVariableInitial('-3.5')).toBe(-3.5);
  });

  it('falls back to string for anything else, including near-misses', () => {
    expect(inferVariableInitial('hello')).toBe('hello');
    expect(inferVariableInitial('True')).toBe('True'); // case-sensitive, not the boolean
    expect(inferVariableInitial('')).toBe(''); // blank stays a string, not 0
    expect(inferVariableInitial('  ')).toBe('  ');
  });
});

describe('inspectorViewModel — M9 behaviors/variables/handlers (empty selection)', () => {
  it('reports empty variables/handlers/scenes when the project has no interactivity', () => {
    store.getState().selectObject(null);
    const vm = inspectorViewModel(store.getState());
    if (vm.kind !== 'empty') throw new Error('expected empty');
    expect(vm.variables).toEqual([]);
    expect(vm.handlers).toEqual([]);
    expect(vm.scenes.length).toBeGreaterThan(0); // the implicit single scene
  });

  it('surfaces declared variables + global handlers', () => {
    store.getState().addVariable('score', 0);
    store.getState().addBehavior(null, { event: 'keydown', key: 'ArrowLeft', actions: [] });
    store.getState().selectObject(null);
    const vm = inspectorViewModel(store.getState());
    if (vm.kind !== 'empty') throw new Error('expected empty');
    expect(vm.variables).toEqual([{ name: 'score', initial: 0 }]);
    expect(vm.handlers).toHaveLength(1);
    expect(vm.handlers[0].event).toBe('keydown');
  });

  it('behaviorTargets lists the active scope\'s objects', () => {
    store.getState().addVectorShape('rect', { x: 0, y: 0, width: 10, height: 10 });
    const id = store.getState().selectedObjectId!;
    store.getState().selectObject(null);
    const vm = inspectorViewModel(store.getState());
    if (vm.kind !== 'empty') throw new Error('expected empty');
    expect(vm.behaviorTargets.some((t) => t.id === id)).toBe(true);
  });
});

describe('inspectorViewModel — M9 behaviors (single object)', () => {
  it('reports the selected object\'s behaviors, empty by default', () => {
    store.getState().addVectorShape('rect', { x: 0, y: 0, width: 10, height: 10 });
    const vm = inspectorViewModel(store.getState());
    if (vm.kind !== 'single') throw new Error('expected single');
    expect(vm.behaviors).toEqual([]);
    expect(vm.scenes.length).toBeGreaterThan(0);
  });

  it('reflects a behavior added via addBehavior', () => {
    store.getState().addVectorShape('rect', { x: 0, y: 0, width: 10, height: 10 });
    const id = store.getState().selectedObjectId!;
    store.getState().addBehavior(id, { event: 'click', actions: [{ kind: 'play' }] });
    const vm = inspectorViewModel(store.getState());
    if (vm.kind !== 'single') throw new Error('expected single');
    expect(vm.behaviors).toHaveLength(1);
    expect(vm.behaviors[0].event).toBe('click');
  });
});

describe('inspectorIntents — M9 behaviors/variables', () => {
  it('addBehavior/updateBehavior/removeBehavior on an object dispatch to the store', () => {
    store.getState().addVectorShape('rect', { x: 0, y: 0, width: 10, height: 10 });
    const id = store.getState().selectedObjectId!;
    const intents = inspectorIntents(store);
    intents.addBehavior(id, { event: 'click', actions: [] });
    const behaviorId = store.getState().history.present.objects.find((o) => o.id === id)!.behaviors![0].id;
    intents.updateBehavior(id, behaviorId, { event: 'click', actions: [{ kind: 'pause' }] });
    expect(
      store.getState().history.present.objects.find((o) => o.id === id)!.behaviors![0].actions,
    ).toEqual([{ kind: 'pause' }]);
    intents.removeBehavior(id, behaviorId);
    expect(store.getState().history.present.objects.find((o) => o.id === id)!.behaviors).toBeUndefined();
  });

  it('addVariable/updateVariable/removeVariable dispatch to the store', () => {
    const intents = inspectorIntents(store);
    intents.addVariable('score', 0);
    expect(store.getState().history.present.interactions?.variables).toEqual([{ name: 'score', initial: 0 }]);
    intents.updateVariable('score', 5);
    expect(store.getState().history.present.interactions?.variables).toEqual([{ name: 'score', initial: 5 }]);
    intents.removeVariable('score');
    expect(store.getState().history.present.interactions).toBeUndefined();
  });
});

describe('inferVariableInitial non-finite guard', () => {
  it('treats Infinity/-Infinity/NaN strings as STRINGS (they do not survive JSON round-trips as numbers)', () => {
    expect(inferVariableInitial('Infinity')).toBe('Infinity');
    expect(inferVariableInitial('-Infinity')).toBe('-Infinity');
    expect(inferVariableInitial('NaN')).toBe('NaN');
    expect(inferVariableInitial('42')).toBe(42); // finite numerics unchanged
  });
});

describe('inspectorViewModel — mask layers', () => {
  function threeRects() {
    for (let i = 0; i < 3; i++) store.getState().addVectorShape('rect', { x: i * 20, y: 0, width: 10, height: 10 });
    return [...store.getState().history.present.objects].sort((a, b) => a.zOrder - b.zOrder);
  }

  it('multi: canCreateMask with 2+ selected; the intent creates the mask', () => {
    const [a, b, m] = threeRects();
    store.getState().selectObjects([a.id, b.id, m.id]);
    const vm = inspectorViewModel(store.getState());
    if (vm.kind !== 'multi') throw new Error('expected multi');
    expect(vm.canCreateMask).toBe(true);
    inspectorIntents(store).createMask();
    const mask = inspectorViewModel(store.getState());
    if (mask.kind !== 'single') throw new Error('expected single');
    expect(mask.mask).toEqual({ role: 'mask', maskedCount: 2, maskType: 'alpha', inverted: false });
    // Mask modes (spec 2026-11-14-mask-modes): the intent sets type / inversion.
    inspectorIntents(store).setMaskStyle({ maskType: 'luminance', maskInvert: true });
    const styled = inspectorViewModel(store.getState());
    if (styled.kind !== 'single') throw new Error('expected single');
    expect(styled.mask).toMatchObject({ maskType: 'luminance', inverted: true });
  });

  it('single: a masked object reports its mask; unmask/release intents unlink', () => {
    const [a, b, m] = threeRects();
    store.getState().selectObjects([a.id, b.id, m.id]);
    store.getState().createMask();
    store.getState().selectObject(a.id);
    const vm = inspectorViewModel(store.getState());
    if (vm.kind !== 'single') throw new Error('expected single');
    expect(vm.mask).toEqual({ role: 'masked', maskedCount: 0, maskName: m.name });
    inspectorIntents(store).unmaskSelected();
    const after = inspectorViewModel(store.getState());
    if (after.kind !== 'single') throw new Error('expected single');
    expect(after.mask).toBeNull();
    store.getState().selectObject(m.id);
    inspectorIntents(store).releaseMask();
    expect(store.getState().history.present.objects.some((o) => o.isMask || o.maskedBy)).toBe(false);
  });
});

describe('inspectorViewModel — filters', () => {
  it('cards in stack order with params sampled at the playhead, color only for colored kinds, intents round-trip', () => {
    store.getState().addVectorShape('rect', { x: 0, y: 0, width: 10, height: 10 });
    const intents = inspectorIntents(store);
    intents.addFilter('blur');
    intents.addFilter('dropShadow');
    let vm = inspectorViewModel(store.getState());
    if (vm.kind !== 'single') throw new Error('expected single');
    expect(vm.filters.map((f) => [f.kind, f.label, f.canMoveUp, f.canMoveDown])).toEqual([
      ['blur', 'Blur', false, true],
      ['dropShadow', 'Drop shadow', true, false],
    ]);
    expect(vm.filters[0].color).toBeNull();
    expect(vm.filters[1].color).toBe('#000000');
    expect(vm.filters[1].params.map((p) => p.name)).toEqual(['dx', 'dy', 'blur', 'opacity']);
    const blurId = vm.filters[0].id;
    intents.setFilterParam(blurId, 'blur', 10); // auto-key on (default) → track at t=0
    vm = inspectorViewModel(store.getState());
    if (vm.kind !== 'single') throw new Error('expected single');
    expect(vm.filters[0].params[0]).toMatchObject({ value: 10, animated: true, keyedHere: true, min: 0, max: 200 });
    intents.toggleFilter(blurId);
    vm = inspectorViewModel(store.getState());
    if (vm.kind !== 'single') throw new Error('expected single');
    expect(vm.filters[0].enabled).toBe(false);
  });

  it('a selected filter keyframe drives the easing editor (kind "filter")', () => {
    store.getState().addVectorShape('rect', { x: 0, y: 0, width: 10, height: 10 });
    const id = store.getState().selectedObjectId!;
    store.getState().addFilter('glow');
    const fid = store.getState().history.present.objects.find((o) => o.id === id)!.filters![0].id;
    store.getState().setFilterParam(fid, 'strength', 3);
    store.getState().selectFilterKeyframe({ objectId: id, key: `${fid}.strength`, time: 0 });
    const vm = inspectorViewModel(store.getState());
    if (vm.kind !== 'single') throw new Error('expected single');
    expect(vm.keyframe).toMatchObject({ kind: 'filter', header: 'glow strength @ 0s', inert: true });
  });

  it('groups get the filters section too', () => {
    for (let i = 0; i < 2; i++) store.getState().addVectorShape('rect', { x: i * 20, y: 0, width: 10, height: 10 });
    store.getState().selectObjects(store.getState().history.present.objects.map((o) => o.id));
    store.getState().groupSelected();
    inspectorIntents(store).addFilter('adjustColor');
    const vm = inspectorViewModel(store.getState());
    if (vm.kind !== 'group') throw new Error('expected group');
    expect(vm.filters.map((f) => f.kind)).toEqual(['adjustColor']);
  });
});

describe('blend mode (spec 2026-11-15-blend-modes)', () => {
  it('lists Normal first, reads a group’s mode and sets it through the intent', () => {
    expect(BLEND_MODE_OPTIONS[0]).toEqual({ value: 'normal', label: 'Normal' });
    expect(BLEND_MODE_OPTIONS.find((o) => o.value === 'color-dodge')?.label).toBe('Color Dodge');
    const s = store.getState();
    s.addVectorShape('rect', { x: 0, y: 0, width: 10, height: 10 });
    const a = store.getState().selectedObjectId!;
    s.addVectorShape('rect', { x: 20, y: 0, width: 10, height: 10 });
    store.getState().selectObjects([a, store.getState().selectedObjectId!]);
    store.getState().groupSelected();
    const intents = inspectorIntents(store);
    let vm = inspectorViewModel(store.getState());
    expect(vm.kind === 'group' && vm.blendMode).toBe('normal');
    intents.setBlendMode('screen');
    vm = inspectorViewModel(store.getState());
    expect(vm.kind === 'group' && vm.blendMode).toBe('screen');
    intents.setBlendMode('normal');
    vm = inspectorViewModel(store.getState());
    expect(vm.kind === 'group' && vm.blendMode).toBe('normal');
  });
});

describe('inspectorViewModel — camera panel (spec 2026-11-18-camera-tool)', () => {
  const camera = () => {
    const vm = inspectorViewModel(store.getState());
    if (vm.kind !== 'empty') throw new Error('expected empty');
    return vm.camera;
  };
  it('offers to add a camera at the default framing', () => {
    const c = camera()!;
    expect(c.exists).toBe(false);
    expect(c.pose.zoom).toBe(1);
  });
  it('reports the pose at the playhead and which axes are keyed there', () => {
    const s = store.getState();
    if (!s.autoKey) s.toggleAutoKey();
    s.seek(0);
    inspectorIntents(store).setCameraPose({ zoom: 2 });
    let c = camera()!;
    expect(c.exists).toBe(true);
    expect(c.pose.zoom).toBe(2);
    expect(c.axes.zoom).toEqual({ animated: true, keyed: true });
    expect(c.axes.x).toEqual({ animated: false, keyed: false });
    store.getState().seek(1);
    c = camera()!;
    expect(c.axes.zoom).toEqual({ animated: true, keyed: false });
  });
});
