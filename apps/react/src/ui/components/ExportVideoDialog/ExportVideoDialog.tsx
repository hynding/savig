// Options + progress + cancel for browser video export (spec §7). Overlay pattern mirrors
// TemplateGallery; the global keymap is already suppressed while any overlay is open (App.tsx
// passes overlay !== null to useKeyboard). Snapshot semantics (spec §8): project + binaries
// are captured ONCE at Export-click and handed to the orchestrator.
import { useEffect, useRef, useState } from 'react';
import { computeProjectDuration, type HtmlPublishSettings } from '@savig/engine';
import { exportProject as buildHtmlBundle, FRAME_SEQUENCE_MAX_FPS, FRAME_SEQUENCE_MAX_WIDTH, SPRITE_SHEET_MAX_FPS, WEBM_MAX_FRAMES, planFrameSequence, planSpriteSheet, platformHost, zipFrameSequence, type FrameSequenceFormat, type NativeVideoEncoder } from '@savig/services';
import { saveExport } from '../../fileOps';
import { useEditor } from '../../store/store';
import { exportVideo, type VideoPhase } from '../../export/videoExport';
import { GIF_MAX_FPS, GIF_MAX_WIDTH, exportGif, gifFps } from '../../export/gifExport';
import { exportSpriteSheet } from '../../export/spriteSheetExport';
import { exportFrameSequence } from '../../export/frameSequenceExport';
import { ANIMATED_IMAGE_MAX_FPS, ANIMATED_IMAGE_MAX_WIDTH, animatedImagePlan, exportAnimatedImage } from '../../export/animatedImageExport';
import styles from './ExportVideoDialog.module.css';

const PHASE_LABEL: Record<VideoPhase, string> = {
  frames: 'rendering frames…',
  audio: 'mixing audio…',
  encode: 'encoding…',
  finalize: 'finalizing…',
};

export type ExportFormat = 'mp4' | 'webm' | 'mov' | 'gif' | 'sprites' | 'apng' | 'webp' | 'frames' | 'html';

/** Default sprite cell width: the artboard, scaled down to at most 256px. */
const spriteDefaultWidth = (artboardWidth: number) => Math.min(artboardWidth, 256);

export function ExportVideoDialog({ onClose, initialFormat = 'mp4' }: { onClose: () => void; initialFormat?: ExportFormat }) {
  const meta = useEditor((s) => s.history.present.meta);
  // Reactive (M-5): the >60s / WebM-cap warnings and the duration+frame-count readout must
  // track the live project while the dialog is open, not a one-shot getState() read at render.
  const duration = useEditor((s) => computeProjectDuration(s.history.present));
  const [format, setFormat] = useState<ExportFormat>(initialFormat);
  // GIF only: loop forever (the GIF norm) or play once.
  const [loop, setLoop] = useState(true);
  // Captions (roadmap 19): burned into MP4 / WebM when the document has a track.
  const hasCaptions = useEditor((s) => (s.history.present.captions?.length ?? 0) > 0);
  const [burnCaptions, setBurnCaptions] = useState(true);
  const isGif = format === 'gif';
  // APNG / animated WebP (roadmap 17): lossless, transparent by default, loop or play once.
  const isAnimImage = format === 'apng' || format === 'webp';
  // Frame sequence (roadmap 17): one PNG / JPEG / SVG per frame, a zip or (desktop) a folder.
  const isFrames = format === 'frames';
  const [frameFormat, setFrameFormat] = useState<FrameSequenceFormat>('png');
  const [quality, setQuality] = useState(0.92);
  const [rangeFrom, setRangeFrom] = useState(1);
  const [rangeTo, setRangeTo] = useState(0); // 0 = to the last frame
  const canSaveFolder = !!platformHost().saveFolder;
  const [asFolder, setAsFolder] = useState(true);
  // HTML bundle (roadmap 17): publish settings, saved in the document on Export.
  const isHtml = format === 'html';
  const [pub, setPub] = useState<HtmlPublishSettings>(() => ({ ...useEditor.getState().history.present.publish?.html }));
  const setPubField = <K extends keyof HtmlPublishSettings>(k: K, v: HtmlPublishSettings[K] | undefined) =>
    setPub((p) => {
      const next = { ...p };
      if (v === undefined) delete next[k];
      else next[k] = v;
      return next;
    });
  // Sprite sheet only (roadmap 11): grid columns (0 = auto, near-square), cell gap, transparency.
  const isSprites = format === 'sprites';
  const [columns, setColumns] = useState(0);
  const [padding, setPadding] = useState(0);
  const [transparent, setTransparent] = useState(true);
  // Transparent video (roadmap 20): WebM VP9 / MOV ProRes 4444 keep alpha; off = opaque as before.
  const [videoAlpha, setVideoAlpha] = useState(false);
  const project = useEditor((s) => s.history.present);
  const [fps, setFps] = useState(meta.fps);
  // Sprite cells default small (game sprites); video/GIF default to the artboard width.
  const [width, setWidth] = useState(initialFormat === 'sprites' ? spriteDefaultWidth(meta.width) : meta.width);
  const [running, setRunning] = useState<{ phase: VideoPhase; fraction: number } | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const dialogRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    dialogRef.current?.focus();
  }, []);

  // Desktop: the native encoder (null on the web or without one) enables WebM, lifts the WebM
  // frame cap and is named in the dialog.
  const [nativeEncoder, setNativeEncoder] = useState<NativeVideoEncoder | null>(null);
  useEffect(() => {
    let live = true;
    void platformHost().nativeVideoEncoder?.().then((encoder) => {
      if (live) setNativeEncoder(encoder);
    });
    return () => {
      live = false;
    };
  }, []);

  // Display-only fallback (mirrors the start()-time NaN fallback below): an emptied fps field
  // is NaN while the user is mid-edit, but the duration+frame-count readout should keep
  // showing a real number rather than "NaN frames".
  const displayFps = Number.isFinite(fps) ? fps : meta.fps;
  // GIF clamps to whole fps ≤ GIF_MAX_FPS (gifFramePlan), so the readout matches what is encoded.
  let framesPlan: ReturnType<typeof planFrameSequence> | null = null;
  let framesError: string | null = null;
  if (isFrames) {
    try {
      framesPlan = planFrameSequence(project, { format: frameFormat, fps: displayFps, width: Number.isFinite(width) ? width : meta.width, from: rangeFrom, to: rangeTo > 0 ? rangeTo : undefined });
    } catch (err) {
      framesError = (err as Error).message;
    }
  }
  const frameCount = isFrames
    ? (framesPlan?.frames.length ?? 0)
    : isAnimImage
    ? animatedImagePlan(project, { fps: displayFps, width: Number.isFinite(width) ? width : meta.width }).frameCount
    : Math.max(1, Math.round(duration * (isGif ? gifFps(displayFps) : displayFps)));
  // The sheet plan drives the readout, and its error (too many frames / too big) blocks Export.
  let spritePlan: ReturnType<typeof planSpriteSheet> | null = null;
  let spriteError: string | null = null;
  if (isSprites) {
    try {
      spritePlan = planSpriteSheet(project, { fps: displayFps, frameWidth: Number.isFinite(width) ? width : meta.width, columns, padding });
    } catch (err) {
      spriteError = (err as Error).message;
    }
  }

  const start = async () => {
    if (isHtml) {
      try {
        useEditor.getState().setHtmlPublishSettings(Object.keys(pub).length ? pub : null);
        const s = useEditor.getState();
        await saveExport(buildHtmlBundle(s.history.present, s.binaries), `${s.history.present.meta.name}.zip`, 'application/zip');
        onClose();
      } catch (err) {
        useEditor.getState().pushToast('error', `Export failed: ${err instanceof Error ? err.message : String(err)}`);
      }
      return;
    }
    const s = useEditor.getState();
    const snapshot = s.history.present; // snapshot (spec §8)
    const binaries = s.binaries;
    // M-4: clearing a number input yields NaN, which survives Math.max/min clamping and would
    // otherwise reach the orchestrator as a broken option — fall back to the project defaults
    // before clamping.
    const rawFps = Number.isFinite(fps) ? fps : meta.fps;
    const rawWidth = Number.isFinite(width) ? width : meta.width;
    const abort = new AbortController();
    abortRef.current = abort;
    setRunning({ phase: 'frames', fraction: 0 });
    try {
      if (isFrames) {
        const seq = await exportFrameSequence(
          snapshot,
          { format: frameFormat, fps: rawFps, width: rawWidth, quality, transparent, from: rangeFrom, to: rangeTo > 0 ? rangeTo : undefined },
          (fraction) => setRunning({ phase: 'frames', fraction }),
          abort.signal,
        );
        if (!seq) {
          setRunning(null);
          return;
        }
        const host = platformHost();
        if (canSaveFolder && asFolder && host.saveFolder) {
          const saved = await host.saveFolder({ folderName: seq.plan.stem, files: seq.files });
          if (saved) useEditor.getState().pushToast('info', `Saved ${seq.files.length} frame${seq.files.length === 1 ? '' : 's'} to the folder ${saved.name}.`);
          if (!saved) {
            setRunning(null);
            return;
          }
        } else {
          await saveExport(zipFrameSequence(seq.plan.stem, seq.files, seq.plan.format), `${seq.plan.stem}-frames.zip`, 'application/zip');
        }
        onClose();
        return;
      }
      const result = isAnimImage
        ? await exportAnimatedImage(
            snapshot,
            { format: format as 'apng' | 'webp', fps: rawFps, width: rawWidth, loop, background: transparent ? null : 'white' },
            (fraction) => setRunning({ phase: 'frames', fraction }),
            abort.signal,
          )
        : isSprites
        ? await exportSpriteSheet(
            snapshot,
            { fps: rawFps, frameWidth: rawWidth, columns: Number.isFinite(columns) ? columns : 0, padding: Number.isFinite(padding) ? padding : 0, background: transparent ? null : 'white' },
            (fraction) => setRunning({ phase: 'frames', fraction }),
            abort.signal,
          )
        : isGif
        ? await exportGif(
            snapshot,
            { fps: Math.max(1, Math.min(GIF_MAX_FPS, rawFps)), width: Math.max(16, Math.min(GIF_MAX_WIDTH, rawWidth)), loop },
            (fraction) => setRunning({ phase: 'frames', fraction }),
            abort.signal,
          )
        : await exportVideo(
        snapshot, binaries,
        { format, fps: Math.max(1, Math.min(60, rawFps)), width: Math.max(16, Math.min(3840, rawWidth)), captions: hasCaptions && burnCaptions, ...(videoAlpha && format !== 'mp4' ? { transparent: true } : {}) },
        (phase, fraction) => setRunning({ phase, fraction }),
        abort.signal,
      );
      if (result) {
        await saveExport(result.bytes, result.filename, result.mime);
        onClose();
        return;
      }
      setRunning(null); // cancelled: stay open, form re-enabled
    } catch (err) {
      // ffmpeg.wasm's worker bridge rejects EXEC errors with a plain string (e.toString() in
      // @ffmpeg/ffmpeg's worker.js), not an Error instance — fall back to String(err) so the
      // toast never reads "...failed: undefined".
      const message = err instanceof Error ? err.message : String(err);
      useEditor.getState().pushToast('error', `${isFrames ? 'Frame sequence' : isAnimImage ? (format === 'apng' ? 'APNG' : 'WebP') : isSprites ? 'Sprite sheet' : isGif ? 'GIF' : 'Video'} export failed: ${message}`);
      setRunning(null);
    }
  };

  return (
    <div
      className={styles.backdrop}
      role="dialog"
      aria-label="Export video"
      tabIndex={-1}
      ref={dialogRef}
      onKeyDown={(e) => {
        // Escape closes when idle; while an export is running it does NOTHING (no accidental
        // abort — Cancel is the explicit, visible control for that).
        if (e.key === 'Escape' && !running) onClose();
      }}
    >
      <div className={styles.panel}>
        <h2>{isHtml ? 'Export HTML' : isFrames ? 'Export Frame Sequence' : format === 'apng' ? 'Export APNG' : format === 'webp' ? 'Export Animated WebP' : isSprites ? 'Export Sprite Sheet' : isGif ? 'Export GIF' : 'Export Video'}</h2>
        <label>
          Format
          <select aria-label="Format" value={format} disabled={!!running} onChange={(e) => {
            const next = e.target.value as ExportFormat;
            // Untouched width follows the format's default (artboard width vs a small sprite cell).
            if (next === 'sprites' && width === meta.width) setWidth(spriteDefaultWidth(meta.width));
            if (format === 'sprites' && next !== 'sprites' && width === spriteDefaultWidth(meta.width)) setWidth(meta.width);
            setFormat(next);
          }}>
            <option value="mp4">MP4 (H.264)</option>
            <option value="webm" disabled={!nativeEncoder?.webm}>WebM (VP9)</option>
            <option value="mov" disabled={!nativeEncoder?.mov}>QuickTime (ProRes)</option>
            <option value="gif">Animated GIF</option>
            <option value="apng">Animated PNG (APNG, lossless)</option>
            <option value="webp">Animated WebP (lossless)</option>
            <option value="frames">Frame sequence (PNG / JPEG / SVG)</option>
            <option value="html">HTML page (zip)</option>
            <option value="sprites">Sprite sheet (PNG + JSON)</option>
          </select>
        </label>
        {isFrames && (
          <label>
            Image format
            <select aria-label="Image format" value={frameFormat} disabled={!!running} onChange={(e) => setFrameFormat(e.target.value as FrameSequenceFormat)}>
              <option value="png">PNG</option>
              <option value="jpeg">JPEG</option>
              <option value="svg">SVG</option>
            </select>
          </label>
        )}
        {isHtml && (
          <div data-testid="publish-settings">
            <label>
              Scale
              <select aria-label="Scale" value={pub.scale ?? 'fit'} onChange={(e) => setPubField('scale', e.target.value === 'fit' ? undefined : (e.target.value as HtmlPublishSettings['scale']))}>
                <option value="fit">Fit the window (letterbox)</option>
                <option value="fill">Fill the window (crop)</option>
                <option value="stretch">Stretch to the window</option>
                <option value="none">Artboard size</option>
              </select>
            </label>
            {pub.scale === 'none' && (
              <label>
                <input aria-label="Center in the window" type="checkbox" checked={pub.align !== 'top-left'} onChange={(e) => setPubField('align', e.target.checked ? undefined : 'top-left')} />
                Center in the window
              </label>
            )}
            <label>
              Background
              <input aria-label="Page background" type="color" value={/^#[0-9a-f]{6}$/i.test(pub.background ?? '') ? pub.background : '#111111'} onChange={(e) => setPubField('background', e.target.value)} />
            </label>
            <label>
              <input aria-label="Autoplay" type="checkbox" checked={pub.autoplay !== false} onChange={(e) => setPubField('autoplay', e.target.checked ? undefined : false)} />
              Autoplay (off: click to play)
            </label>
            {(pub.autoplay === false || pub.reducedMotion === 'pause') && (
              <label>
                Poster frame at (s)
                <input aria-label="Poster time" type="number" min={0} step={0.1} value={pub.posterTime ?? 0} onChange={(e) => setPubField('posterTime', Number(e.target.value) > 0 ? Number(e.target.value) : undefined)} />
              </label>
            )}
            <label>
              Loop
              <select aria-label="Loop" value={pub.loop === undefined ? 'doc' : pub.loop ? 'on' : 'off'} onChange={(e) => setPubField('loop', e.target.value === 'doc' ? undefined : e.target.value === 'on')}>
                <option value="doc">As the document ({meta.loop ? 'loops' : 'plays once'})</option>
                <option value="on">Loop</option>
                <option value="off">Play once</option>
              </select>
            </label>
            <label>
              <input aria-label="Preloader" type="checkbox" checked={pub.preloader === true} onChange={(e) => setPubField('preloader', e.target.checked ? true : undefined)} />
              Loading screen
            </label>
            <label>
              Page title
              <input aria-label="Page title" type="text" placeholder={meta.name} value={pub.title ?? ''} onChange={(e) => setPubField('title', e.target.value.trim() ? e.target.value : undefined)} />
            </label>
            <label>
              Description
              <textarea aria-label="Page description" rows={2} placeholder="What the animation shows, for screen readers" value={pub.description ?? ''} onChange={(e) => setPubField('description', e.target.value.trim() ? e.target.value : undefined)} />
            </label>
            <label>
              Reduced motion
              <select aria-label="Reduced motion" value={pub.reducedMotion ?? 'play'} onChange={(e) => setPubField('reducedMotion', e.target.value === 'pause' ? 'pause' : undefined)}>
                <option value="play">Play as usual</option>
                <option value="pause">Start paused (click to play)</option>
              </select>
            </label>
            <label>
              <input aria-label="Separate data files" type="checkbox" checked={pub.separateFiles === true} onChange={(e) => setPubField('separateFiles', e.target.checked ? true : undefined)} />
              Separate data files (needs a web server)
            </label>
          </div>
        )}
        {!isGif && !isSprites && !isAnimImage && !isFrames && !isHtml && !nativeEncoder?.webm && (
          <p className={styles.warning} data-testid="webm-disabled-note">
            WebM is temporarily unavailable: the bundled in-browser encoder (ffmpeg.wasm) crashes on real frame
            content. Export MP4 — WebM returns with the server-side encoder. Transparent video (WebM or ProRes
            MOV) needs the desktop app.
          </p>
        )}
        {!isHtml && <label>
          Frames per second
          <input aria-label="Frames per second" type="number" min={1} max={isGif ? GIF_MAX_FPS : isSprites ? SPRITE_SHEET_MAX_FPS : isAnimImage ? ANIMATED_IMAGE_MAX_FPS : isFrames ? FRAME_SEQUENCE_MAX_FPS : 60} value={fps} disabled={!!running}
            onChange={(e) => setFps(Number(e.target.value))} />
        </label>}
        {!(isFrames && frameFormat === 'svg') && !isHtml && (
          <label>
            {isSprites ? 'Frame width' : 'Width'}
            <input aria-label="Width" type="number" min={16} max={isGif ? GIF_MAX_WIDTH : isAnimImage ? ANIMATED_IMAGE_MAX_WIDTH : isFrames ? FRAME_SEQUENCE_MAX_WIDTH : 3840} step={2} value={width} disabled={!!running}
              onChange={(e) => setWidth(Number(e.target.value))} />
          </label>
        )}
        {isFrames && (
          <>
            {frameFormat === 'jpeg' ? (
              <label>
                Quality
                <input aria-label="JPEG quality" type="number" min={0.1} max={1} step={0.05} value={quality} disabled={!!running}
                  onChange={(e) => setQuality(Number(e.target.value))} />
              </label>
            ) : (
              <label>
                <input aria-label="Transparent background" type="checkbox" checked={transparent} disabled={!!running}
                  onChange={(e) => setTransparent(e.target.checked)} />
                Transparent background
              </label>
            )}
            <label>
              From frame
              <input aria-label="From frame" type="number" min={1} value={rangeFrom} disabled={!!running}
                onChange={(e) => setRangeFrom(Number(e.target.value))} />
            </label>
            <label>
              To frame (0 = last)
              <input aria-label="To frame" type="number" min={0} value={rangeTo} disabled={!!running}
                onChange={(e) => setRangeTo(Number(e.target.value))} />
            </label>
            {canSaveFolder && (
              <label>
                <input aria-label="Save as a folder" type="checkbox" checked={asFolder} disabled={!!running}
                  onChange={(e) => setAsFolder(e.target.checked)} />
                Save as a folder (off: one zip file)
              </label>
            )}
          </>
        )}
        {isSprites && (
          <>
            <label>
              Columns (0 = auto)
              <input aria-label="Columns" type="number" min={0} value={columns} disabled={!!running}
                onChange={(e) => setColumns(Number(e.target.value))} />
            </label>
            <label>
              Padding
              <input aria-label="Padding" type="number" min={0} value={padding} disabled={!!running}
                onChange={(e) => setPadding(Number(e.target.value))} />
            </label>
            <label>
              <input aria-label="Transparent background" type="checkbox" checked={transparent} disabled={!!running}
                onChange={(e) => setTransparent(e.target.checked)} />
              Transparent background
            </label>
          </>
        )}
        {isAnimImage && (
          <label>
            <input aria-label="Transparent background" type="checkbox" checked={transparent} disabled={!!running}
              onChange={(e) => setTransparent(e.target.checked)} />
            Transparent background
          </label>
        )}
        {(format === 'webm' || format === 'mov') && (
          <label>
            <input aria-label="Transparent video" type="checkbox" checked={videoAlpha} disabled={!!running} onChange={(e) => setVideoAlpha(e.target.checked)} />
            Transparent video ({format === 'mov' ? 'ProRes 4444' : 'VP9 alpha'})
          </label>
        )}
        {hasCaptions && (format === 'mp4' || format === 'webm' || format === 'mov') && (
          <label>
            <input aria-label="Burn in captions" type="checkbox" checked={burnCaptions} disabled={!!running} onChange={(e) => setBurnCaptions(e.target.checked)} />
            Burn in captions
          </label>
        )}
        {(isGif || isAnimImage) && (
          <label>
            <input aria-label="Loop forever" type="checkbox" checked={loop} disabled={!!running} onChange={(e) => setLoop(e.target.checked)} />
            Loop forever
          </label>
        )}
        {isHtml ? null : isFrames ? (
          <p data-testid="export-video-summary">
            {framesPlan
              ? `${framesPlan.frames.length} frames · ${framesPlan.frames[0].name} … · ${framesPlan.width}×${framesPlan.height}px`
              : '—'}
          </p>
        ) : isSprites ? (
          <p data-testid="export-video-summary">
            {spritePlan
              ? `${spritePlan.frameCount} frames · ${spritePlan.columns}×${spritePlan.rows} grid · ${spritePlan.width}×${spritePlan.height}px`
              : '—'}
          </p>
        ) : (
          <p data-testid="export-video-summary">{duration.toFixed(1)}s · {frameCount} frames</p>
        )}
        {spriteError && <p className={styles.warning} data-testid="sprite-sheet-error">{spriteError}</p>}
        {framesError && <p className={styles.warning} data-testid="frame-sequence-error">{framesError}</p>}
        {!running && isGif && Number.isFinite(fps) && fps > GIF_MAX_FPS && (
          <p className={styles.warning}>GIF plays at most {GIF_MAX_FPS} fps; frames are exported at {GIF_MAX_FPS}.</p>
        )}
        {!running && isGif && Number.isFinite(width) && width > GIF_MAX_WIDTH && (
          <p className={styles.warning}>GIF width is capped at {GIF_MAX_WIDTH}px.</p>
        )}
        {nativeEncoder && (format === 'mp4' || format === 'webm' || format === 'mov') && (
          <p data-testid="video-encoder-note">Native encoder: {format === 'mp4' ? nativeEncoder.h264Label : format === 'mov' ? (videoAlpha ? 'ProRes 4444' : 'ProRes 422 HQ') : 'VP9 (libvpx)'}</p>
        )}
        {!running && !isGif && !isSprites && !isAnimImage && !isFrames && !isHtml && !nativeEncoder && duration > 60 && (
          <p className={styles.warning}>Long project (&gt;60s): single-threaded encoding may take several minutes.</p>
        )}
        {!running && format === 'webm' && !nativeEncoder?.webm && frameCount > WEBM_MAX_FRAMES && (
          <p className={styles.warning}>
            WebM is capped at {WEBM_MAX_FRAMES} frames on the in-browser encoder — lower the fps, shorten the project, or export MP4.
          </p>
        )}
        {running ? (
          <div className={styles.progressRow}>
            <span>{PHASE_LABEL[running.phase]}</span>
            <progress max={1} value={running.fraction} />
            <button type="button" aria-label="Cancel export" onClick={() => abortRef.current?.abort()}>Cancel</button>
          </div>
        ) : (
          <div className={styles.actions}>
            <button type="button" disabled={!!spriteError || !!framesError} onClick={() => void start()}>Export</button>
            <button type="button" aria-label="Close" onClick={onClose}>Close</button>
          </div>
        )}
      </div>
    </div>
  );
}
