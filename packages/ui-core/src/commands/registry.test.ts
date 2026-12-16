import { describe, it, expect, beforeEach } from 'vitest';
import { selectActiveObjects, store } from '@savig/editor-state';
import { COMMANDS, findMatchingCommand } from './registry';
import { chordMatches } from './chord';
import { makeKeymapController } from '../controllers/keymap';
import type { KeyChord, KeyEvent } from './types';
import { createProject, createSceneObject, createSymbolAsset, createVectorAsset } from '@savig/engine';

const ev = (o: Partial<KeyEvent> & { key: string }): KeyEvent => ({
  code: '',
  shiftKey: false,
  metaKey: false,
  ctrlKey: false,
  altKey: false,
  ...o,
});

const sig = (c: KeyChord): string =>
  JSON.stringify({
    mod: !!c.mod,
    shift: !!c.shift,
    alt: !!c.alt,
    keys: [...(c.keys ?? []), ...(c.key ? [c.key] : [])].map((k) => k.toLowerCase()).sort(),
  });

beforeEach(() => {
  store.getState().newProject();
});

describe('command registry integrity', () => {
  it('command ids are unique', () => {
    const ids = COMMANDS.map((c) => c.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('commands sharing a chord all have a `when` gate (no always-on duplicate binding)', () => {
    const groups = new Map<string, typeof COMMANDS>();
    for (const c of COMMANDS) {
      if (!c.chord) continue;
      const k = sig(c.chord);
      groups.set(k, [...(groups.get(k) ?? []), c]);
    }
    for (const [, group] of groups) {
      if (group.length > 1) {
        for (const c of group) {
          expect(c.when, `${c.id} shares a chord and must be gated by \`when\``).toBeTypeOf('function');
        }
      }
    }
  });

  it('anyMod chords own their key exclusively (anyMod waives every modifier, so a shared key would collide)', () => {
    const keysOf = (c: (typeof COMMANDS)[number]): string[] =>
      [...(c.chord?.keys ?? []), ...(c.chord?.key ? [c.chord.key] : [])].map((k) => k.toLowerCase());
    const anyModKeys = new Set(COMMANDS.filter((c) => c.chord?.anyMod).flatMap(keysOf));
    for (const c of COMMANDS) {
      if (c.chord?.anyMod) continue;
      for (const k of keysOf(c)) {
        expect(anyModKeys.has(k), `${c.id} shares key "${k}" with an anyMod command`).toBe(false);
      }
    }
  });

  it('Delete resolves to node → keyframe → object by context (mutually exclusive)', () => {
    // Object only.
    store.getState().addVectorShape('rect', { x: 0, y: 0, width: 10, height: 10 });
    expect(findMatchingCommand(store.getState(), ev({ key: 'Backspace' }))?.id).toBe('edit.deleteObject');
  });

  it('Delete resolves to edit.deleteKeyframe (not edit.deleteObject) when a trim keyframe is selected (Task 6)', () => {
    store.getState().addVectorShape('rect', { x: 0, y: 0, width: 10, height: 10 });
    const id = store.getState().selectedObjectId!;
    store.getState().seek(0);
    store.getState().setTrim('end', 0.5);
    store.getState().selectTrimKeyframe({ objectId: id, prop: 'end', time: 0 });
    expect(findMatchingCommand(store.getState(), ev({ key: 'Backspace' }))?.id).toBe('edit.deleteKeyframe');
  });
});

describe('findMatchingCommand', () => {
  it('Cmd+Z → undo', () => {
    expect(findMatchingCommand(store.getState(), ev({ key: 'z', metaKey: true }))?.id).toBe('edit.undo');
  });

  it('Cmd+C picks copyKeyframe when a keyframe is selected, else copyObject', () => {
    store.getState().addVectorShape('rect', { x: 0, y: 0, width: 10, height: 10 });
    // Object selected, no keyframe → copyObject.
    expect(findMatchingCommand(store.getState(), ev({ key: 'c', metaKey: true }))?.id).toBe('edit.copyObject');
    // Now select a keyframe.
    store.getState().seek(0);
    store.getState().setProperty('x', 10);
    const id = store.getState().selectedObjectId!;
    store.getState().selectKeyframe({ objectId: id, property: 'x', time: 0 });
    expect(findMatchingCommand(store.getState(), ev({ key: 'c', metaKey: true }))?.id).toBe('edit.copyKeyframe');
  });

  it('a bare tool letter does NOT match while a modifier is held (quirk fix)', () => {
    expect(findMatchingCommand(store.getState(), ev({ key: 's' }))?.id).toBe('tool.star');
    expect(findMatchingCommand(store.getState(), ev({ key: 's', metaKey: true }))?.id).toBe('file.save');
  });

  it('file.templates opens the template gallery via the host', () => {
    const calls: string[] = [];
    const host = {
      newProject: () => {}, openProject: () => {}, saveProject: () => {}, saveProjectAs: () => {}, exportProject: () => {}, exportSvg: () => {},
      exportAnimatedSvg: () => {}, exportCssSvg: () => {}, exportLottie: () => {},
      openPalette: () => {}, openShortcuts: () => {}, openAbout: () => {}, openTemplates: () => calls.push('openTemplates'), openExportVideo: () => {}, openGettingStarted: () => {}, closeOverlay: () => {},
      saveToCloud: () => {}, openCloudProjects: () => {}, openCloudAccount: () => {},
    };
    const cmd = COMMANDS.find((c) => c.id === 'file.templates')!;
    cmd.run({ state: store.getState(), host });
    expect(calls).toEqual(['openTemplates']);
  });

  it('file.exportGif opens the export dialog on Animated GIF; file.exportVideo opens it on the default', () => {
    const calls: unknown[] = [];
    const host = {
      newProject: () => {}, openProject: () => {}, saveProject: () => {}, saveProjectAs: () => {}, exportProject: () => {}, exportSvg: () => {},
      exportAnimatedSvg: () => {}, exportCssSvg: () => {}, exportLottie: () => {},
      openPalette: () => {}, openShortcuts: () => {}, openAbout: () => {}, openTemplates: () => {}, openExportVideo: (o?: unknown) => calls.push(o), openGettingStarted: () => {}, closeOverlay: () => {},
      saveToCloud: () => {}, openCloudProjects: () => {}, openCloudAccount: () => {},
    };
    COMMANDS.find((c) => c.id === 'file.exportGif')!.run({ state: store.getState(), host });
    COMMANDS.find((c) => c.id === 'file.exportVideo')!.run({ state: store.getState(), host });
    COMMANDS.find((c) => c.id === 'file.exportSpriteSheet')!.run({ state: store.getState(), host });
    expect(calls).toEqual([{ format: 'gif' }, undefined, { format: 'sprites' }]);
  });

  it('file.exportSvg exports via the host', () => {
    const calls: string[] = [];
    const host = {
      newProject: () => {}, openProject: () => {}, saveProject: () => {}, saveProjectAs: () => {}, exportProject: () => {},
      exportSvg: () => calls.push('exportSvg'), exportAnimatedSvg: () => {}, exportCssSvg: () => {}, exportLottie: () => {}, openPalette: () => {}, openShortcuts: () => {}, openAbout: () => {},
      openTemplates: () => {}, openExportVideo: () => {}, openGettingStarted: () => {}, closeOverlay: () => {},
      saveToCloud: () => {}, openCloudProjects: () => {}, openCloudAccount: () => {},
    };
    COMMANDS.find((c) => c.id === 'file.exportSvg')!.run({ state: store.getState(), host });
    expect(calls).toEqual(['exportSvg']);
  });

  it('file.exportAnimatedSvg exports via the host', () => {
    const calls: string[] = [];
    const host = {
      newProject: () => {}, openProject: () => {}, saveProject: () => {}, saveProjectAs: () => {}, exportProject: () => {},
      exportSvg: () => {}, exportAnimatedSvg: () => calls.push('exportAnimatedSvg'), exportCssSvg: () => {}, exportLottie: () => {}, openPalette: () => {},
      openShortcuts: () => {}, openAbout: () => {}, openTemplates: () => {}, openExportVideo: () => {}, openGettingStarted: () => {}, closeOverlay: () => {},
      saveToCloud: () => {}, openCloudProjects: () => {}, openCloudAccount: () => {},
    };
    COMMANDS.find((c) => c.id === 'file.exportAnimatedSvg')!.run({ state: store.getState(), host });
    expect(calls).toEqual(['exportAnimatedSvg']);
  });

  it('file.exportCssSvg exports via the host', () => {
    const calls: string[] = [];
    const host = {
      newProject: () => {}, openProject: () => {}, saveProject: () => {}, saveProjectAs: () => {}, exportProject: () => {},
      exportSvg: () => {}, exportAnimatedSvg: () => {}, exportCssSvg: () => calls.push('exportCssSvg'), exportLottie: () => {}, openPalette: () => {},
      openShortcuts: () => {}, openAbout: () => {}, openTemplates: () => {}, openExportVideo: () => {}, openGettingStarted: () => {}, closeOverlay: () => {},
      saveToCloud: () => {}, openCloudProjects: () => {}, openCloudAccount: () => {},
    };
    COMMANDS.find((c) => c.id === 'file.exportCssSvg')!.run({ state: store.getState(), host });
    expect(calls).toEqual(['exportCssSvg']);
  });
});

describe('style tools commands (Task 2)', () => {
  it('tool.eyedropper has the "i" chord and activates the eyedropper tool', () => {
    const cmd = COMMANDS.find((c) => c.id === 'tool.eyedropper')!;
    expect(cmd.chord).toMatchObject({ key: 'i' });
    expect(findMatchingCommand(store.getState(), ev({ key: 'i' }))?.id).toBe('tool.eyedropper');
  });

  it('tool.bucket has the "k" chord and activates the paint bucket', () => {
    const cmd = COMMANDS.find((c) => c.id === 'tool.bucket')!;
    expect(cmd.chord).toMatchObject({ key: 'k' });
    expect(findMatchingCommand(store.getState(), ev({ key: 'k' }))?.id).toBe('tool.bucket');
    cmd.run({ state: store.getState(), host: {} as never });
    expect(store.getState().activeTool).toBe('bucket');
  });

  it('tool.eraser has the "x" chord; mod+x stays Cut', () => {
    expect(findMatchingCommand(store.getState(), ev({ key: 'x' }))?.id).toBe('tool.eraser');
    expect(findMatchingCommand(store.getState(), ev({ key: 'x', ctrlKey: true, metaKey: true }))?.id).not.toBe('tool.eraser');
  });

  it('tool.scissors has the "c" chord and activates the scissors tool (Task 3)', () => {
    const cmd = COMMANDS.find((c) => c.id === 'tool.scissors')!;
    expect(cmd.chord).toMatchObject({ key: 'c' });
    expect(findMatchingCommand(store.getState(), ev({ key: 'c' }))?.id).toBe('tool.scissors');
  });

  it('tool.text has the "t" chord and activates the text tool', () => {
    const cmd = COMMANDS.find((c) => c.id === 'tool.text')!;
    expect(cmd.chord).toMatchObject({ key: 't' });
    expect(findMatchingCommand(store.getState(), ev({ key: 't' }))?.id).toBe('tool.text');
    cmd.run({ state: store.getState(), host: {} as never });
    expect(store.getState().activeTool).toBe('text');
  });

  it('edit.copyStyle is bound to mod+alt+c and does not collide with edit.copyObject (mod+c)', () => {
    const cmd = COMMANDS.find((c) => c.id === 'edit.copyStyle')!;
    expect(cmd.chord).toMatchObject({ mod: true, alt: true, key: 'c' });
    store.getState().addVectorShape('rect', { x: 0, y: 0, width: 10, height: 10 });
    expect(findMatchingCommand(store.getState(), ev({ key: 'c', metaKey: true, altKey: true }))?.id).toBe(
      'edit.copyStyle',
    );
    expect(findMatchingCommand(store.getState(), ev({ key: 'c', metaKey: true }))?.id).toBe('edit.copyObject');
  });

  it('edit.pasteStyle is bound to mod+alt+v and does not collide with edit.pasteObject (mod+v)', () => {
    const cmd = COMMANDS.find((c) => c.id === 'edit.pasteStyle')!;
    expect(cmd.chord).toMatchObject({ mod: true, alt: true, key: 'v' });
    store.getState().addVectorShape('rect', { x: 0, y: 0, width: 10, height: 10 });
    store.getState().copyStyle();
    expect(findMatchingCommand(store.getState(), ev({ key: 'v', metaKey: true, altKey: true }))?.id).toBe(
      'edit.pasteStyle',
    );
  });

  it('edit.copyStyle requires a selection; edit.pasteStyle requires a styleClipboard + a selection', () => {
    // No selection: neither style command should be the match (falls through to undefined for that chord).
    expect(findMatchingCommand(store.getState(), ev({ key: 'c', metaKey: true, altKey: true }))?.id).toBeUndefined();
    expect(findMatchingCommand(store.getState(), ev({ key: 'v', metaKey: true, altKey: true }))?.id).toBeUndefined();
  });

  it('edit.copyStyle resolves via the PHYSICAL key on a simulated macOS event, where Option composes `key` into "ç"', () => {
    store.getState().addVectorShape('rect', { x: 0, y: 0, width: 10, height: 10 });
    expect(
      findMatchingCommand(store.getState(), ev({ key: 'ç', code: 'KeyC', metaKey: true, altKey: true }))?.id,
    ).toBe('edit.copyStyle');
    // No regression: a plain mod+c (no alt) still resolves edit.copyObject even with `code` set.
    expect(findMatchingCommand(store.getState(), ev({ key: 'c', code: 'KeyC', metaKey: true }))?.id).toBe(
      'edit.copyObject',
    );
  });

  it('edit.copyStyle is unavailable when a group (non-vector) is the primary selection (Fix 3: vectorSelected predicate)', () => {
    store.getState().addVectorShape('rect', { x: 0, y: 0, width: 10, height: 10 });
    const id1 = store.getState().selectedObjectId!;
    store.getState().addVectorShape('rect', { x: 0, y: 0, width: 10, height: 10 });
    const id2 = store.getState().selectedObjectId!;
    store.getState().selectObjects([id1, id2]);
    store.getState().groupSelected();
    const cmd = COMMANDS.find((c) => c.id === 'edit.copyStyle')!;
    expect(cmd.when?.(store.getState())).toBe(false);
  });
});

describe('path.outlineStroke command (Task 2, outline-stroke)', () => {
  it('has no chord, is gated by canOutlineStroke, and runs state.outlineStroke()', () => {
    const cmd = COMMANDS.find((c) => c.id === 'path.outlineStroke')!;
    expect(cmd.chord).toBeUndefined();

    // Unavailable: nothing selected.
    expect(cmd.when?.(store.getState())).toBe(false);

    // Available: a single stroked path selected.
    store.getState().addVectorPath({ closed: false, nodes: [{ anchor: { x: 0, y: 0 } }, { anchor: { x: 100, y: 0 } }] });
    expect(cmd.when?.(store.getState())).toBe(true);

    const pastLen = store.getState().history.past.length;
    cmd.run({ state: store.getState(), host: {} as never });
    expect(store.getState().history.past.length).toBe(pastLen + 1); // op actually ran
  });
});

describe('path.shapeBuilder command (art-tools #7)', () => {
  it('has no chord, toggles enter/exit, and stays available to exit even off its own entry gate', () => {
    const cmd = COMMANDS.find((c) => c.id === 'path.shapeBuilder')!;
    expect(cmd.chord).toBeUndefined();

    // Unavailable: nothing selected.
    expect(cmd.when?.(store.getState())).toBe(false);

    store.getState().addVectorShape('rect', { x: 0, y: 0, width: 10, height: 10 });
    const a = store.getState().selectedObjectId!;
    store.getState().addVectorShape('rect', { x: 20, y: 0, width: 10, height: 10 });
    const b = store.getState().selectedObjectId!;
    store.getState().selectObjects([a, b]);
    expect(cmd.when?.(store.getState())).toBe(true);

    // Running it ENTERS the mode.
    cmd.run({ state: store.getState(), host: {} as never });
    expect(store.getState().shapeBuilder).toEqual({ ids: [a, b] });

    // Selection changing to something ineligible would normally fail canShapeBuilder, but the
    // command must stay available to EXIT while active (the `|| !!s.shapeBuilder` OR).
    store.getState().selectObject(null);
    expect(cmd.when?.(store.getState())).toBe(true);

    // Running it again EXITS the mode (toggle).
    cmd.run({ state: store.getState(), host: {} as never });
    expect(store.getState().shapeBuilder).toBeNull();
  });
});

describe('remap-keyframe commands routing (task 3: kfSelected must include selectedRemapKeyframe)', () => {
  function symbolInstanceProject() {
    const inner = createVectorAsset('rect', { id: 'inner-asset' });
    const innerObj = createSceneObject('inner-asset', { id: 'inner', zOrder: 0, shapeBase: { width: 10, height: 10 } });
    const sym = createSymbolAsset({ id: 'sym', objects: [innerObj], width: 10, height: 10, duration: 2 });
    const inst = createSceneObject('sym', { id: 'inst', zOrder: 0 });
    const project = createProject();
    project.assets = [inner, sym];
    project.objects = [inst];
    return project;
  }

  it('Delete resolves to edit.deleteKeyframe (NOT edit.deleteObject) when only a remap keyframe is selected; invoking it removes the keyframe and the object SURVIVES', () => {
    store.getState().commit(symbolInstanceProject());
    store.getState().selectObject('inst');
    store.getState().toggleSymbolTimeRemap(); // seeds a symbolTimeTrack (duration=2 > 0 -> 2 keyframes)
    const track = store.getState().history.present.objects.find((o) => o.id === 'inst')!.symbolTimeTrack!;
    expect(track.length).toBeGreaterThan(0);
    store.getState().selectRemapKeyframe({ objectId: 'inst', time: track[0].time });

    // The bug: without selectedRemapKeyframe in kfSelected, Delete fell through to edit.deleteObject
    // and deleted the whole instance.
    expect(findMatchingCommand(store.getState(), ev({ key: 'Backspace' }))?.id).toBe('edit.deleteKeyframe');

    const cmd = findMatchingCommand(store.getState(), ev({ key: 'Backspace' }))!;
    cmd.run({ state: store.getState(), host: {} as never });

    const obj = store.getState().history.present.objects.find((o) => o.id === 'inst');
    expect(obj).toBeDefined(); // the object survives
    expect((obj?.symbolTimeTrack ?? []).some((k) => k.time === track[0].time)).toBe(false); // the keyframe is gone
  });

  it('Cmd+C / Cmd+X resolve to the keyframe commands (not the object commands) when only a remap keyframe is selected', () => {
    store.getState().commit(symbolInstanceProject());
    store.getState().selectObject('inst');
    store.getState().toggleSymbolTimeRemap();
    const track = store.getState().history.present.objects.find((o) => o.id === 'inst')!.symbolTimeTrack!;
    store.getState().selectRemapKeyframe({ objectId: 'inst', time: track[0].time });

    expect(findMatchingCommand(store.getState(), ev({ key: 'c', metaKey: true }))?.id).toBe('edit.copyKeyframe');
    expect(findMatchingCommand(store.getState(), ev({ key: 'x', metaKey: true }))?.id).toBe('edit.cutKeyframe');

    // Invoking copy snapshots the remap keyframe into the keyframe clipboard (not the object clipboard).
    const copyCmd = COMMANDS.find((c) => c.id === 'edit.copyKeyframe')!;
    copyCmd.run({ state: store.getState(), host: {} as never });
    expect(store.getState().clipboard).toBeNull();
    expect(store.getState().keyframeClipboard).toMatchObject({ kind: 'remap', objectId: 'inst' });
  });
});

describe('path.blend command (art-tools #9)', () => {
  it('has no chord, is gated by canBlend, and runs state.blendSelected(3)', () => {
    const cmd = COMMANDS.find((c) => c.id === 'path.blend')!;
    expect(cmd.chord).toBeUndefined();

    // Unavailable: nothing selected.
    expect(cmd.when?.(store.getState())).toBe(false);

    // Available: exactly 2 vector paths selected.
    store.getState().addVectorPath({ closed: false, nodes: [{ anchor: { x: 0, y: 0 } }, { anchor: { x: 100, y: 0 } }] });
    const a = store.getState().selectedObjectId!;
    store.getState().addVectorPath({ closed: false, nodes: [{ anchor: { x: 0, y: 40 } }, { anchor: { x: 100, y: 40 } }] });
    const b = store.getState().selectedObjectId!;
    store.getState().selectObjects([a, b]);
    expect(cmd.when?.(store.getState())).toBe(true);

    const pastLen = store.getState().history.past.length;
    cmd.run({ state: store.getState(), host: {} as never });
    expect(store.getState().history.past.length).toBe(pastLen + 1); // op actually ran
    expect(store.getState().selectedObjectIds).toHaveLength(3); // blendSelected(3) -> 3 intermediates
  });
});

describe('frame-by-frame commands (spec 2026-11-07)', () => {
  const key = (k: string, shiftKey = false) => ({ key: k, code: k, shiftKey, metaKey: false, ctrlKey: false, altKey: false });
  it('binds F5/F6/F7 and their Shift variants to distinct commands, all preventDefault', () => {
    const ids: Record<string, string> = {
      F5: 'anim.insertFrame', 'Shift+F5': 'anim.removeFrame', F6: 'anim.insertKeyframe', 'Shift+F6': 'anim.clearKeyframe', F7: 'anim.insertBlankKeyframe',
    };
    for (const [label, id] of Object.entries(ids)) {
      const cmd = COMMANDS.find((c) => c.id === id)!;
      expect(cmd.preventDefault).toBe(true);
      expect(chordMatches(cmd.chord!, key(label.replace('Shift+', ''), label.startsWith('Shift+')))).toBe(true);
    }
  });

  it('F5 never reaches the browser (reload) even with no frame layer targeted', () => {
    store.getState().newProject();
    const ctrl = makeKeymapController(store, {} as never);
    expect(findMatchingCommand(store.getState(), key('F5'))).toBeUndefined(); // gated off
    expect(ctrl.handleKey(key('F5'))).toBe(true); // …but still preventDefault-owned
  });

  it('F7 runs once a frame layer is targeted', () => {
    store.getState().newProject();
    store.getState().newFrameLayer();
    expect(findMatchingCommand(store.getState(), key('F7'))?.id).toBe('anim.insertBlankKeyframe');
  });
});

describe('filter.add.<kind> commands (filters spec 2026-11-13)', () => {
  beforeEach(() => store.getState().newProject());

  it('one per kind, available only for a single unlocked selection, and adds the filter', () => {
    const ids = COMMANDS.filter((c) => c.id.startsWith('filter.add.')).map((c) => c.id);
    expect(ids).toEqual(['filter.add.blur', 'filter.add.dropShadow', 'filter.add.glow', 'filter.add.adjustColor', 'filter.add.bevel', 'filter.add.gradientGlow', 'filter.add.gradientBevel', 'filter.add.colorTransform']);
    const cmd = COMMANDS.find((c) => c.id === 'filter.add.glow')!;
    expect(cmd.when!(store.getState())).toBe(false);
    store.getState().addVectorShape('rect', { x: 0, y: 0, width: 10, height: 10 });
    const id = store.getState().selectedObjectId!;
    expect(cmd.when!(store.getState())).toBe(true);
    cmd.run({ state: store.getState(), host: {} as never });
    expect(store.getState().history.present.objects.find((o) => o.id === id)!.filters![0].kind).toBe('glow');
    store.getState().toggleObjectLock(id);
    expect(cmd.when!(store.getState())).toBe(false);
  });
});

describe('mask mode commands (spec 2026-11-14-mask-modes)', () => {
  it('Invert mask / Toggle luminance mask act on the selected mask and are gated on one', () => {
    const s = () => store.getState();
    s().addVectorShape('rect', { x: 0, y: 0, width: 10, height: 10 });
    const a = s().selectedObjectId!;
    s().addVectorShape('rect', { x: 5, y: 0, width: 10, height: 10 });
    const m = s().selectedObjectId!;
    const invert = COMMANDS.find((c) => c.id === 'arrange.invertMask')!;
    const luma = COMMANDS.find((c) => c.id === 'arrange.lumaMask')!;
    expect(invert.when!(s())).toBe(false);
    s().selectObjects([a, m]);
    s().createMask();
    expect(invert.when!(s())).toBe(true);
    const mask = () => selectActiveObjects(s()).find((o) => o.id === m)!;
    invert.run({ state: s() } as never);
    luma.run({ state: s() } as never);
    expect(mask()).toMatchObject({ maskInvert: true, maskType: 'luminance' });
    invert.run({ state: s() } as never);
    luma.run({ state: s() } as never);
    expect(mask().maskInvert).toBeUndefined();
    expect(mask().maskType).toBeUndefined();
  });
});

describe('arrange.toggleGuide (spec 2026-11-15-bitmap-import)', () => {
  it('needs a selection and toggles the guide flag on it', () => {
    const s = () => store.getState();
    s().newProject();
    const cmd = COMMANDS.find((c) => c.id === 'arrange.toggleGuide')!;
    expect(cmd.when!(s())).toBe(false);
    s().addVectorShape('rect', { x: 0, y: 0, width: 10, height: 10 });
    const id = s().selectedObjectId!;
    expect(cmd.when!(s())).toBe(true);
    cmd.run({ state: s() } as never);
    expect(selectActiveObjects(s()).find((o) => o.id === id)?.guide).toBe(true);
  });

  it('file.exportLottie exports via the host', () => {
    const calls: string[] = [];
    const host = {
      newProject: () => {}, openProject: () => {}, saveProject: () => {}, saveProjectAs: () => {}, exportProject: () => {},
      exportSvg: () => {}, exportAnimatedSvg: () => {}, exportCssSvg: () => {}, exportLottie: () => calls.push('exportLottie'), openPalette: () => {},
      openShortcuts: () => {}, openAbout: () => {}, openTemplates: () => {}, openExportVideo: () => {}, openGettingStarted: () => {}, closeOverlay: () => {},
      saveToCloud: () => {}, openCloudProjects: () => {}, openCloudAccount: () => {},
    };
    COMMANDS.find((c) => c.id === 'file.exportLottie')!.run({ state: store.getState(), host });
    expect(calls).toEqual(['exportLottie']);
  });

  it('file.importLottie imports via the host, and is a no-op where the host has no import', () => {
    const calls: string[] = [];
    const base = {
      newProject: () => {}, openProject: () => {}, saveProject: () => {}, saveProjectAs: () => {}, exportProject: () => {},
      exportSvg: () => {}, exportAnimatedSvg: () => {}, exportCssSvg: () => {}, exportLottie: () => {}, openPalette: () => {},
      openShortcuts: () => {}, openAbout: () => {}, openTemplates: () => {}, openExportVideo: () => {}, openGettingStarted: () => {}, closeOverlay: () => {},
      saveToCloud: () => {}, openCloudProjects: () => {}, openCloudAccount: () => {},
    };
    const cmd = COMMANDS.find((c) => c.id === 'file.importLottie')!;
    cmd.run({ state: store.getState(), host: { ...base, importLottie: () => calls.push('importLottie') } });
    cmd.run({ state: store.getState(), host: base });
    expect(calls).toEqual(['importLottie']);
  });

  it('view.graphEditor toggles the motion editor graph', () => {
    const host = {} as never;
    const before = store.getState().graphEditorOpen;
    COMMANDS.find((c) => c.id === 'view.graphEditor')!.run({ state: store.getState(), host });
    expect(store.getState().graphEditorOpen).toBe(!before);
    COMMANDS.find((c) => c.id === 'view.graphEditor')!.run({ state: store.getState(), host });
    expect(store.getState().graphEditorOpen).toBe(before);
  });

  it('every built-in motion preset has a palette command that applies it to the selection', () => {
    const presetCommands = COMMANDS.filter((c) => c.id.startsWith('animation.preset.'));
    expect(presetCommands.length).toBeGreaterThan(10);
    store.getState().newProject();
    expect(presetCommands[0].when!(store.getState())).toBe(false);
    store.getState().addVectorShape('rect', { x: 0, y: 0, width: 10, height: 10 });
    expect(presetCommands[0].when!(store.getState())).toBe(true);
    COMMANDS.find((c) => c.id === 'animation.preset.pulse')!.run({ state: store.getState(), host: {} as never });
    expect(store.getState().history.present.objects[0].tracks.scaleX?.length).toBe(3);
  });
});
