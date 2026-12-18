import { useMemo, useRef, useState } from 'react';
import { TEXTURE_ATLAS_MAX_FPS, TEXTURE_ATLAS_MAX_SIDE } from '@savig/services';
import { useEditor } from '../../store/store';
import { saveExport } from '../../fileOps';
import { exportTextureAtlas, textureAtlasPlan } from '../../export/textureAtlasExport';
import styles from '../AboutDialog/AboutDialog.module.css';
import own from './TextureAtlasDialog.module.css';

/** A number field that commits on change; empty or invalid keeps the last good value. */
function Num({ label, value, onChange, min, max, step, disabled }: { label: string; value: number; onChange: (n: number) => void; min?: number; max?: number; step?: number; disabled?: boolean }) {
  return (
    <>
      <label htmlFor={`atlas-${label}`}>{label}</label>
      <input
        id={`atlas-${label}`}
        type="number"
        aria-label={label}
        min={min}
        max={max}
        step={step}
        value={value}
        disabled={disabled}
        onChange={(e) => {
          const n = Number(e.target.value);
          if (e.target.value !== '' && Number.isFinite(n)) onChange(n);
        }}
      />
    </>
  );
}

/** Texture atlas export (roadmap 20): every frame of the chosen library symbols, trimmed and
 *  packed into one PNG with a JSON atlas (one animation per symbol) for game engines. */
export function TextureAtlasDialog({ onClose }: { onClose: () => void }) {
  const project = useEditor((s) => s.history.present);
  const symbols = useMemo(() => project.assets.filter((a) => a.kind === 'symbol').map((a) => ({ id: a.id, name: a.name })), [project.assets]);
  const [chosen, setChosen] = useState<Set<string>>(() => new Set(symbols.map((s) => s.id)));
  const [fps, setFps] = useState(project.meta.fps);
  const [scale, setScale] = useState(1);
  const [padding, setPadding] = useState(2);
  const [maxSize, setMaxSize] = useState(4096);
  const [trim, setTrim] = useState(true);
  const [dedupe, setDedupe] = useState(true);
  const [powerOfTwo, setPowerOfTwo] = useState(false);
  const [progress, setProgress] = useState<number | null>(null);
  const abort = useRef<AbortController | null>(null);

  const symbolIds = symbols.filter((s) => chosen.has(s.id)).map((s) => s.id);
  const opts = { symbolIds, fps, scale, padding, maxSize, trim, dedupe, powerOfTwo };
  let summary = '';
  let error: string | null = null;
  if (!symbolIds.length) error = symbols.length ? 'Choose at least one symbol.' : 'The library has no symbols. Convert drawings to symbols first.';
  else {
    try {
      const plan = textureAtlasPlan(project, opts);
      summary = `${plan.clips.length} symbol${plan.clips.length === 1 ? '' : 's'} · ${plan.frameCount} frame${plan.frameCount === 1 ? '' : 's'}`;
    } catch (err) {
      error = (err as Error).message;
    }
  }
  const running = progress !== null;

  const run = async () => {
    if (error || running) return;
    const controller = new AbortController();
    abort.current = controller;
    setProgress(0);
    try {
      const result = await exportTextureAtlas(project, opts, setProgress, controller.signal);
      if (!result) return setProgress(null);
      await saveExport(result.bytes, result.filename, result.mime);
      const st = useEditor.getState();
      st.pushToast('info', `Texture atlas: ${result.frameCount} frames (${result.uniqueCount} distinct) in a ${result.width}×${result.height}px sheet.`);
      for (const w of result.warnings) st.pushToast('info', w);
      onClose();
    } catch (err) {
      useEditor.getState().pushToast('error', `Texture atlas export failed: ${err instanceof Error ? err.message : String(err)}`);
      setProgress(null);
    }
  };

  return (
    <div className={styles.backdrop} onClick={() => !running && onClose()} onKeyDown={(e) => e.key === 'Escape' && !running && onClose()}>
      <form
        className={styles.sheet}
        role="dialog"
        aria-modal="true"
        aria-label="Export Texture Atlas"
        noValidate
        onClick={(e) => e.stopPropagation()}
        onSubmit={(e) => {
          e.preventDefault();
          void run();
        }}
      >
        <div className={styles.header}>
          <h2 className={styles.h2}>Export Texture Atlas</h2>
          <button type="button" className={styles.close} aria-label="Close" disabled={running} onClick={onClose}>×</button>
        </div>
        <div className={`${styles.body} ${own.grid}`}>
          {symbols.length > 0 && (
            <fieldset className={own.symbols} disabled={running}>
              <legend>Symbols</legend>
              {symbols.map((s) => (
                <label key={s.id}>
                  <input
                    type="checkbox"
                    aria-label={`Include ${s.name}`}
                    checked={chosen.has(s.id)}
                    onChange={(e) => {
                      const next = new Set(chosen);
                      if (e.target.checked) next.add(s.id);
                      else next.delete(s.id);
                      setChosen(next);
                    }}
                  />{' '}
                  {s.name}
                </label>
              ))}
            </fieldset>
          )}
          <Num label="Atlas frames per second" value={fps} onChange={setFps} min={1} max={TEXTURE_ATLAS_MAX_FPS} disabled={running} />
          <Num label="Atlas scale" value={scale} onChange={setScale} min={0.05} max={8} step={0.25} disabled={running} />
          <Num label="Atlas padding" value={padding} onChange={setPadding} min={0} max={64} disabled={running} />
          <label htmlFor="atlas-max-size">Largest atlas side</label>
          <select id="atlas-max-size" aria-label="Largest atlas side" value={maxSize} disabled={running} onChange={(e) => setMaxSize(Number(e.target.value))}>
            {[1024, 2048, 4096, TEXTURE_ATLAS_MAX_SIDE].map((n) => (
              <option key={n} value={n}>{n} px</option>
            ))}
          </select>
          <label htmlFor="atlas-trim">Trim empty space</label>
          <input id="atlas-trim" type="checkbox" aria-label="Trim empty space" checked={trim} disabled={running} onChange={(e) => setTrim(e.target.checked)} />
          <label htmlFor="atlas-dedupe">Store identical frames once</label>
          <input id="atlas-dedupe" type="checkbox" aria-label="Store identical frames once" checked={dedupe} disabled={running} onChange={(e) => setDedupe(e.target.checked)} />
          <label htmlFor="atlas-pot">Power-of-two size</label>
          <input id="atlas-pot" type="checkbox" aria-label="Power-of-two size" checked={powerOfTwo} disabled={running} onChange={(e) => setPowerOfTwo(e.target.checked)} />
          {error ? (
            <span className={own.error} role="alert">{error}</span>
          ) : (
            <span className={own.summary} data-testid="atlas-summary">{running ? `Rendering… ${Math.round((progress ?? 0) * 100)}%` : summary}</span>
          )}
        </div>
        <div className={own.actions}>
          {running ? (
            <button type="button" onClick={() => abort.current?.abort()}>Cancel atlas</button>
          ) : (
            <button type="button" onClick={onClose}>Close atlas</button>
          )}
          <button type="submit" disabled={!!error || running}>Export atlas</button>
        </div>
      </form>
    </div>
  );
}
