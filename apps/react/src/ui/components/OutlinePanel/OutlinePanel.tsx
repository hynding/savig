// Outline panel (roadmap 17 slice 6): a Movie Explorer-style tree of the whole document. Scenes,
// their objects, groups and what each symbol instance draws. Click a row to go there (switching
// scene and entering symbols), double-click a name to rename it, filter by text or by kind.
// Collapsed by default; the header (or View > Toggle Outline panel) opens it.
import { useMemo, useRef, useState } from 'react';
import { store } from '@savig/editor-state';
import { outlineIntents, outlineViewModel, type OutlineRowVM } from '@savig/ui-core';
import { useEditorVM } from '../../store/store';
import styles from './OutlinePanel.module.css';

const ICON: Record<OutlineRowVM['kind'], string> = {
  scene: '🎬', group: '▣', frames: '▤', bone: '🦴', symbol: '◆', button: '◉', text: 'T', shape: '■', image: '🖼', svg: '◇', other: '·',
};

export function OutlinePanel() {
  const vm = useEditorVM(outlineViewModel);
  const intents = useMemo(() => outlineIntents(store), []);
  const [collapsed, setCollapsed] = useState<Set<string>>(() => new Set());
  const [editing, setEditing] = useState<string | null>(null);
  const [draft, setDraft] = useState('');
  // The double-click's first click goes to the object, which can move focus (entering a symbol
  // re-renders the Stage); a blur right after opening the field puts focus back instead of ending.
  const openedAt = useRef(0);

  // Hide rows under a collapsed row (ignored while filtering, which shows every match).
  const visible: OutlineRowVM[] = [];
  let skipBelow = -1;
  for (const r of vm.rows) {
    if (skipBelow >= 0 && r.depth > skipBelow) continue;
    skipBelow = -1;
    visible.push(r);
    if (vm.filter === '' && collapsed.has(r.key) && r.hasChildren) skipBelow = r.depth;
  }
  const toggle = (key: string) =>
    setCollapsed((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  const startRename = (row: OutlineRowVM) => {
    if (!row.renamable) return;
    openedAt.current = Date.now();
    setDraft(row.name);
    setEditing(row.key);
  };
  const commitRename = (row: OutlineRowVM) => {
    intents.rename(row, draft);
    setEditing(null);
  };

  return (
    <div className={styles.panel} aria-label="Outline" data-testid="outline-panel">
      <button type="button" className={styles.toggle} aria-expanded={vm.open} data-testid="outline-toggle" onClick={intents.toggleOpen} title={vm.open ? 'Hide the Outline' : 'Show the Outline: every scene, object and symbol'}>
        <span className={styles.chevron} aria-hidden>{vm.open ? '▾' : '▸'}</span>
        Outline
        {vm.open && <span className={styles.count}>{vm.count}</span>}
      </button>
      {vm.open && (
        <>
          <div className={styles.tools}>
            <input className={styles.filter} type="search" aria-label="Filter outline" placeholder="Filter by name or text" value={vm.filter} onChange={(e) => intents.setFilter(e.target.value)} />
          </div>
          <div className={styles.kinds} role="group" aria-label="Show in outline">
            {vm.categories.map((c) => (
              <button key={c.id} type="button" aria-pressed={c.shown} className={c.shown ? styles.kindOn : styles.kindOff} onClick={() => intents.toggleCategory(c.id)}>
                {c.label}
              </button>
            ))}
          </div>
          <ul className={styles.tree} role="tree" aria-label="Document outline">
            {visible.map((r) => (
              <li
                key={r.key}
                role="treeitem"
                aria-level={r.depth + 1}
                aria-selected={r.selected}
                aria-expanded={r.hasChildren ? !(vm.filter === '' && collapsed.has(r.key)) : undefined}
                className={`${styles.row} ${r.selected ? styles.selected : ''} ${r.match ? styles.match : ''} ${r.hidden ? styles.hiddenObj : ''}`}
                style={{ paddingLeft: 4 + r.depth * 12 }}
                data-testid={`outline-row-${r.key}`}
              >
                <button type="button" className={styles.twisty} aria-label={collapsed.has(r.key) ? `Expand ${r.name}` : `Collapse ${r.name}`} onClick={() => toggle(r.key)} style={{ visibility: r.hasChildren && vm.filter === '' ? 'visible' : 'hidden' }}>
                  {collapsed.has(r.key) ? '▸' : '▾'}
                </button>
                <span className={styles.icon} aria-hidden>{ICON[r.kind]}</span>
                {editing === r.key ? (
                  <input
                    className={styles.rename}
                    aria-label={`New name for ${r.name}`}
                    autoFocus
                    value={draft}
                    onChange={(e) => setDraft(e.target.value)}
                    onBlur={(e) => {
                      if (Date.now() - openedAt.current < 400) {
                        const el = e.currentTarget;
                        setTimeout(() => el.focus(), 0);
                        return;
                      }
                      commitRename(r);
                    }}
                    onKeyDown={(e) => {
                      e.stopPropagation();
                      if (e.key === 'Enter') commitRename(r);
                      else if (e.key === 'Escape') setEditing(null);
                    }}
                  />
                ) : (
                  <button
                    type="button"
                    className={styles.name}
                    title={r.renamable ? `${r.kind}${r.detail ? `: ${r.detail}` : ''}. Double-click to rename` : r.detail}
                    onClick={() => intents.go(r)}
                    onDoubleClick={() => startRename(r)}
                    onKeyDown={(e) => {
                      if (e.key === 'F2') {
                        e.preventDefault();
                        e.stopPropagation();
                        startRename(r);
                      }
                    }}
                  >
                    {r.name}
                    {r.detail && <span className={styles.detail}>{r.detail}</span>}
                    {r.locked && <span className={styles.flag} aria-label="locked">🔒</span>}
                  </button>
                )}
                {r.renamable && editing !== r.key && (
                  <button type="button" className={styles.renameBtn} aria-label={`Rename ${r.name} in outline`} title="Rename (F2)" onClick={() => startRename(r)}>
                    ✎
                  </button>
                )}
              </li>
            ))}
          </ul>
          {vm.truncated && <div className={styles.more}>Showing the first {vm.count} items</div>}
        </>
      )}
    </div>
  );
}
