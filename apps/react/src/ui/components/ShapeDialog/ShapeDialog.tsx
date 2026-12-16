import { useEffect, useRef, useState } from 'react';
import { SHAPE_DIALOGS, applyShapeDialog, type ShapeDialogKind, type ShapeDialogValues } from '@savig/ui-core';
import { useEditor } from '../../store/store';
import styles from '../AboutDialog/AboutDialog.module.css';
import own from './ShapeDialog.module.css';

/** Modify › Shape options (roadmap 19): Optimize Curves strength, Expand Fill distance and
 *  direction, or Soften Fill Edges distance, steps and direction. Apply changes the selection as
 *  one undo step. */
export function ShapeDialog({ kind, onClose }: { kind: ShapeDialogKind; onClose: () => void }) {
  const spec = SHAPE_DIALOGS[kind];
  const [values, setValues] = useState<ShapeDialogValues>(() => Object.fromEntries(spec.fields.map((f) => [f.key, f.value])));
  const [choice, setChoice] = useState(spec.choice?.value);
  const inputRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    inputRef.current?.focus();
    inputRef.current?.select();
  }, []);
  const apply = () => {
    applyShapeDialog(useEditor.getState(), kind, values, choice);
    onClose();
  };
  const setValue = (key: string, v: number) => setValues((cur) => ({ ...cur, [key]: v }));

  return (
    <div
      className={styles.backdrop}
      onClick={onClose}
      onKeyDown={(e) => {
        if (e.key === 'Escape') onClose();
      }}
    >
      <form
        className={styles.sheet}
        role="dialog"
        aria-modal="true"
        aria-label={spec.title}
        onClick={(e) => e.stopPropagation()}
        onSubmit={(e) => {
          e.preventDefault();
          apply();
        }}
      >
        <div className={styles.header}>
          <h2 className={styles.h2}>{spec.title}</h2>
          <button type="button" className={styles.close} aria-label="Close" onClick={onClose}>×</button>
        </div>
        <div className={styles.body}>
          {spec.fields.map((f, i) => (
            <div key={f.key} className={own.field}>
              <label className={own.row}>
                <span className={own.label}>{f.label}</span>
                <input
                  ref={i === 0 ? inputRef : undefined}
                  type="number"
                  aria-label={f.label}
                  min={f.min}
                  max={f.max}
                  step={f.step}
                  value={Number.isFinite(values[f.key]) ? values[f.key] : ''}
                  onChange={(e) => setValue(f.key, e.currentTarget.valueAsNumber)}
                />
                {f.unit && <span className={own.unit}>{f.unit}</span>}
              </label>
              {f.slider && (
                <input
                  type="range"
                  aria-label={`${f.label} slider`}
                  min={f.min}
                  max={f.max}
                  step={f.step}
                  value={Number.isFinite(values[f.key]) ? values[f.key] : f.value}
                  onChange={(e) => setValue(f.key, e.currentTarget.valueAsNumber)}
                />
              )}
            </div>
          ))}
          {spec.choice && (
            <fieldset className={own.choice}>
              <legend>{spec.choice.label}</legend>
              {spec.choice.options.map((o) => (
                <label key={o.value}>
                  <input type="radio" name={spec.choice!.key} value={o.value} checked={choice === o.value} onChange={() => setChoice(o.value)} />
                  {o.label}
                </label>
              ))}
            </fieldset>
          )}
          <div className={own.actions}>
            <button type="button" onClick={onClose}>Cancel shape change</button>
            <button type="submit">Apply {spec.title}</button>
          </div>
        </div>
      </form>
    </div>
  );
}
