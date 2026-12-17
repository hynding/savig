import {
  advance,
  buttonInstanceIds,
  computeProjectDuration,
  createClock,
  createSession,
  expandAudioClips,
  expandOverrides,
  fadeEnvelopePoints,
  pause,
  play,
  projectScenes,
  resolveActiveClips,
  resolveAuthoredChain,
  resolveTrackState,
  seek,
  setTextRunMeasurer,
  textFieldObjects,
} from '@savig/engine';
import type {
  AudioClip,
  AudioTrack,
  InteractiveSession,
  ObjectOverride,
  PointerEventKind,
  Project,
  SessionHost,
} from '@savig/engine';
import { applyFillOverride, applyProjectFrame, applyTextFields, overrideTransformPrefix } from './frame';
import { objectStageBounds, stagePoint } from './pointer';
import { applyAccessibility, prefersReducedMotion } from './a11y';
import { createCaptionView } from './captions';

/** Real glyph widths for text fields that re-wrap in the player (canvas measureText). */
function installCanvasTextMeasurer(doc: Document): void {
  const ctx = doc.createElement('canvas').getContext?.('2d');
  if (!ctx) return;
  setTextRunMeasurer((text, st) => {
    ctx.font = `${st.italic ? 'italic ' : ''}${st.bold ? 'bold ' : ''}${st.fontSize}px ${st.fontFamily ?? 'sans-serif'}`;
    const w = ctx.measureText(text).width;
    return Number.isFinite(w) ? w : null;
  });
}

interface CreateOptions {
  svg: SVGSVGElement;
  project: Project;
  audio: Record<string, string>; // assetId -> base64
  /** HTML publish settings (roadmap 17): false = start paused on `startTime`; the first click or
   *  tap on the page starts playback (and audio). Absent = autoplay (parity). */
  autoplay?: boolean;
  /** Overrides `project.meta.loop`. */
  loop?: boolean;
  /** Seconds: with autoplay off, the frame shown until the first click (playback then starts
   *  from the beginning, in step with the audio). */
  posterTime?: number;
  /** Roadmap 19: 'pause' = when the visitor asks for reduced motion, start paused like
   *  `autoplay: false`. Absent = play as usual (parity). */
  reducedMotion?: 'pause';
  /** Roadmap 19: the published page's title and description, read by screen readers for the
   *  whole picture. */
  label?: string;
  description?: string;
}

const POINTER_KINDS: readonly PointerEventKind[] = ['click', 'pointerdown', 'pointerup'];

// M9 interactivity/scripting: true when the project has ANY armed interactivity — a project-level
// `interactions` model (even an empty one, matching the editor's gate) or at least one object
// carrying `behaviors`. Gates whether `create()` builds a session/host and wires ANY DOM listeners
// at all — a non-interactive project (the overwhelming majority, pre-M9) pays zero extra cost.
function hasInteractivity(project: Project): boolean {
  if (project.interactions) return true;
  if (buttonInstanceIds(project).size > 0) return true; // button symbols switch states on hover/press
  if (textFieldObjects(project).size > 0) return true; // dynamic / input text fields (roadmap 17)
  for (const scene of projectScenes(project)) {
    for (const o of scene.objects) {
      if (o.behaviors && o.behaviors.length > 0) return true;
    }
  }
  return false;
}

/** Drag and drop (roadmap 20): does any behavior start a drag? */
function usesDrag(project: Project): boolean {
  const hasDrag = (bs: { actions: { kind: string }[] }[] | undefined) => !!bs?.some((b) => b.actions.some((a) => a.kind === 'startDrag'));
  if (hasDrag(project.interactions?.handlers)) return true;
  return projectScenes(project).some((s) => s.objects.some((o) => hasDrag(o.behaviors)));
}

// M9 interactivity/scripting: the runtime's own copy of the editor's DOM override post-pass
// (apps/react/src/ui/preview/applyOverridesPass.ts) — the bundle cannot import from apps/, so it
// is duplicated here verbatim (parity locked by the shared `ObjectOverride` shape + Task 8's
// bundle e2e). Runs immediately after a frame paint so every mapped renderId is written from
// scratch each time — a flipped override can never leave a stale attribute behind, and a fresh
// frame paint always rewrites `transform` before this runs again (no double-prepend).
function applyOverridesPassRuntime(nodes: Map<string, Element>, expanded: Map<string, ObjectOverride>): void {
  for (const [renderId, o] of expanded) {
    const node = nodes.get(renderId);
    if (!node) continue;
    if (o.hidden !== undefined) node.setAttribute('display', o.hidden ? 'none' : '');
    if (o.opacity !== undefined) node.setAttribute('opacity', String(o.opacity));
    // Move, then rotation / scale about the pivot (roadmap 20).
    const prefix = overrideTransformPrefix(o);
    if (prefix) node.setAttribute('transform', `${prefix} ${node.getAttribute('transform') ?? ''}`);
    if (o.fill !== undefined) applyFillOverride(node, o.fill);
    if (o.text !== undefined) {
      // Text leaves are <g data-savig-object> WRAPPERS around the actual <text> element (never
      // the <text> itself) — a bare `node.tagName === 'text'` check would be a permanent no-op in
      // practice. A <text> with a bound textPath (spec §7) carries its rendered glyphs in the
      // <textPath> CHILD, whose binding must be preserved — replace only its textContent, never
      // <text>'s own children.
      const textEl = node.tagName.toLowerCase() === 'text' ? node : node.querySelector('text');
      if (textEl) {
        const container = textEl.querySelector('textPath') ?? textEl;
        container.textContent = o.text;
      }
    }
  }
}

// Self-contained player bundled into savig-runtime.js. Drives the SVG
// imperatively from the shared engine core and schedules audio via Web Audio.
function create(options: CreateOptions): void {
  const { svg, project, audio } = options;
  const duration = computeProjectDuration(project);
  const loops = options.loop ?? project.meta.loop;
  const nodes = new Map<string, Element>();
  svg.querySelectorAll('[data-savig-object]').forEach((node) => {
    const id = node.getAttribute('data-savig-object');
    if (id) nodes.set(id, node);
  });

  // Screen-reader names, keyboard focus and descriptions (roadmap 19).
  const accessible = applyAccessibility(svg, nodes, project, { label: options.label, description: options.description });

  let clock = createClock();
  let interactiveSession: InteractiveSession | null = null;

  // Captions (roadmap 19): a caption line and a CC toggle when the project has a track.
  const captions = createCaptionView(svg, project);
  const apply = (time: number): void => {
    // Button symbols: hovered/pressed instances paint their Over/Down state.
    // Movie clips a script controls run their own clocks (roadmap 20).
    applyProjectFrame(svg, nodes, project, time, interactiveSession ? { buttonStates: interactiveSession.buttonStates(), clipTimes: interactiveSession.clipTimes() } : undefined);
    captions?.update(time);
  };
  // Autoplay intent (review fix — Important): `createSession` fires the initial `sceneStart`
  // event SYNCHRONOUSLY during construction, before the runtime has decided whether to autoplay.
  // A "click-to-start"/"wait-for-input" bundle can arm a `sceneStart -> pause` (or `stop`)
  // handler that must win over the runtime's own default autoplay — without this flag, the
  // unconditional `play()`/`startAudio()` below would silently override it every time. Defaults
  // to true (existing, pre-M9 behavior: every export autoplays); `host.pause()` clears it,
  // `host.play()` sets it back (so an explicit `play` in the SAME initial handler, or later,
  // still autoplays/resumes normally).
  const clickToPlay = options.autoplay === false || (options.reducedMotion === 'pause' && prefersReducedMotion(typeof window === 'undefined' ? null : window));
  let autoplayIntent = !clickToPlay;
  const poster = clickToPlay && options.posterTime !== undefined && Number.isFinite(options.posterTime) && options.posterTime > 0
    ? Math.min(options.posterTime, duration > 0 ? duration : options.posterTime)
    : 0;
  if (poster > 0) clock = seek(clock, poster);

  // Repaints the CURRENT overrides on top of whatever frame is already painted — never calls
  // `tickTo`/`fire*` (binding contract: the paused-repaint path must repaint ONLY, or a `tick`/
  // behavior handler that mutates state every notify would recurse forever).
  const fields = textFieldObjects(project);
  if (fields.size > 0) installCanvasTextMeasurer(svg.ownerDocument);
  const repaintOverridesOnly = (): void => {
    if (!interactiveSession) return;
    const s = interactiveSession;
    applyOverridesPassRuntime(nodes, expandOverrides(project, s.overrides(), nodes.keys()));
    applyTextFields(nodes, fields, s.vars(), (name, value) => s.setVar(name, value));
  };

  // Guards against scheduling more than one pending RAF for `loop` at a time — `host.play()` can
  // resume a loop that stopped (paused, or ran off the end of a non-looping project) from a
  // behavior handler, independent of the loop's own tail-call scheduling.
  let loopPending = false;
  const scheduleLoop = (): void => {
    if (loopPending) return;
    loopPending = true;
    requestAnimationFrame(loop);
  };
  function loop(timestamp: number): void {
    loopPending = false;
    clock = advance(clock, timestamp / 1000, duration, loops);
    apply(clock.time);
    if (interactiveSession) {
      // tickTo runs exactly once per frame, BEFORE the overrides pass (binding contract).
      interactiveSession.tickTo(clock.time, clock.playing);
      repaintOverridesOnly();
    }
    // A movie clip a script set playing keeps the frames coming while the main timeline is
    // stopped (roadmap 20).
    if (clock.playing || interactiveSession?.animating()) scheduleLoop();
  }

  if (hasInteractivity(project)) {
    const host: SessionHost = {
      play: () => {
        clock = play(clock, performance.now() / 1000);
        autoplayIntent = true;
        scheduleLoop();
      },
      pause: () => {
        clock = pause(clock);
        autoplayIntent = false;
      },
      seek: (t: number) => {
        // seek preserves the current playing state (`pause`/`seek` never touch `.playing`); it
        // also re-applies the frame + overrides immediately, not just on the next RAF tick.
        // Clamp the upper bound to project duration, mirroring the editor's own seek (spec §5) —
        // the engine session only floors a `seek` action's time at 0 (script/session.ts), so
        // without this the host would happily walk the clock past the end of the timeline.
        const clamped = Math.min(Math.max(0, t), duration > 0 ? duration : Number.MAX_VALUE);
        clock = seek(clock, clamped);
        apply(clock.time);
        repaintOverridesOnly();
      },
      now: () => clock.time,
      wallNow: () => performance.now() / 1000,
      // Drag and drop (roadmap 20): drawn bounds in stage space, for hitTest and lockCenter.
      bounds: (id: string) => objectStageBounds(project, nodes, id),
      // Links (roadmap 20): the session only passes http(s) and mailto links.
      openUrl: (url: string, newWindow: boolean) => {
        if (newWindow) window.open(url, '_blank', 'noopener');
        else window.location.assign(url);
      },
      random: Math.random,
      warn: (m: string) => console.warn('[savig]', m),
      // Sounds from scripts and buttons (roadmap 19).
      playSound: (assetId: string, volume: number) => sounds.play(assetId, volume),
      stopSound: (assetId?: string) => sounds.stop(assetId),
    };
    const sounds = createSoundPlayer(audio);
    const session = createSession(project, host);
    interactiveSession = session;

    // Paused repaint (binding contract): fires after any handled event/tick that changed vars or
    // overrides. Repaints ONLY (frame + overrides pass) — never tickTo/fire* — since the RAF loop
    // already owns tickTo while playing.
    session.onChange(() => {
      if (!clock.playing) {
        apply(clock.time);
        repaintOverridesOnly();
        // A clip that just started playing needs frames while the main timeline is stopped.
        if (session.animating()) scheduleLoop();
      }
    });

    const chainFromTarget = (target: EventTarget | null): string[] => {
      const el = target instanceof Element ? target.closest('[data-savig-object]') : null;
      const renderId = el?.getAttribute('data-savig-object');
      return renderId ? resolveAuthoredChain(project, renderId) : [];
    };

    for (const kind of POINTER_KINDS) {
      svg.addEventListener(kind, (e: Event) => {
        // The press point feeds mouseX / mouseY and a drag's start (roadmap 20).
        if (e instanceof MouseEvent) {
          const p = stagePoint(nodes, e.clientX, e.clientY);
          if (p) session.pointerMove(p.x, p.y);
        }
        const chain = chainFromTarget(e.target);
        // A release over empty stage still ends a drag and every button's Down state.
        if (chain.length > 0 || kind === 'pointerup') session.firePointer(kind, chain);
      });
    }
    // A press released anywhere (even off the stage) ends every button's Down state.
    svg.ownerDocument.addEventListener('pointerup', (e: Event) => {
      if (e.target instanceof Node && svg.contains(e.target)) return; // the svg listener handled it
      session.firePointer('pointerup', []);
    });
    // Button symbols get the pointer cursor, like links.
    const buttons = buttonInstanceIds(project);
    if (buttons.size > 0) {
      for (const [renderId, node] of nodes) {
        const owner = resolveAuthoredChain(project, renderId)[0];
        if (owner && buttons.has(owner) && node instanceof SVGElement) node.style.cursor = 'pointer';
      }
    }
    // Keyboard: Enter or Space on a focused button presses it like a click (roadmap 19).
    for (const [objectId, { el, role }] of accessible) {
      if (role !== 'button') continue;
      el.addEventListener('keydown', (e: Event) => {
        const k = (e as KeyboardEvent).key;
        if (k !== 'Enter' && k !== ' ') return;
        e.preventDefault();
        for (const kind of ['pointerdown', 'pointerup', 'click'] as const) session.firePointer(kind, [objectId]);
      });
    }
    // Drag and drop (roadmap 20): the pointer in stage space feeds mouseX / mouseY and moves a
    // dragged object. Touch drags must not scroll the page.
    svg.ownerDocument.addEventListener('pointermove', (e: PointerEvent) => {
      const p = stagePoint(nodes, e.clientX, e.clientY);
      if (p) session.pointerMove(p.x, p.y);
    });
    if (usesDrag(project) && svg instanceof SVGElement) svg.style.touchAction = 'none';
    svg.addEventListener('pointerover', (e: Event) => {
      const chain = chainFromTarget(e.target);
      session.pointerAt(chain.length > 0 ? chain : null);
    });
    // pointerout only matters for "left the stage entirely" — a transition to another element
    // still inside the root is covered by that element's own pointerover.
    svg.addEventListener('pointerout', (e: PointerEvent) => {
      const related = e.relatedTarget;
      if (related instanceof Node && svg.contains(related)) return;
      session.pointerAt(null);
    });

    const doc = svg.ownerDocument;
    const typing = (t: EventTarget | null) => t instanceof Element && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'input' || t.tagName === 'textarea');
    doc.addEventListener('keydown', (e: KeyboardEvent) => {
      if (e.repeat || typing(e.target)) return;
      session.fireKey('keydown', e.key);
    });
    doc.addEventListener('keyup', (e: KeyboardEvent) => {
      if (e.repeat || typing(e.target)) return;
      session.fireKey('keyup', e.key);
    });
  }

  // `clock.time` is still 0 here UNLESS an initial sceneStart handler (fired synchronously
  // inside `createSession` above, before `interactiveSession` was assigned) already called
  // `host.seek` — painting the literal current time (not a hardcoded 0) keeps that seek's
  // effect visible in the very first frame instead of briefly flashing frame 0.
  apply(clock.time);
  if (autoplayIntent) {
    clock = play(clock, performance.now() / 1000);
    createAudioStarter(expandAudioClips(project), project.audioTracks, audio)();
  } else if (clickToPlay) {
    // Click to play (publish setting): the first click or tap starts playback and audio.
    const doc = svg.ownerDocument;
    const start = (): void => {
      doc.removeEventListener('pointerdown', start);
      if (clock.playing) return;
      if (poster > 0) clock = seek(clock, 0);
      clock = play(clock, performance.now() / 1000);
      createAudioStarter(expandAudioClips(project), project.audioTracks, audio)();
      scheduleLoop();
    };
    doc.addEventListener('pointerdown', start);
  }
  // else: an initial sceneStart handler called `host.pause()`/the `stop` action (a "click-to-
  // start" bundle) — `clock.playing` is already false from that call, so leave it there and skip
  // starting audio entirely (it starts, if at all, from whatever later `play` behavior resumes
  // the session). Listeners are armed unconditionally above, so a click/key can still fire that
  // `play` action. `scheduleLoop()` below still runs the loop ONCE either way (`loop`'s own tail
  // only reschedules `if (clock.playing)`), which paints this first frame's tickTo + overrides
  // pass — the paused start is still visibly correct, just not advancing.
  scheduleLoop();

  // Expose a seek hook so tests can apply a deterministic frame without timing dependence.
  // Calling savigSeek(t) applies the frame at master time `t` synchronously; a subsequent
  // RAF tick will resume normal playback. Tests that need a stable snapshot should call
  // savigSeek AND read the DOM in the same page.evaluate() call (single JS task = no RAF
  // can interject between the two).
  // NOTE: this bypasses `session.tickTo` entirely (no scene-identity events fire from a
  // savigSeek call, unlike `host.seek`/the RAF loop) — a scrub across a scene boundary via this
  // hook will NOT fire sceneStart/sceneEnd. A test asserting scene-event side effects (not just
  // the painted frame) must drive real playback/host.seek, not this hook.
  (globalThis as unknown as { savigSeek: (t: number) => void }).savigSeek = (t: number) => {
    apply(t);
    repaintOverridesOnly();
  };
}

/** One-shot sounds for scripts and buttons (roadmap 19): a lazily created AudioContext (the
 *  first press is the user gesture browsers want), buffers decoded once per asset. */
function createSoundPlayer(audio: Record<string, string>): { play(id: string, volume: number): void; stop(id?: string): void } {
  let ctx: AudioContext | null = null;
  const buffers = new Map<string, Promise<AudioBuffer | null>>();
  const playing = new Map<string, Set<AudioBufferSourceNode>>();
  let generation = 0;
  return {
    play(id, volume) {
      if (!audio[id]) return;
      const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!Ctx) return;
      const c = (ctx ??= new Ctx());
      void c.resume();
      let p = buffers.get(id);
      if (!p) {
        const bytes = Uint8Array.from(atob(audio[id]), (ch) => ch.charCodeAt(0));
        p = c.decodeAudioData(bytes.buffer).catch(() => null);
        buffers.set(id, p);
      }
      const gen = generation;
      void p.then((buffer) => {
        if (!buffer || gen !== generation) return;
        const gain = c.createGain();
        gain.gain.value = volume;
        gain.connect(c.destination);
        const src = c.createBufferSource();
        src.buffer = buffer;
        src.connect(gain);
        src.start();
        let set = playing.get(id);
        if (!set) playing.set(id, (set = new Set()));
        set.add(src);
        src.onended = () => set!.delete(src);
      });
    },
    stop(id) {
      if (id === undefined) generation++;
      for (const [key, set] of playing) {
        if (id !== undefined && key !== id) continue;
        for (const s of set) s.stop();
        set.clear();
      }
    },
  };
}

function createAudioStarter(
  clips: AudioClip[],
  tracks: AudioTrack[] | undefined,
  audio: Record<string, string>,
): () => void {
  return () => {
    if (clips.length === 0) return;
    const Ctx = (window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext)!;
    const ctx = new Ctx();
    const decoded = new Map<string, AudioBuffer>();
    const decodeAll = clips.map(async (clip) => {
      if (decoded.has(clip.assetId) || !audio[clip.assetId]) return;
      const bytes = Uint8Array.from(atob(audio[clip.assetId]), (c) => c.charCodeAt(0));
      decoded.set(clip.assetId, await ctx.decodeAudioData(bytes.buffer));
    });
    void Promise.all(decodeAll).then(() => {
      const chains = new Map<string, GainNode>(); // trackId|'' -> chain INPUT node
      for (const { clip } of resolveActiveClips(clips, 0)) {
        schedule(ctx, decoded, clip, chainInput(ctx, chains, tracks, clip.trackId));
      }
      for (const clip of clips) {
        if (clip.startTime > 0) schedule(ctx, decoded, clip, chainInput(ctx, chains, tracks, clip.trackId));
      }
    });
  };
}

// Builds (and memoizes, per playback session) the mixer chain for one track: gain -> pan ->
// filter -> destination, mirroring the services audioEngine so exported playback matches the
// editor. Clips with no (or a dangling) trackId share the '' key = the implicit default track.
function chainInput(
  ctx: AudioContext,
  chains: Map<string, GainNode>,
  tracks: AudioTrack[] | undefined,
  trackId: string | undefined,
): GainNode {
  const key = trackId && tracks?.some((t) => t.id === trackId) ? trackId : '';
  const hit = chains.get(key);
  if (hit) return hit;
  const state = resolveTrackState(tracks, key || undefined);
  const input = ctx.createGain();
  input.gain.value = state.audible ? state.gain : 0;
  let tail: AudioNode = input;
  if (ctx.createStereoPanner) {
    const p = ctx.createStereoPanner();
    p.pan.value = state.pan;
    tail.connect(p);
    tail = p;
  }
  if (state.filter) {
    const f = ctx.createBiquadFilter();
    f.type = state.filter.kind;
    f.frequency.value = state.filter.frequency;
    tail.connect(f);
    tail = f;
  }
  tail.connect(ctx.destination);
  chains.set(key, input);
  return input;
}

// The runtime always starts playback at time 0, so envelope timeline-times map directly onto
// ctx offsets from `base = ctx.currentTime` (unlike the editor engine's fromTime remap).
function schedule(ctx: AudioContext, decoded: Map<string, AudioBuffer>, clip: AudioClip, into: AudioNode): void {
  const buffer = decoded.get(clip.assetId);
  if (!buffer) return;
  const gain = ctx.createGain();
  const envelope = fadeEnvelopePoints(clip, 0);
  if (((clip.fadeIn ?? 0) > 0 || (clip.fadeOut ?? 0) > 0) && envelope.length) {
    const base = ctx.currentTime;
    gain.gain.setValueAtTime(clip.volume * envelope[0].gain, base + envelope[0].t);
    for (const p of envelope.slice(1)) gain.gain.linearRampToValueAtTime(clip.volume * p.gain, base + p.t);
  } else {
    gain.gain.value = clip.volume;
  }
  gain.connect(into);
  const source = ctx.createBufferSource();
  source.buffer = buffer;
  source.connect(gain);
  source.start(ctx.currentTime + Math.max(0, clip.startTime), clip.inPoint, clip.outPoint - clip.inPoint);
}

(globalThis as unknown as { SavigRuntime: { create: typeof create } }).SavigRuntime = { create };
