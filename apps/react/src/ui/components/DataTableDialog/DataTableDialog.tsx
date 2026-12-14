import { useEffect, useId, useRef } from 'react';
import { parseDataTable } from '@savig/services';
import { dataTableVM } from '@savig/ui-core';
import { store } from '@savig/editor-state';
import { useEditorVM } from '../../store/store';
import { readFileText } from '../AssetPanel/readFile';
import styles from './DataTableDialog.module.css';

/** A Library data table (roadmap 16): its first rows, and Re-import, which replaces the rows from
 *  a new copy of the file; every property it drives re-bakes. */
export function DataTableDialog({ assetId, onClose }: { assetId: string; onClose: () => void }) {
  const vm = useEditorVM((s) => dataTableVM(s, assetId));
  const dialogRef = useRef<HTMLDivElement>(null);
  const fileId = useId();
  useEffect(() => {
    dialogRef.current?.focus();
  }, []);
  if (!vm) return null;

  const reimport = async (file: File | undefined) => {
    if (!file) return;
    try {
      const { columns, rows } = parseDataTable(await readFileText(file), file.name);
      store.getState().reimportDataTable(assetId, { columns, rows, fileName: file.name });
    } catch (err) {
      store.getState().pushToast('error', (err as Error).message);
    }
  };

  return (
    <div className={styles.backdrop} onClick={onClose} onKeyDown={(e) => e.key === 'Escape' && onClose()}>
      <div
        className={styles.sheet}
        role="dialog"
        aria-modal="true"
        aria-label={`Data table ${vm.name}`}
        tabIndex={-1}
        ref={dialogRef}
        onClick={(e) => e.stopPropagation()}
      >
        <div className={styles.header}>
          <h2 className={styles.h2}>{vm.name}</h2>
          <button className={styles.close} aria-label="Close" onClick={onClose}>×</button>
        </div>
        <div className={styles.meta}>
          <span data-testid="data-table-summary">
            {vm.total} row{vm.total === 1 ? '' : 's'}, {vm.columns.length} column{vm.columns.length === 1 ? '' : 's'}
            {vm.usedBy > 0 ? `, drives ${vm.usedBy} propert${vm.usedBy === 1 ? 'y' : 'ies'}` : ''}
            {vm.fileName ? ` · from ${vm.fileName}` : ''}
          </span>
          <label className={styles.reimport} htmlFor={fileId} title="Replace the rows with a new copy of the file; driven properties follow">Re-import…</label>
          <input
            id={fileId}
            className={styles.hidden}
            type="file"
            accept=".csv,.tsv,.json,.txt,text/csv"
            aria-label="Re-import data"
            onChange={(e) => { void reimport(e.target.files?.[0]); e.target.value = ''; }}
          />
        </div>
        <div className={styles.scroll}>
          <table className={styles.table} data-testid="data-table-grid">
            <thead>
              <tr>{vm.columns.map((c) => <th key={c}>{c}</th>)}</tr>
            </thead>
            <tbody>
              {vm.rows.map((r, i) => (
                <tr key={i}>{r.map((c, j) => <td key={j}>{c}</td>)}</tr>
              ))}
            </tbody>
          </table>
          {vm.total > vm.rows.length && <p>…and {vm.total - vm.rows.length} more rows.</p>}
        </div>
      </div>
    </div>
  );
}
