import { useMemo, useState } from 'react';
import { selectActiveObjects, store } from '@savig/editor-state';
import type { DecoKind } from '@savig/engine';
import { useEditor } from '../../store/store';
import styles from '../AboutDialog/AboutDialog.module.css';
import own from './DecoFillDialog.module.css';

/** A number field that commits on change; empty or invalid keeps the last good value. */
function Num({ label, value, onChange, min, max, step }: { label: string; value: number; onChange: (n: number) => void; min?: number; max?: number; step?: number }) {
  return (
    <>
      <label htmlFor={`deco-${label}`}>{label}</label>
      <input
        id={`deco-${label}`}
        type="number"
        aria-label={label}
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => {
          const n = Number(e.target.value);
          if (e.target.value !== '' && Number.isFinite(n)) onChange(n);
        }}
      />
    </>
  );
}

/** Deco Fill (roadmap 20): fill the artboard or the selected object with a grid or brick of tiles,
 *  or grow a vine of leaves and flowers through it. Tiles and leaves are a library symbol or a
 *  built-in drawing; the result is one group and one undo step. */
export function DecoFillDialog({ onClose }: { onClose: () => void }) {
  const assets = useEditor((s) => s.history.present.assets);
  const symbols = useMemo(() => assets.filter((a) => a.kind === 'symbol').map((a) => ({ id: a.id, name: a.name })), [assets]);
  const oneSelected = useEditor((s) => s.selectedObjectIds.length === 1 && selectActiveObjects(s).some((o) => o.id === s.selectedObjectIds[0]));
  const [kind, setKind] = useState<DecoKind>('grid');
  const [inSelection, setInSelection] = useState(oneSelected);
  const [symbolId, setSymbolId] = useState('');
  const [flowerId, setFlowerId] = useState('');
  const [color, setColor] = useState('#3a7bd5');
  const [spacingX, setSpacingX] = useState(32);
  const [spacingY, setSpacingY] = useState(32);
  const [scale, setScale] = useState(1);
  const [rotation, setRotation] = useState(0);
  const [scatter, setScatter] = useState(0);
  const [segment, setSegment] = useState(24);
  const [branchAngle, setBranchAngle] = useState(35);
  const [branching, setBranching] = useState(30);
  const [length, setLength] = useState(24);
  const [flowers, setFlowers] = useState(true);
  const [seed, setSeed] = useState(1);

  const fill = () => {
    const placed = store.getState().decoFill({
      kind,
      inSelection: inSelection && oneSelected,
      ...(symbolId ? { symbolId } : {}),
      ...(kind === 'vine' && flowerId ? { flowerSymbolId: flowerId } : {}),
      color,
      ...(kind === 'vine'
        ? { vine: { segment, branchAngle, branchChance: branching / 100, length, flowers, scale, seed } }
        : { grid: { spacingX, spacingY, scale, rotation, jitter: scatter / 100, seed } }),
    });
    if (placed > 0) onClose();
  };

  return (
    <div className={styles.backdrop} onClick={onClose} onKeyDown={(e) => e.key === 'Escape' && onClose()}>
      <form
        className={styles.sheet}
        role="dialog"
        aria-modal="true"
        aria-label="Deco Fill"
        noValidate
        onClick={(e) => e.stopPropagation()}
        onSubmit={(e) => {
          e.preventDefault();
          fill();
        }}
      >
        <div className={styles.header}>
          <h2 className={styles.h2}>Deco Fill</h2>
          <button type="button" className={styles.close} aria-label="Close" onClick={onClose}>×</button>
        </div>
        <div className={`${styles.body} ${own.grid}`}>
          <label htmlFor="deco-pattern">Pattern</label>
          <select id="deco-pattern" aria-label="Deco pattern" value={kind} onChange={(e) => setKind(e.target.value as DecoKind)}>
            <option value="grid">Grid</option>
            <option value="brick">Brick</option>
            <option value="vine">Vine</option>
          </select>
          <label htmlFor="deco-area">Fill</label>
          <select id="deco-area" aria-label="Fill area" value={inSelection && oneSelected ? 'selection' : 'artboard'} onChange={(e) => setInSelection(e.target.value === 'selection')}>
            <option value="artboard">Artboard</option>
            <option value="selection" disabled={!oneSelected}>Selected object</option>
          </select>
          <label htmlFor="deco-symbol">{kind === 'vine' ? 'Leaf' : 'Tile'}</label>
          <select id="deco-symbol" aria-label="Deco symbol" value={symbolId} onChange={(e) => setSymbolId(e.target.value)}>
            <option value="">{kind === 'vine' ? 'Built-in leaf' : 'Built-in square'}</option>
            {symbols.map((s) => (
              <option key={s.id} value={s.id}>{s.name}</option>
            ))}
          </select>
          {kind === 'vine' && (
            <>
              <label htmlFor="deco-flower">Flower</label>
              <select id="deco-flower" aria-label="Flower symbol" value={flowerId} onChange={(e) => setFlowerId(e.target.value)} disabled={!flowers}>
                <option value="">Built-in flower</option>
                {symbols.map((s) => (
                  <option key={s.id} value={s.id}>{s.name}</option>
                ))}
              </select>
            </>
          )}
          {(!symbolId || kind === 'vine') && (
            <>
              <label htmlFor="deco-color">Colour</label>
              <input id="deco-color" type="color" aria-label="Deco colour" value={color} onChange={(e) => setColor(e.target.value)} />
            </>
          )}
          {kind === 'vine' ? (
            <>
              <Num label="Segment" value={segment} min={4} onChange={setSegment} />
              <Num label="Branch angle" value={branchAngle} min={0} max={90} onChange={setBranchAngle} />
              <Num label="Branching %" value={branching} min={0} max={100} step={5} onChange={setBranching} />
              <Num label="Length" value={length} min={2} max={200} onChange={setLength} />
              <label htmlFor="deco-flowers">Flowers</label>
              <input id="deco-flowers" type="checkbox" aria-label="Flowers" checked={flowers} onChange={(e) => setFlowers(e.target.checked)} />
            </>
          ) : (
            <>
              <Num label="Spacing X" value={spacingX} min={1} onChange={setSpacingX} />
              <Num label="Spacing Y" value={spacingY} min={1} onChange={setSpacingY} />
              <Num label="Rotation" value={rotation} step={15} onChange={setRotation} />
              <Num label="Scatter %" value={scatter} min={0} max={100} step={5} onChange={setScatter} />
            </>
          )}
          <Num label="Scale" value={scale} min={0.05} step={0.1} onChange={setScale} />
          <Num label="Seed" value={seed} min={1} onChange={setSeed} />
          <span className={own.hint}>Seed picks a different scatter or vine; the same seed always gives the same result.</span>
        </div>
        <div className={own.actions}>
          <button type="button" onClick={onClose}>Cancel fill</button>
          <button type="submit">Fill</button>
        </div>
      </form>
    </div>
  );
}
