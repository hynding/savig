// Framework-neutral playback controller (slice 5, group D). Extracted from
// `playback/usePlayback.ts`. The store is INJECTED (W2). The rAF loop is self-driven (not React-
// render-driven), so — unlike the drag controllers — it can't "return a descriptor to apply
// later"; the 60fps paint must happen inside the tick. It does so through an INJECTED `applyFrame`
// paint port operating on injected `getNodes`, so the controller stays free of DOM/runtime
// imports and the loop is identical under any framework. The scheduler (raf/caf) and audio
// transport are injected too (deterministic tests). The clock advance itself is pure
// (`@savig/engine`). The React `useEffect` lifecycle (start on play / stop on pause) stays in the
// adapter, which passes the current ports into `play()`/`stopAndReanchor()` each run.
import { advance, createClock, pause } from '@savig/engine';
import type { ClockState, Project } from '@savig/engine';
import { selectEditDuration, selectMasterDuration, selectMasterTime } from '@savig/editor-state';
import type { EditorState } from '@savig/editor-state';

/** Master-preview playback (M5 deferral): while the transient `masterPreview` flag is on and
 *  the project is multi-scene, the CLOCK runs on master time — duration spans the whole movie,
 *  the audio transport starts at master time (master-timeline clips line up beyond scene 1),
 *  and each tick maps master→(scene, local) through `seekMaster`, auto-advancing the active
 *  scene across boundaries. Flag off ⇒ byte-identical legacy per-scene playback. */
const isMasterRun = (s: EditorState): boolean => s.masterPreview && Boolean(s.history.present.scenes);

/** The loop playback range (roadmap 19) in seconds, [start, end), clamped to the timeline; null
 *  when off, empty, or while master preview runs the whole movie. */
export function playRangeSeconds(s: EditorState): { start: number; end: number } | null {
  if (!s.playRange || isMasterRun(s)) return null;
  const fps = s.history.present.meta.fps;
  const duration = selectEditDuration(s);
  const start = Math.max(0, (s.playRange.first - 1) / fps);
  const end = Math.min(duration, s.playRange.last / fps);
  return end - start > 1e-9 ? { start, end } : null;
}

/** Wrap a time that ran past the range's end back into [start, end). */
export function wrapIntoRange(time: number, range: { start: number; end: number }): number {
  if (time < range.end) return time;
  return range.start + ((time - range.start) % (range.end - range.start));
}

export interface PlaybackTransport {
  start: (project: Project, binaries: Record<string, Uint8Array>, time: number) => void | Promise<void>;
  stop: () => void;
  position: () => number | null;
}

export interface PlaybackStore {
  getState: () => EditorState;
  setState: (partial: Partial<EditorState>) => void;
}

export interface PlaybackDeps {
  getNodes: () => Map<string, SVGGraphicsElement>;
  applyFrame: (nodes: Map<string, SVGGraphicsElement>, project: Project, time: number) => void;
  transport: PlaybackTransport;
  raf: (cb: (t: number) => void) => number;
  caf: (handle: number) => void;
}

export function makePlaybackController(store: PlaybackStore) {
  let clock: ClockState = createClock();
  let handle: number | null = null;
  let d: PlaybackDeps | null = null; // the ports from the latest play/stopAndReanchor call

  const tick = (tMs: number): void => {
    if (!d) return;
    const s = store.getState();
    const project = s.history.present;
    const master = isMasterRun(s);
    const duration = master ? selectMasterDuration(s) : selectEditDuration(s);
    const loop = project.meta.loop;
    const range = playRangeSeconds(s);
    const audioPos = d.transport.position();

    let next: ClockState;
    if (range) {
      // Loop playback range: always loops between its ends, whatever the project's loop flag.
      let time: number;
      if (audioPos !== null) {
        time = audioPos;
        if (time >= range.end) {
          time = wrapIntoRange(time, range);
          d.transport.stop();
          void d.transport.start(project, s.binaries, time);
        }
        next = { time, playing: true, lastTimestamp: null };
      } else {
        const raw = advance(clock, tMs / 1000, Number.MAX_VALUE, false);
        time = wrapIntoRange(raw.time, range);
        next = { ...raw, time };
      }
    } else if (audioPos !== null) {
      // Audio is master: derive the visual time from the audio clock.
      let time = audioPos;
      let stillPlaying = true;
      if (duration > 0 && time >= duration) {
        if (loop) {
          time %= duration;
          // Restart audio at the wrapped position to stay in sync.
          d.transport.stop();
          void d.transport.start(project, s.binaries, time);
        } else {
          time = duration;
          stillPlaying = false;
        }
      }
      next = { time, playing: stillPlaying, lastTimestamp: null };
    } else {
      next = advance(clock, tMs / 1000, duration, loop);
    }

    clock = next;
    d.applyFrame(d.getNodes(), project, next.time);
    if (master) s.seekMaster(next.time); // maps master→(scene, local), advancing scenes
    else store.setState({ time: next.time });

    if (next.playing) {
      handle = d.raf(tick);
    } else {
      d.transport.stop();
      clock = pause(clock);
      store.getState().setPlaying(false);
    }
  };

  return {
    /** Start playing from the current playhead with the given ports. Pressing play with the
     *  playhead at (or past) the end restarts from the beginning — otherwise the first tick
     *  immediately clamps to the duration and stops, a dead play button (the common state right
     *  after a finished non-loop run, or after creating a keyframe at the playhead, which makes
     *  the playhead the new end). */
    play(deps: PlaybackDeps): void {
      d = deps;
      const start = store.getState();
      const master = isMasterRun(start);
      const duration = master ? selectMasterDuration(start) : selectEditDuration(start);
      const current = master ? selectMasterTime(start) : start.time;
      const range = playRangeSeconds(start);
      const time = range
        ? current < range.start - 1e-9 || current >= range.end - 1e-9 ? range.start : current
        : duration > 0 && current >= duration - 1e-9 ? 0 : current;
      if (time !== current) {
        if (master) start.seekMaster(time);
        else store.setState({ time });
      }
      clock = { time, playing: true, lastTimestamp: null };
      void deps.transport.start(start.history.present, start.binaries, time);
      handle = deps.raf(tick);
    },

    /** Effect cleanup: cancel the loop + stop audio (keeps the clock for a potential resume). */
    stop(): void {
      if (handle !== null && d) d.caf(handle);
      handle = null;
      d?.transport.stop();
    },

    /** Not-playing branch: cancel + stop, then re-anchor the clock from the store playhead so the
     *  next play starts there. */
    stopAndReanchor(deps: PlaybackDeps): void {
      d = deps;
      if (handle !== null) deps.caf(handle);
      handle = null;
      deps.transport.stop();
      const s = store.getState();
      clock = { ...createClock(), time: isMasterRun(s) ? selectMasterTime(s) : s.time };
    },
  };
}

export type PlaybackController = ReturnType<typeof makePlaybackController>;
