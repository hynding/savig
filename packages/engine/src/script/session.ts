// M9 interactivity: the one interactive-session seam shared by the editor's preview mode and the
// exported runtime (spec §5). Pure state machine — never touches DOM or WebAudio; all playback
// intents and clock reads go through the injected `SessionHost`.

import { projectScenes, resolveTimeline, sceneAtTime } from '../scenes';
import { sampleObject } from '../sample';
import { buttonInstanceIds } from '../button';
import type { Behavior, BehaviorAction, ButtonState, GlobalEventKind, ObjectOverride, PointerEventKind, Project, SceneObject } from '../types';
import { parse, type ParseResult, type Value } from './parse';
import { evaluate, type EvalEnv } from './evaluate';
import { inputFieldInitials } from '../textFields';
import {
  authoredClipTime, clipFinished, clipFrameAt, clipFrameTime, clipInfo, clipLabelTime, clipTimeAt, fitClipTime,
  type ClipInfo, type ClipState,
} from '../clipControl';

/** Injected by the consumer (editor preview / exported runtime). The session never touches DOM
 *  or WebAudio directly — every playback intent and clock read goes through this. `seek(t)`
 *  preserves the current playing state (a running game is never paused by `gotoScene`). */
export interface SessionHost {
  play(): void;
  pause(): void;
  seek(t: number): void;
  /** Master time (seconds), for the `time`/`sceneTime`/`sceneIndex` SavigScript built-ins. */
  now(): number;
  /** Seeded in tests; backs the `random()` built-in. */
  random(): number;
  warn(message: string): void;
  /** Sounds from scripts and buttons (roadmap 19). Optional: a host without them is silent. */
  playSound?(assetId: string, volume: number): void;
  /** Stop one sound, or every sound scripts and buttons started (no id). */
  stopSound?(assetId?: string): void;
  /** Real time in seconds (any origin) for movie clips a script controls, which run while the
   *  main timeline is stopped (roadmap 20). Absent = `now()`, so clips follow the main clock. */
  wallNow?(): number;
  /** Drag and drop (roadmap 20): an object's drawn bounds now, in the stage space that
   *  `pointerMove` reports (current overrides included). Absent / undefined = can't measure, so
   *  hitTest errors and lockCenter is ignored. */
  bounds?(objectId: string): { x: number; y: number; width: number; height: number } | undefined;
  /** Open a link (roadmap 20). Only http(s) and mailto links reach it. Absent = links do nothing. */
  openUrl?(url: string, newWindow: boolean): void;
}

/** Links a script may open (roadmap 20): web pages and mail. */
export function isSafeScriptUrl(url: string): boolean {
  return /^(https?:\/\/|mailto:)/i.test(url.trim()) && url.length <= 2000 && !/[\s<>"]/.test(url.trim());
}

/** Fill colours a script may set (roadmap 20): hex, rgb()/hsl() and plain colour names. */
export function isSafeScriptColor(c: string): boolean {
  return /^#[0-9a-f]{3,8}$/i.test(c) || /^(rgb|hsl)a?\([\d\s.,%]+\)$/i.test(c) || /^[a-z]{3,20}$/i.test(c);
}

export interface InteractiveSession {
  /** chain = authored ancestor ids, leaf-first (see `resolveAuthoredChain`). */
  firePointer(kind: PointerEventKind, chain: string[]): void;
  fireKey(kind: 'keydown' | 'keyup', key: string): void;
  /** The pointer moved to (x, y) in stage space (roadmap 20): feeds mouseX / mouseY and moves a
   *  dragged object. */
  pointerMove(x: number, y: number): void;
  /** The object being dragged, else null. */
  dragging(): string | null;
  /** Hover tracking via chain diffing; `null` = pointer left the stage. */
  pointerAt(authoredChain: string[] | null): void;
  /** Consumers call on EVERY applied frame and on ANY seek — scene-identity events fire even
   *  while scrubbing/jumping paused. */
  tickTo(masterTime: number, playing: boolean): void;
  overrides(): ReadonlyMap<string, ObjectOverride>;
  vars(): ReadonlyMap<string, Value>;
  /** Set a variable from outside a handler (an input text field the viewer types in). Notifies
   *  when the value changed. */
  setVar(name: string, value: Value): void;
  /** Button symbols (spec 2026-11-19-button-symbols): the state of every button instance that is
   *  not in Up — 'over' while hovered, 'down' while hovered and pressed. Keyed by authored id;
   *  pass it to the frame painter as `buttonStates`. */
  buttonStates(): ReadonlyMap<string, ButtonState>;
  /** Movie-clip control (roadmap 20): the internal time of every symbol instance a script took
   *  control of, keyed by authored instance id, at this moment. Pass it to the frame painter as
   *  `clipTimes`. Empty until a clip action runs. */
  clipTimes(): ReadonlyMap<string, number>;
  /** True while a controlled clip is playing: a player keeps painting frames even when the main
   *  timeline is stopped. */
  animating(): boolean;
  /** Fires after any handled event or tick that changed vars or overrides. */
  onChange(cb: () => void): () => void;
  reset(): void;
}

const CASCADE_LIMIT = 8;

export function createSession(project: Project, host: SessionHost): InteractiveSession {
  // --- Behaviors index (built once) -------------------------------------------------------
  const objectBehaviors = new Map<string, Behavior[]>();
  // xOf/yOf lookup index: authored object + owning scene id, built once — the project is
  // immutable for the session's lifetime, so per-eval scene walks would be pure waste.
  const objectIndex = new Map<string, { obj: SceneObject; sceneId: string }>();
  for (const scene of projectScenes(project)) {
    for (const o of scene.objects) {
      if (o.behaviors && o.behaviors.length > 0) objectBehaviors.set(o.id, o.behaviors);
      objectIndex.set(o.id, { obj: o, sceneId: scene.id });
    }
  }
  const globalHandlers: Behavior[] = project.interactions?.handlers ?? [];

  // --- State --------------------------------------------------------------------------------
  const declaredInitials = new Map<string, Value>();
  for (const v of project.interactions?.variables ?? []) declaredInitials.set(v.name, v.initial);
  // Input text fields (roadmap 17) start with their own text.
  for (const [k, v] of inputFieldInitials(project)) if (!declaredInitials.has(k)) declaredInitials.set(k, v);
  const vars = new Map<string, Value>(declaredInitials);
  const overrides = new Map<string, ObjectOverride>();
  let hoverChain: string[] = [];
  // Button symbols: which button instances exist, which are pressed, and the derived state map.
  const buttonIds = buttonInstanceIds(project);
  let pressed = new Set<string>();
  let buttonStateMap = new Map<string, ButtonState>();
  // Button sounds per button instance (authored id), from its symbol.
  const buttonSoundsById = new Map<string, Partial<Record<ButtonState, string>>>();
  for (const id of buttonIds) {
    const asset = project.assets.find((a) => a.id === objectIndex.get(id)?.obj.assetId);
    if (asset?.kind === 'symbol' && asset.buttonSounds && Object.keys(asset.buttonSounds).length) buttonSoundsById.set(id, asset.buttonSounds);
  }
  // Movie clips a script controls (roadmap 20), by authored instance id.
  const clips = new Map<string, ClipState>();
  const clipInfoCache = new Map<string, ClipInfo | null>();
  const wallNow = (): number => (host.wallNow ? host.wallNow() : host.now());
  // Drag and drop (roadmap 20): the pointer in stage space and the object following it.
  let mouse = { x: 0, y: 0 };
  let drag: { id: string; px: number; py: number; dx: number; dy: number; serial: number } | null = null;
  let eventSerial = 0;
  // Timers (roadmap 20): next due wall time, and the repeat interval when repeating.
  const timers = new Map<string, { due: number; every?: number }>();
  const TIMER_MIN = 0.01;
  let lastSceneId: string | null = null;
  let processing = false;
  let pendingTime: number | null = null;
  let changed = false;
  const listeners = new Set<() => void>();
  const warnedMessages = new Set<string>();
  const parseCache = new Map<string, ParseResult>();

  // --- SavigScript plumbing -------------------------------------------------------------------
  function getAst(src: string): ParseResult {
    let r = parseCache.get(src);
    if (!r) {
      r = parse(src);
      parseCache.set(src, r);
    }
    return r;
  }

  function warnOnce(message: string): void {
    if (warnedMessages.has(message)) return;
    warnedMessages.add(message);
    host.warn(message);
  }

  // xOf('id')/yOf('id'): the object's SAMPLED animated base x/y at its own scene's local
  // clock (root/single-scene = master time). Read-only numbers — the sandbox's only window
  // onto the document, which is why collision guards can target keyframed objects without
  // hand-recomputing their motion from `time`. O(1) via objectIndex + env()'s span list.
  function objectPos(id: string, axis: 'x' | 'y', t: number, spans: ReturnType<typeof resolveTimeline>): number | undefined {
    const entry = objectIndex.get(id);
    if (!entry) return undefined;
    let local = t;
    if (project.scenes) {
      const span = spans.find((s) => s.scene.id === entry.sceneId);
      if (span) local = Math.min(Math.max(0, t - span.start), span.scene.duration);
    }
    return sampleObject(entry.obj, local)[axis];
  }

  function env(): EvalEnv {
    const t = host.now();
    const sample = sceneAtTime(project, t);
    const spans = resolveTimeline(project);
    const index = spans.findIndex((s) => s.scene.id === sample.primary.scene.id);
    return {
      vars,
      time: t,
      sceneIndex: index < 0 ? 0 : index,
      sceneTime: sample.primary.localTime,
      random: host.random,
      objectX: (id) => objectPos(id, 'x', t, spans),
      objectY: (id) => objectPos(id, 'y', t, spans),
      mouseX: mouse.x,
      mouseY: mouse.y,
      hitTest: (a, b) => {
        const ba = host.bounds?.(a);
        const bb = host.bounds?.(b);
        if (!ba || !bb) return undefined;
        return ba.x < bb.x + bb.width && bb.x < ba.x + ba.width && ba.y < bb.y + bb.height && bb.y < ba.y + ba.height;
      },
      clipFrame: (id) => {
        const time = clipTime(id);
        return time === undefined ? undefined : clipFrameAt(time, project.meta.fps);
      },
    };
  }

  // --- Movie clips (roadmap 20) ----------------------------------------------------------------
  function infoOf(id: string): ClipInfo | null {
    if (!clipInfoCache.has(id)) {
      const entry = objectIndex.get(id);
      clipInfoCache.set(id, entry ? clipInfo(entry.obj, project) : null);
    }
    return clipInfoCache.get(id) ?? null;
  }

  /** The instance's scene-local time now (master time for a single-scene project). */
  function sceneLocal(id: string): number {
    const t = host.now();
    const entry = objectIndex.get(id);
    if (!entry || !project.scenes) return t;
    const span = resolveTimeline(project).find((s) => s.scene.id === entry.sceneId);
    return span ? Math.min(Math.max(0, t - span.start), span.scene.duration) : t;
  }

  /** A symbol instance's internal time now: its controlled clock, else its authored timing.
   *  Undefined when `id` is not a symbol instance. */
  function clipTime(id: string): number | undefined {
    const info = infoOf(id);
    if (!info) return undefined;
    const state = clips.get(id);
    if (state) return clipTimeAt(state, info, wallNow());
    const entry = objectIndex.get(id);
    return entry ? authoredClipTime(entry.obj, project, sceneLocal(id)) : undefined;
  }

  function setClip(id: string, playing: boolean, base: number): void {
    const info = infoOf(id);
    if (!info) return;
    clips.set(id, { playing, base: fitClipTime(base, info), at: wallNow() });
    changed = true;
  }

  function clipTarget(id: string | undefined, kind: string): string | undefined {
    if (!id) return undefined;
    if (infoOf(id)) return id;
    warnOnce(`${kind}: "${id}" is not a symbol instance`);
    return undefined;
  }

  /** Evaluates a SavigScript source string; returns the value, or `null` (and warns once per
   *  distinct message) on a parse/eval error — the caller skips whatever it was building. */
  function evalArg(src: string): Value | null {
    const parsed = getAst(src);
    if (!parsed.ok) {
      warnOnce(parsed.message);
      return null;
    }
    const result = evaluate(parsed.ast, env());
    if (!result.ok) {
      warnOnce(result.message);
      return null;
    }
    return result.value;
  }

  function evalGuard(src: string): boolean {
    return evalArg(src) === true; // non-boolean (incl. the error sentinel) => skip
  }

  // --- Object lookup (top-level authored objects across every scene) ------------------------
  function findObject(id: string): SceneObject | undefined {
    for (const scene of projectScenes(project)) {
      const o = scene.objects.find((x) => x.id === id);
      if (o) return o;
    }
    return undefined;
  }

  function isTextObject(id: string): boolean {
    const obj = findObject(id);
    if (!obj) return false;
    const asset = project.assets.find((a) => a.id === obj.assetId);
    return asset?.kind === 'text';
  }

  // --- Overrides ------------------------------------------------------------------------------
  function setOverride(id: string, patch: Partial<ObjectOverride>): void {
    const prev = overrides.get(id) ?? {};
    overrides.set(id, { ...prev, ...patch });
    changed = true;
  }

  // --- Playback: session-observed seek (see spec §5 re-entrancy note) -----------------------
  function seekAndRecord(t: number): void {
    host.seek(t);
    pendingTime = t;
  }

  // --- Actions --------------------------------------------------------------------------------
  function runAction(action: BehaviorAction, ownerObjectId: string | null): void {
    const targetId = action.args?.targetId ?? ownerObjectId ?? undefined;
    switch (action.kind) {
      case 'play':
        host.play();
        return;
      case 'pause':
        host.pause();
        return;
      case 'stop':
        host.pause();
        seekAndRecord(0);
        return;
      case 'seek': {
        const raw = action.args?.time;
        if (raw === undefined) return;
        const v = evalArg(raw);
        if (typeof v !== 'number') return;
        seekAndRecord(Math.max(0, v));
        return;
      }
      case 'gotoScene': {
        const sceneId = action.args?.sceneId;
        if (!sceneId) return;
        const span = resolveTimeline(project).find((s) => s.scene.id === sceneId);
        if (!span) return;
        seekAndRecord(span.start);
        return;
      }
      case 'setVar': {
        const name = action.args?.name;
        const raw = action.args?.value;
        if (!name || raw === undefined) return;
        const v = evalArg(raw);
        if (v === null) return;
        vars.set(name, v);
        changed = true;
        return;
      }
      case 'show':
      case 'hide': {
        if (!targetId) return;
        setOverride(targetId, { hidden: action.kind === 'hide' });
        return;
      }
      case 'setOpacity': {
        if (!targetId) return;
        const raw = action.args?.value;
        if (raw === undefined) return;
        const v = evalArg(raw);
        if (typeof v !== 'number') return;
        setOverride(targetId, { opacity: Math.min(1, Math.max(0, v)) });
        return;
      }
      case 'setPosition': {
        if (!targetId) return;
        const patch: ObjectOverride = {};
        const dxSrc = action.args?.dx;
        const dySrc = action.args?.dy;
        if (dxSrc !== undefined) {
          const v = evalArg(dxSrc);
          if (typeof v !== 'number') return; // errored arg skips the WHOLE action
          patch.dx = v;
        }
        if (dySrc !== undefined) {
          const v = evalArg(dySrc);
          if (typeof v !== 'number') return;
          patch.dy = v;
        }
        if (Object.keys(patch).length === 0) return;
        setOverride(targetId, patch);
        return;
      }
      case 'playSound': {
        const assetId = action.args?.assetId;
        if (!assetId) return;
        const raw = action.args?.volume;
        let volume = 1;
        if (raw !== undefined) {
          const v = evalArg(raw);
          if (typeof v !== 'number') return;
          volume = Math.min(1, Math.max(0, v));
        }
        host.playSound?.(assetId, volume);
        return;
      }
      case 'stopSound': {
        const assetId = action.args?.assetId;
        if (assetId) host.stopSound?.(assetId);
        return;
      }
      case 'stopAllSounds':
        host.stopSound?.();
        return;
      case 'clipPlay':
      case 'clipStop': {
        const id = clipTarget(targetId, action.kind);
        if (!id) return;
        const now = clipTime(id) ?? 0;
        setClip(id, action.kind === 'clipPlay', now);
        return;
      }
      case 'clipGoto': {
        const id = clipTarget(targetId, action.kind);
        if (!id) return;
        let time: number | undefined;
        const label = action.args?.label;
        if (label !== undefined && label !== '') {
          const asset = project.assets.find((a) => a.id === objectIndex.get(id)?.obj.assetId);
          time = asset?.kind === 'symbol' ? clipLabelTime(asset, label) : undefined;
          if (time === undefined) {
            warnOnce(`clipGoto: no frame label "${label}" in "${id}"`);
            return;
          }
        } else {
          const raw = action.args?.frame;
          if (raw === undefined) return;
          const v = evalArg(raw);
          if (typeof v !== 'number') return;
          time = clipFrameTime(v, project.meta.fps);
        }
        setClip(id, action.args?.play === 'true', time);
        return;
      }
      case 'clipStep': {
        const id = clipTarget(targetId, action.kind);
        if (!id) return;
        let by = 1;
        const raw = action.args?.by;
        if (raw !== undefined) {
          const v = evalArg(raw);
          if (typeof v !== 'number' || !Number.isFinite(v)) return;
          by = Math.trunc(v);
        }
        const fps = project.meta.fps;
        const frame = clipFrameAt(clipTime(id) ?? 0, fps);
        const info = infoOf(id)!;
        const last = Math.max(1, clipFrameAt(info.duration, fps) - (info.loop ? 1 : 0));
        // Stepping past either end wraps on a looping clip and stops at the end otherwise.
        let next = frame + by;
        if (info.loop) next = ((((next - 1) % last) + last) % last) + 1;
        else next = Math.min(Math.max(1, next), last);
        setClip(id, false, clipFrameTime(next, fps));
        return;
      }
      case 'startDrag': {
        if (!targetId || !objectIndex.has(targetId)) return;
        if (drag && drag.id !== targetId) endDrag();
        const prev = overrides.get(targetId);
        let dx = prev?.dx ?? 0;
        let dy = prev?.dy ?? 0;
        if (action.args?.lockCenter === 'true') {
          const b = host.bounds?.(targetId);
          if (b) {
            dx += mouse.x - (b.x + b.width / 2);
            dy += mouse.y - (b.y + b.height / 2);
            setOverride(targetId, { dx, dy });
          }
        }
        drag = { id: targetId, px: mouse.x, py: mouse.y, dx, dy, serial: eventSerial };
        changed = true;
        return;
      }
      case 'stopDrag':
        endDrag();
        return;
      case 'startTimer': {
        const name = action.args?.name;
        const raw = action.args?.seconds;
        if (!name || raw === undefined) return;
        const v = evalArg(raw);
        if (typeof v !== 'number' || !Number.isFinite(v)) return;
        const secs = Math.max(TIMER_MIN, v);
        timers.set(name, { due: wallNow() + secs, ...(action.args?.repeat === 'true' ? { every: secs } : {}) });
        changed = true;
        return;
      }
      case 'stopTimer': {
        const name = action.args?.name;
        if (name && timers.delete(name)) changed = true;
        return;
      }
      case 'openUrl': {
        const url = action.args?.url;
        if (!url) return;
        if (!isSafeScriptUrl(url)) {
          warnOnce(`openUrl: only http(s) and mailto links open ("${url.slice(0, 80)}")`);
          return;
        }
        host.openUrl?.(url.trim(), action.args?.newWindow === 'true');
        return;
      }
      case 'setRotation': {
        if (!targetId) return;
        const raw = action.args?.value;
        if (raw === undefined) return;
        const v = evalArg(raw);
        if (typeof v !== 'number' || !Number.isFinite(v)) return;
        setOverride(targetId, { ...pivotFor(targetId), rotation: v });
        return;
      }
      case 'setScale': {
        if (!targetId) return;
        const rx = action.args?.x;
        if (rx === undefined) return;
        const x = evalArg(rx);
        if (typeof x !== 'number' || !Number.isFinite(x)) return;
        let y = x;
        if (action.args?.y !== undefined) {
          const vy = evalArg(action.args.y);
          if (typeof vy !== 'number' || !Number.isFinite(vy)) return;
          y = vy;
        }
        setOverride(targetId, { ...pivotFor(targetId), scaleX: x, scaleY: y });
        return;
      }
      case 'setFill': {
        if (!targetId) return;
        const raw = action.args?.value;
        if (raw === undefined) return;
        const v = evalArg(raw);
        if (typeof v !== 'string' || !isSafeScriptColor(v)) {
          warnOnce(`setFill: "${String(v)}" is not a colour`);
          return;
        }
        setOverride(targetId, { fill: v });
        return;
      }
      case 'setText': {
        if (!targetId) return;
        if (!isTextObject(targetId)) return; // runtime no-op on a non-text target (defense in depth)
        const raw = action.args?.value;
        if (raw === undefined) return;
        const v = evalArg(raw);
        if (v === null) return;
        setOverride(targetId, { text: typeof v === 'string' ? v : String(v) });
        return;
      }
    }
  }

  function runActions(behavior: Behavior, ownerObjectId: string | null): void {
    for (const action of behavior.actions) {
      if (action.if !== undefined && !evalGuard(action.if)) continue; // skip THIS action only
      runAction(action, ownerObjectId);
    }
  }

  /** The pivot a rotation / scale override turns about: kept once set, else the object's drawn
   *  centre without the move a drag or setPosition added (the pivot sits inside that translate),
   *  else its animated position. */
  function pivotFor(id: string): { pivotX: number; pivotY: number } {
    const prev = overrides.get(id);
    if (prev?.pivotX !== undefined && prev.pivotY !== undefined) return { pivotX: prev.pivotX, pivotY: prev.pivotY };
    const b = host.bounds?.(id);
    if (b) return { pivotX: b.x + b.width / 2 - (prev?.dx ?? 0), pivotY: b.y + b.height / 2 - (prev?.dy ?? 0) };
    const entry = objectIndex.get(id);
    const s = entry ? sampleObject(entry.obj, sceneLocal(id)) : { x: 0, y: 0 };
    return { pivotX: s.x, pivotY: s.y };
  }

  /** Fires every timer that is due (roadmap 20). A repeating timer that fell far behind fires
   *  once and catches up rather than bursting. */
  function pollTimers(): void {
    if (timers.size === 0) return;
    const now = wallNow();
    for (const [name, t] of [...timers]) {
      if (now < t.due) continue;
      if (t.every !== undefined) {
        t.due = now - t.due > t.every ? now + t.every : t.due + t.every;
      } else {
        timers.delete(name);
      }
      changed = true;
      for (const b of globalHandlers) if (b.event === 'timer' && b.key === name) runActions(b, null);
    }
  }

  /** Ends a drag: the object stays where it was let go and gets its `drop` event. */
  function endDrag(): void {
    if (!drag) return;
    const id = drag.id;
    drag = null;
    changed = true;
    fireForOwner(id, 'drop');
  }

  // --- Dispatch -------------------------------------------------------------------------------
  function fireForOwner(ownerId: string, kind: PointerEventKind): void {
    const behaviors = objectBehaviors.get(ownerId) ?? [];
    for (const b of behaviors) {
      if (b.event === kind) runActions(b, ownerId);
    }
  }

  function fireSceneEvent(event: 'sceneStart' | 'sceneEnd', sceneId: string): void {
    for (const b of globalHandlers) {
      if (b.event === event && (b.sceneId === undefined || b.sceneId === sceneId)) {
        runActions(b, null);
      }
    }
  }

  function fireGlobal(event: GlobalEventKind): void {
    for (const b of globalHandlers) {
      if (b.event === event) runActions(b, null);
    }
  }

  function emitSceneChange(t: number): void {
    const id = sceneAtTime(project, t).primary.scene.id;
    if (id !== lastSceneId) {
      if (lastSceneId !== null) fireSceneEvent('sceneEnd', lastSceneId);
      fireSceneEvent('sceneStart', id);
      lastSceneId = id;
    }
  }

  function diffHover(chain: string[] | null): void {
    const next = chain ?? [];
    const prevSet = new Set(hoverChain);
    const nextSet = new Set(next);
    for (const id of hoverChain) {
      if (!nextSet.has(id)) fireForOwner(id, 'hoverLeave');
    }
    for (const id of next) {
      if (!prevSet.has(id)) fireForOwner(id, 'hoverEnter');
    }
    hoverChain = next;
  }

  /** Re-derives each button instance's state from hover + press; flags a change when it moved. */
  function updateButtons(): void {
    if (buttonIds.size === 0) return;
    const next = new Map<string, ButtonState>();
    for (const id of hoverChain) {
      if (buttonIds.has(id)) next.set(id, pressed.has(id) ? 'down' : 'over');
    }
    const same = next.size === buttonStateMap.size && [...next].every(([k, v]) => buttonStateMap.get(k) === v);
    if (!same) {
      // Button sounds (roadmap 19): an instance entering a state plays that state's sound.
      if (host.playSound && buttonSoundsById.size) {
        for (const [id, sounds] of buttonSoundsById) {
          const was = buttonStateMap.get(id) ?? 'up';
          const now = next.get(id) ?? 'up';
          const sound = was !== now ? sounds[now] : undefined;
          if (sound) host.playSound(sound, 1);
        }
      }
      buttonStateMap = next;
      changed = true;
    }
  }

  function notify(): void {
    for (const cb of listeners) cb();
  }

  // --- Cascade guard / re-entrancy (spec §5) --------------------------------------------------
  // External entry points funnel through here. Re-entrant calls made WHILE a handler chain is
  // executing (incl. a consumer's tickTo reacting synchronously to an action's own host.seek) do
  // not recurse: tickTo's re-entrant time is recorded as pendingTime, everything else is dropped.
  // After the outer call's own work, the drain loop processes up to CASCADE_LIMIT chained scene
  // transitions; if one remains queued past the cap, `host.warn` fires once and processing stops
  // (the playhead keeps whatever the last successful seek left it at).
  function withProcessing(fn: () => void, reentrantTime?: number): void {
    if (processing) {
      if (reentrantTime !== undefined) pendingTime = reentrantTime;
      return;
    }
    processing = true;
    changed = false;
    try {
      fn();
      let hops = 0;
      while (pendingTime !== null && hops < CASCADE_LIMIT) {
        const t = pendingTime;
        pendingTime = null;
        hops++;
        emitSceneChange(t);
      }
      if (pendingTime !== null) {
        host.warn(`interaction: cascade limit (${CASCADE_LIMIT}) exceeded; stopping`);
        pendingTime = null;
      }
    } finally {
      processing = false;
    }
    if (changed) notify();
  }

  // --- Public API -----------------------------------------------------------------------------
  function firePointer(kind: PointerEventKind, chain: string[]): void {
    withProcessing(() => {
      eventSerial++;
      if (kind === 'pointerdown') pressed = new Set(chain.filter((id) => buttonIds.has(id)));
      else if (kind === 'pointerup') pressed = new Set();
      updateButtons();
      for (const id of chain) fireForOwner(id, kind);
      // A release ends a drag that an EARLIER event started (a drag started by this release, or
      // by the click that follows it, runs until the next release).
      if (kind === 'pointerup' && drag && drag.serial !== eventSerial) endDrag();
    });
  }

  function pointerMove(x: number, y: number): void {
    if (!Number.isFinite(x) || !Number.isFinite(y)) return;
    mouse = { x, y };
    if (!drag) return;
    const d = drag;
    withProcessing(() => setOverride(d.id, { dx: d.dx + (x - d.px), dy: d.dy + (y - d.py) }));
  }

  function fireKey(kind: 'keydown' | 'keyup', key: string): void {
    withProcessing(() => {
      for (const b of globalHandlers) {
        if (b.event === kind && b.key === key) runActions(b, null);
      }
    });
  }

  function pointerAt(chain: string[] | null): void {
    withProcessing(() => {
      diffHover(chain);
      updateButtons();
    });
  }

  function tickTo(masterTime: number, playing: boolean): void {
    withProcessing(() => {
      emitSceneChange(masterTime);
      if (playing) fireGlobal('tick');
      pollTimers();
    }, masterTime);
  }

  function reset(): void {
    vars.clear();
    for (const [k, v] of declaredInitials) vars.set(k, v);
    overrides.clear();
    hoverChain = []; // cleared WITHOUT emitting synthetic hoverLeave events
    pressed = new Set();
    buttonStateMap = new Map();
    clips.clear();
    drag = null;
    timers.clear();
    lastSceneId = null; // the next scene-identity emit is treated as a fresh session start
    notify(); // vars/overrides were just cleared — always a change
    withProcessing(() => emitSceneChange(host.now()));
  }

  // Initial sceneStart for whichever scene contains the current playhead (createSession time).
  withProcessing(() => emitSceneChange(host.now()));

  return {
    firePointer,
    fireKey,
    pointerAt,
    pointerMove,
    dragging: () => drag?.id ?? null,
    tickTo,
    overrides: () => overrides,
    vars: () => vars,
    setVar: (name: string, value: Value) => {
      if (vars.get(name) === value) return;
      vars.set(name, value);
      notify();
    },
    buttonStates: () => buttonStateMap,
    clipTimes: () => {
      const out = new Map<string, number>();
      if (clips.size === 0) return out;
      const now = wallNow();
      for (const [id, state] of clips) {
        const info = infoOf(id);
        if (info) out.set(id, clipTimeAt(state, info, now));
      }
      return out;
    },
    animating: () => {
      if (timers.size > 0) return true;
      if (clips.size === 0) return false;
      const now = wallNow();
      for (const [id, state] of clips) {
        const info = infoOf(id);
        if (info && !clipFinished(state, info, now)) return true;
      }
      return false;
    },
    onChange: (cb: () => void) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    reset,
  };
}
