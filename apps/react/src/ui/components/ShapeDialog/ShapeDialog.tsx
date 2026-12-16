import { useEffect, useRef, useState } from 'react';
import { SHAPE_DIALOGS, applyShapeDialog, type ShapeDialogKind } from '@savig/ui-core';
import { useEditor } from '../../store/store';
import styles from '../AboutDialog/AboutDialog.module.css';
import own from './ShapeDialog.module.css';

/** Modify › Shape options (roadmap 19): Optimize Curves strength, or Expand Fill distance and
 *  direction. OK applies to the selection as one undo step. */
export function ShapeDialog({ kind, onClose }: { kind: ShapeDialogKind; onClose: () => void }) {
  const spec = SHAPE_DIALOGS[kind];
  const [value, setValue] = useState(spec.field.value);
  const [choice, setChoice] = useState(spec.choice?.value);
  const inputRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    inputRef.current?.focus();
    inputRef.current?.select();
  }, []);
  const apply = () => {
    applyShapeDialog(useEditor.getState(), kind, value, choice);
    onClose();
  };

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
          <label className={own.row}>
            <span>{spec.field.label}</span>
            <input
              ref={inputRef}
              type="number"
              aria-label={spec.field.label}
              min={spec.field.min}
              max={spec.field.max}
              step={spec.field.step}
              value={value}
              onChange={(e) => setValue(e.currentTarget.valueAsNumber)}
            />
            {spec.field.unit && <span className={own.unit}>{spec.field.unit}</span>}
          </label>
          {kind === 'optimize' && (
            <input
              type="range"
              aria-label="Optimization strength slider"
              min={spec.field.min}
              max={spec.field.max}
              step={spec.field.step}
              value={Number.isFinite(value) ? value : spec.field.value}
              onChange={(e) => setValue(e.currentTarget.valueAsNumber)}
            />
          )}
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
