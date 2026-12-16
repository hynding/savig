import { documentTabsVM } from '@savig/ui-core';
import { useEditorVM, useEditor } from '../../store/store';
import { requestCloseTab } from '../../confirmReplace';
import styles from './DocumentTabs.module.css';

/** Document tabs (roadmap 18): one tab per open document above the Stage. Shown once a second
 *  document is open (New tab / Open in new tab), so a single document keeps the familiar layout. */
export function DocumentTabs() {
  const tabs = useEditorVM(documentTabsVM);
  const switchTab = useEditor((s) => s.switchDocumentTab);
  const newTab = useEditor((s) => s.newDocumentTab);
  if (tabs.length < 2) return null;
  return (
    <div className={styles.strip} role="tablist" aria-label="Open documents">
      {tabs.map((t) => (
        <div key={t.id} className={`${styles.tab} ${t.active ? styles.active : ''}`} data-testid={`document-tab-${t.id}`}>
          <button
            type="button"
            role="tab"
            aria-selected={t.active}
            className={styles.name}
            title={t.dirty ? `${t.name} (unsaved changes)` : t.name}
            onClick={() => switchTab(t.id)}
            onAuxClick={(e) => e.button === 1 && void requestCloseTab(t.id)}
          >
            {t.name}
            {t.dirty && <span className={styles.dot} aria-label="unsaved changes"> •</span>}
          </button>
          <button type="button" className={styles.close} aria-label={`Close tab ${t.name}`} onClick={() => void requestCloseTab(t.id)}>×</button>
        </div>
      ))}
      <button type="button" className={styles.add} aria-label="New document tab" title="New tab" onClick={newTab}>+</button>
    </div>
  );
}
