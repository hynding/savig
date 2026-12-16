import { useEffect, useRef, useState } from 'react';
import { store } from '@savig/editor-state';
import { VIDEO_MAX_BYTES, VIDEO_MAX_FRAMES, videoFrameBudget, type FfmpegSession } from '@savig/services';
import { useEditorVM } from '../../store/store';
import { readFileBytes } from '../AssetPanel/readFile';
import { importVideoFile } from './videoImport';
import dialog from '../DataTableDialog/DataTableDialog.module.css';
import styles from './VideoImportDialog.module.css';

/** Import Video… (roadmap 18, 12/18): sample a video into a frame layer of pictures to trace over
 *  or rotoscope, by default as a reference (guide) layer that never exports, with its sound. */
export function VideoImportDialog({ file, onClose }: { file: File; onClose: () => void }) {
  const fps = useEditorVM((s) => s.history.present.meta.fps);
  const artboardWidth = useEditorVM((s) => s.history.present.meta.width);
  const [hold, setHold] = useState(fps >= 20 ? 2 : 1);
  const [maxWidth, setMaxWidth] = useState(Math.min(1920, Math.max(16, artboardWidth)));
  const [start, setStart] = useState(0);
  const [length, setLength] = useState('');
  const [guide, setGuide] = useState(true);
  const [sound, setSound] = useState(true);
  const [progress, setProgress] = useState<number | null>(null);
  const session = useRef<FfmpegSession | null>(null);
  const closed = useRef(false);
  const dialogRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    closed.current = false; // StrictMode mounts twice: the first cleanup must not stick
    dialogRef.current?.focus();
    return () => {
      closed.current = true;
      session.current?.terminate();
    };
  }, []);

  const duration = length.trim() === '' ? undefined : Math.max(0, Number(length));
  const sampleFps = fps / hold;
  const budget = videoFrameBudget({ fps: sampleFps, maxWidth, ...(duration ? { duration } : {}) });
  const tooBig = file.size > VIDEO_MAX_BYTES;

  const run = async () => {
    setProgress(0);
    try {
      const bytes = await readFileBytes(file);
      const res = await importVideoFile(file.name, bytes, fps, { hold, maxWidth, start, ...(duration ? { duration } : {}), sound }, (p) => !closed.current && setProgress(p), (s) => (session.current = s));
      if (closed.current) return;
      session.current = null;
      const name = file.name.replace(/\.[^.]+$/, '') || 'Video';
      store.getState().importVideo(res.images, { name, hold, guide, ...(res.audio ? { audio: res.audio } : {}) });
      if (res.soundSkipped) store.getState().pushToast('info', res.soundSkipped);
      onClose();
    } catch (err) {
      if (closed.current) return;
      store.getState().pushToast('error', `Couldn't import the video: ${(err as Error).message}`);
      setProgress(null);
    }
  };

  const busy = progress !== null;
  return (
    <div className={dialog.backdrop} onClick={busy ? undefined : onClose} onKeyDown={(e) => e.key === 'Escape' && onClose()}>
      <div className={`${dialog.sheet} ${styles.sheet}`} role="dialog" aria-modal="true" aria-label="Import video" tabIndex={-1} ref={dialogRef} onClick={(e) => e.stopPropagation()}>
        <div className={dialog.header}>
          <h2 className={dialog.h2}>Import video: {file.name}</h2>
          <button className={dialog.close} aria-label="Close" onClick={onClose}>×</button>
        </div>
        <div className={styles.form}>
          <label>
            Sample
            <select aria-label="Sample every" value={hold} disabled={busy} onChange={(e) => setHold(Number(e.target.value))}>
              {[1, 2, 3, 4].map((n) => (
                <option key={n} value={n}>{n === 1 ? 'Every frame' : `Every ${n} frames`} ({Math.round((fps / n) * 100) / 100} fps)</option>
              ))}
            </select>
          </label>
          <label>
            Max width
            <input type="number" aria-label="Max picture width" min={16} max={3840} value={maxWidth} disabled={busy} onChange={(e) => setMaxWidth(Number(e.target.value) || 16)} />
          </label>
          <label>
            Start (s)
            <input type="number" aria-label="Video start seconds" min={0} step={0.1} value={start} disabled={busy} onChange={(e) => setStart(Math.max(0, Number(e.target.value) || 0))} />
          </label>
          <label>
            Length (s)
            <input type="number" aria-label="Video length seconds" min={0} step={0.1} placeholder="to the end" value={length} disabled={busy} onChange={(e) => setLength(e.target.value)} />
          </label>
          <label className={styles.check}>
            <input type="checkbox" aria-label="Reference only" checked={guide} disabled={busy} onChange={(e) => setGuide(e.target.checked)} />
            Reference only (a guide layer: shown while you work, never exported)
          </label>
          <label className={styles.check}>
            <input type="checkbox" aria-label="Include sound" checked={sound} disabled={busy} onChange={(e) => setSound(e.target.checked)} />
            Include sound (as an audio clip from the same frame)
          </label>
          <p className={styles.note} data-testid="video-import-note">
            {tooBig
              ? `This file is larger than ${VIDEO_MAX_BYTES / 1024 ** 2} MB. Trim it first.`
              : `Up to ${budget} picture${budget === 1 ? '' : 's'}${budget === VIDEO_MAX_FRAMES ? ' (the most one import takes)' : ''}, held ${hold} frame${hold === 1 ? '' : 's'} each, from the playhead.`}
          </p>
        </div>
        <div className={styles.actions}>
          {busy && <progress aria-label="Video import progress" max={1} value={progress} />}
          <button type="button" aria-label="Cancel video import" onClick={onClose}>Cancel</button>
          <button type="button" aria-label="Import video frames" disabled={busy || tooBig} onClick={() => void run()}>Import</button>
        </div>
      </div>
    </div>
  );
}
