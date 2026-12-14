// Data and audio drivers (roadmap 16, spec 2026-12-14-data-drivers): drive a property of the
// selected object from a data-table column or an audio clip's loudness. The driven values are
// baked into the property's keys, so the Timeline shows them and every export plays them.
import { useState } from 'react';
import { store } from '@savig/editor-state';
import { audioDriverSource, frameLoudness, type AnimatableProperty, type EasingName } from '@savig/engine';
import { dataDriverFromForm, driversVM, shaping } from '@savig/ui-core';
import { useEditorVM } from '../../store/store';
import { decodeAudioBuffer } from '../../audio/decode';
import styles from './Inspector.module.css';

const EASINGS: EasingName[] = ['linear', 'easeIn', 'easeOut', 'easeInOut'];

function num(v: string, fallback: number): number {
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
}

export function DriversSection({ objectId }: { objectId: string }) {
  const vm = useEditorVM((s) => driversVM(s, objectId));
  const [property, setProperty] = useState<AnimatableProperty | ''>('');
  const [source, setSource] = useState('');
  const [scale, setScale] = useState('1');
  const [offset, setOffset] = useState('0');
  const [smoothing, setSmoothing] = useState('0');
  const [mode, setMode] = useState<'replace' | 'add'>('replace');
  const [every, setEvery] = useState('1');
  const [timeColumn, setTimeColumn] = useState('');
  const [easing, setEasing] = useState<EasingName>('linear');
  const [busy, setBusy] = useState(false);
  if (!vm) return null;

  const chosenSource = source || vm.sources[0]?.value || '';
  const isData = chosenSource.startsWith('data:');
  const table = isData ? vm.tables.find((t) => chosenSource.startsWith(`data:${t.id}:`)) : undefined;
  const reset = () => {
    setProperty('');
    setTimeColumn('');
  };

  const bind = async () => {
    if (!property || !chosenSource) return;
    const form = { property, source: chosenSource, scale: num(scale, 1), offset: num(offset, 0), smoothing: Math.max(0, num(smoothing, 0)), mode };
    const s = store.getState();
    if (isData) {
      const driver = dataDriverFromForm({ ...form, every: Math.max(0, num(every, 1)), timeColumn: timeColumn || undefined, easing });
      if (driver) s.bindDriver(objectId, property, driver);
      reset();
      return;
    }
    const clip = s.history.present.audioClips.find((c) => `audio:${c.id}` === chosenSource);
    const bytes = clip ? s.binaries[clip.assetId] : undefined;
    if (!clip || !bytes) {
      s.pushToast('error', 'The audio for that clip is not loaded.');
      return;
    }
    setBusy(true);
    try {
      const fps = s.history.present.meta.fps;
      const buf = await decodeAudioBuffer(bytes);
      const levels = frameLoudness(buf.getChannelData(0), buf.sampleRate, fps, clip.inPoint, clip.outPoint, clip.volume);
      store.getState().bindDriver(objectId, property, { source: audioDriverSource(levels, fps, clip.startTime, clip.assetId), ...shaping(form) });
      reset();
    } catch (err) {
      store.getState().pushToast('error', `Couldn't read that audio: ${(err as Error).message}`);
    } finally {
      setBusy(false);
    }
  };

  const free = vm.properties.filter((p) => !p.driven);
  return (
    <div data-testid="drivers-section">
      <div className={styles.group} title="Drive a property from a data table column or an audio clip's loudness. The values are baked into the property's keys.">
        Drivers
      </div>
      {vm.items.map((d) => (
        <div key={d.property} className={styles.filterCard} data-testid={`driver-card-${d.property}`}>
          <div className={styles.filterHead}>
            <span>
              {d.label} ← {d.source}
              {d.missing ? ' (missing)' : ''}
            </span>
          </div>
          <div className={styles.row}>
            {`×${d.scale} ${d.offset >= 0 ? '+' : '−'}${Math.abs(d.offset)}${d.smoothing ? `, smoothed ${d.smoothing}s` : ''}${d.mode === 'add' ? ', added to its keys' : ''}`}
          </div>
          <div className={styles.row}>
            <button type="button" title="Stop driving it; the baked keys stay as ordinary keys" onClick={() => store.getState().unbindDriver(objectId, d.property)}>
              Unbind
            </button>
            <button type="button" title="Stop driving it and bring back its own keys" onClick={() => store.getState().unbindDriver(objectId, d.property, { restore: true })}>
              Restore keys
            </button>
          </div>
        </div>
      ))}
      {vm.sources.length === 0 ? (
        <div className={styles.row}>Import a data table or an audio clip to drive properties.</div>
      ) : (
        <div className={styles.row}>
          <select aria-label="drive property" data-testid="driver-property" value={property} onChange={(e) => setProperty(e.target.value as AnimatableProperty)}>
            <option value="">Drive a property…</option>
            {free.map((p) => (
              <option key={p.property} value={p.property}>{p.label}</option>
            ))}
          </select>
        </div>
      )}
      {property && (
        <div className={styles.filterCard} data-testid="driver-form">
          <div className={styles.row}>
            <label htmlFor="drv-source">source</label>
            <select id="drv-source" data-testid="driver-source" value={chosenSource} onChange={(e) => { setSource(e.target.value); setTimeColumn(''); }}>
              {vm.sources.map((o) => (
                <option key={o.value} value={o.value}>{o.label}</option>
              ))}
            </select>
          </div>
          {isData && (
            <>
              <div className={styles.row}>
                <label htmlFor="drv-time" title="A column holding each row's time in seconds, or rows at a fixed step">time</label>
                <select id="drv-time" data-testid="driver-time-column" value={timeColumn} onChange={(e) => setTimeColumn(e.target.value)}>
                  <option value="">Every row…</option>
                  {table?.columns.map((c) => (
                    <option key={c} value={c}>{c}</option>
                  ))}
                </select>
              </div>
              {!timeColumn && (
                <div className={styles.row}>
                  <label htmlFor="drv-every" title="Seconds between rows (0 = one frame)">s / row</label>
                  <input id="drv-every" data-testid="driver-every" type="number" step={0.1} min={0} value={every} onChange={(e) => setEvery(e.target.value)} />
                </div>
              )}
              <div className={styles.row}>
                <label htmlFor="drv-easing">easing</label>
                <select id="drv-easing" data-testid="driver-easing" value={easing} onChange={(e) => setEasing(e.target.value as EasingName)}>
                  {EASINGS.map((x) => (
                    <option key={x} value={x}>{x}</option>
                  ))}
                </select>
              </div>
            </>
          )}
          <div className={styles.row}>
            <label htmlFor="drv-scale" title="value = offset + scale × source">scale</label>
            <input id="drv-scale" data-testid="driver-scale" type="number" step={0.1} value={scale} onChange={(e) => setScale(e.target.value)} />
          </div>
          <div className={styles.row}>
            <label htmlFor="drv-offset">offset</label>
            <input id="drv-offset" data-testid="driver-offset" type="number" value={offset} onChange={(e) => setOffset(e.target.value)} />
          </div>
          <div className={styles.row}>
            <label htmlFor="drv-smooth" title="Average over this many seconds">smooth</label>
            <input id="drv-smooth" data-testid="driver-smoothing" type="number" step={0.05} min={0} value={smoothing} onChange={(e) => setSmoothing(e.target.value)} />
          </div>
          <div className={styles.row}>
            <label htmlFor="drv-mode">mode</label>
            <select id="drv-mode" data-testid="driver-mode" value={mode} onChange={(e) => setMode(e.target.value as 'replace' | 'add')}>
              <option value="replace">Replace its animation</option>
              <option value="add">Add to its animation</option>
            </select>
          </div>
          <div className={styles.row}>
            <button type="button" data-testid="driver-bind" disabled={busy} onClick={() => void bind()}>
              {busy ? 'Measuring…' : 'Drive'}
            </button>
            <button type="button" onClick={reset}>Cancel</button>
          </div>
        </div>
      )}
    </div>
  );
}
