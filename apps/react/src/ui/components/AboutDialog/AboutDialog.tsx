import { useEffect, useRef } from 'react';
import { aboutVM } from '@savig/ui-core';
import { useEditorVM } from '../../store/store';
import styles from './AboutDialog.module.css';

/** Help > About: app and file format versions, and the open document's file format. */
export function AboutDialog({ onClose }: { onClose: () => void }) {
  const vm = useEditorVM(aboutVM);
  const dialogRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    dialogRef.current?.focus();
  }, []);

  return (
    <div
      className={styles.backdrop}
      onClick={onClose}
      onKeyDown={(e) => {
        if (e.key === 'Escape') onClose();
      }}
    >
      <div
        className={styles.sheet}
        role="dialog"
        aria-modal="true"
        aria-label="About Savig"
        tabIndex={-1}
        ref={dialogRef}
        onClick={(e) => e.stopPropagation()}
      >
        <div className={styles.header}>
          <h2 className={styles.h2}>About Savig</h2>
          <button className={styles.close} aria-label="Close" onClick={onClose}>×</button>
        </div>
        <div className={styles.body}>
          <p className={styles.line}>{vm.app}</p>
          <p className={styles.line}>{vm.format}</p>
          {vm.document && <p className={styles.dim}>{vm.document}</p>}
        </div>
      </div>
    </div>
  );
}
