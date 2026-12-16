// Another library (roadmap 17, spec 2026-12-15-library-management): an external .savig's library or
// My Library, listed flat by name. Import copies an item (and what it needs) into this document.
import { useMemo } from 'react';
import { libraryItemRows } from '@savig/ui-core';
import type { LibraryDocument } from '@savig/services';
import { SymbolThumbnail } from './SymbolThumbnail';
import styles from './AssetPanel.module.css';

const ICON: Record<string, string> = { svg: '◆ ', image: '🖼 ', audio: '♪ ', data: '▦ ', symbol: '' };

export interface OtherLibraryProps {
  title: string;
  doc: LibraryDocument;
  onImport: (ids: string[]) => void;
  onRemove?: (id: string) => void;
  /** Extra buttons in the header (Close, Export, Add all to My Library). */
  actions?: React.ReactNode;
  testId: string;
}

export function OtherLibrary({ title, doc, onImport, onRemove, actions, testId }: OtherLibraryProps) {
  const rows = useMemo(() => libraryItemRows(doc.project), [doc.project]);
  return (
    <section className={styles.otherLibrary} aria-label={title} data-testid={testId}>
      <div className={styles.otherHeader}>
        <span className={styles.sectionTitle}>{title}</span>
        {actions}
      </div>
      {rows.length === 0 && <div className={styles.empty}>No items yet.</div>}
      {rows.map((r) => {
        const sym = r.kind === 'symbol' ? doc.project.assets.find((a) => a.id === r.id) : undefined;
        return (
          <div className={styles.symbolRow} key={r.id}>
            <span className={styles.otherItem} title={r.folder ? `${r.folder} / ${r.name}` : r.name}>
              {sym?.kind === 'symbol' && <SymbolThumbnail symbol={sym} assets={doc.project.assets} meta={doc.project.meta} />}
              {ICON[r.kind]}{r.name}
            </span>
            <button type="button" className={styles.rowBtn} aria-label={`Import ${r.name}`} title="Copy into this document's library" onClick={() => onImport([r.id])}>
              Import
            </button>
            {onRemove && (
              <button type="button" className={styles.rowBtn} aria-label={`Remove ${r.name} from ${title}`} onClick={() => onRemove(r.id)}>
                ×
              </button>
            )}
          </div>
        );
      })}
    </section>
  );
}
