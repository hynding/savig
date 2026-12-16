import { useEffect, useRef, useState } from 'react';
import { applyPasteProperties, pastePropertiesOptions } from '@savig/ui-core';
import type { MotionPart } from '@savig/engine';
import { useEditor } from '../../store/store';
import styles from '../AboutDialog/AboutDialog.module.css';
import own from '../ShapeDialog/ShapeDialog.module.css';

/** Paste Properties (roadmap 19): tick the parts of the copied motion to paste onto the
 *  selection (position, scale, rotation, opacity, filters, blend mode, eases). One undo step. */
export function PastePropertiesDialog({ onClose }: { onClose: () => void }) {
  const [options] = useState(() => pastePropertiesOptions(useEditor.getState()));
  const [picked, setPicked] = useState<Set<MotionPart>>(() => new Set(options.filter((o) => o.available).map((o) => o.part)));
  const firstRef = useRef<HTMLInputElement>(null);
  useEffect(() => firstRef.current?.focus(), []);
  const toggle = (part: MotionPart) =>
    setPicked((cur) => {
      const next = new Set(cur);
      if (next.has(part)) next.delete(part);
      else next.add(part);
      return next;
    });
  const apply = () => {
    applyPasteProperties(useEditor.getState(), [...picked]);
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
        aria-label="Paste Properties"
        onClick={(e) => e.stopPropagation()}
        onSubmit={(e) => {
          e.preventDefault();
          apply();
        }}
      >
        <div className={styles.header}>
          <h2 className={styles.h2}>Paste Properties</h2>
          <button type="button" className={styles.close} aria-label="Close" onClick={onClose}>×</button>
        </div>
        <div className={styles.body}>
          {options.map((o, i) => (
            <label key={o.part} className={own.row}>
              <input ref={i === 0 ? firstRef : undefined} type="checkbox" checked={picked.has(o.part)} onChange={() => toggle(o.part)} />
              {o.label}
            </label>
          ))}
          <div className={own.actions}>
            <button type="button" onClick={onClose}>Cancel paste</button>
            <button type="submit" disabled={![...picked].some((p) => p !== 'eases')}>Paste selected properties</button>
          </div>
        </div>
      </form>
    </div>
  );
}
