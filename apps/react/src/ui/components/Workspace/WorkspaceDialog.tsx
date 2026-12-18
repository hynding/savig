import { useMemo, useState } from 'react';
import { parseWorkspaceLayoutValue, workspaceDialogViewModel } from '@savig/ui-core';
import type { SidePanelId, WorkspaceColumn } from '@savig/editor-state';
import { useEditor } from '../../store/store';
import styles from '../AboutDialog/AboutDialog.module.css';
import own from './Workspace.module.css';

/** Workspace (roadmap 20): show or hide each panel, put side panels in the left or right column
 *  and order them. Changes apply at once and are kept in this browser. */
export function WorkspaceDialog({ onClose }: { onClose: () => void }) {
  const layout = useEditor((s) => s.workspace);
  const saved = useEditor((s) => s.savedWorkspaces);
  const vm = useMemo(() => workspaceDialogViewModel(layout, saved), [layout, saved]);
  const st = () => useEditor.getState();
  const [name, setName] = useState('');
  const applyLayout = (value: string) => {
    const v = parseWorkspaceLayoutValue(value);
    if (v?.kind === 'preset') st().applyWorkspacePreset(v.key);
    else if (v?.kind === 'saved') st().applySavedWorkspace(v.key);
  };
  const save = () => {
    if (!name.trim()) return;
    st().saveWorkspaceAs(name);
    setName('');
  };
  return (
    <div className={styles.backdrop} onClick={onClose} onKeyDown={(e) => e.key === 'Escape' && onClose()}>
      <div className={styles.sheet} role="dialog" aria-modal="true" aria-label="Workspace" onClick={(e) => e.stopPropagation()}>
        <div className={styles.header}>
          <h2 className={styles.h2}>Workspace</h2>
          <button type="button" className={styles.close} aria-label="Close" onClick={onClose}>×</button>
        </div>
        <div className={own.layoutRow}>
          <label>
            Layout{' '}
            <select aria-label="Layout" value={vm.current} onChange={(e) => applyLayout(e.target.value)}>
              {vm.current === '' && <option value="">Custom</option>}
              <optgroup label="Presets">
                {vm.layouts.filter((l) => l.kind === 'preset').map((l) => (
                  <option key={l.value} value={l.value} title={l.description}>{l.label}</option>
                ))}
              </optgroup>
              {vm.saved.length > 0 && (
                <optgroup label="Saved">
                  {vm.layouts.filter((l) => l.kind === 'saved').map((l) => (
                    <option key={l.value} value={l.value}>{l.label}</option>
                  ))}
                </optgroup>
              )}
            </select>
          </label>
        </div>
        <table className={own.table}>
          <thead>
            <tr>
              <th>Panel</th>
              <th>Show</th>
              <th>Column</th>
              <th>Order</th>
            </tr>
          </thead>
          <tbody>
            {vm.rows.map((r) => (
              <tr key={r.id} data-testid={`workspace-row-${r.id}`}>
                <td>{r.title}</td>
                <td>
                  <input type="checkbox" aria-label={`Show ${r.title}`} checked={r.visible} onChange={(e) => st().togglePanel(r.id, e.target.checked)} />
                </td>
                <td>
                  {r.column ? (
                    <select aria-label={`${r.title} column`} value={r.column} onChange={(e) => st().movePanel(r.id as SidePanelId, e.target.value as WorkspaceColumn)}>
                      <option value="left">Left</option>
                      <option value="right">Right</option>
                    </select>
                  ) : (
                    'Bottom'
                  )}
                </td>
                <td>
                  {r.column && (
                    <>
                      <button type="button" aria-label={`Move ${r.title} up`} disabled={!r.canMoveUp} onClick={() => st().nudgePanel(r.id as SidePanelId, -1)}>↑</button>
                      <button type="button" aria-label={`Move ${r.title} down`} disabled={!r.canMoveDown} onClick={() => st().nudgePanel(r.id as SidePanelId, 1)}>↓</button>
                    </>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className={own.hint}>Drag the edges of the Stage to resize the columns and the Timeline (double-click an edge to reset it).</p>
        <form
          className={own.layoutRow}
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            save();
          }}
        >
          <input type="text" aria-label="Workspace name" placeholder="Name this layout" maxLength={60} value={name} onChange={(e) => setName(e.target.value)} />
          <button type="submit" disabled={!name.trim()}>Save workspace</button>
        </form>
        {vm.saved.length > 0 && (
          <ul className={own.savedList} aria-label="Saved workspaces">
            {vm.saved.map((n) => (
              <li key={n}>
                <span>{n}</span>
                <button type="button" aria-label={`Delete workspace ${n}`} onClick={() => st().deleteSavedWorkspace(n)}>×</button>
              </li>
            ))}
          </ul>
        )}
        <div className={own.actions}>
          <button type="button" disabled={vm.isDefault} onClick={() => st().resetWorkspace()}>Reset workspace</button>
          <button type="button" onClick={onClose}>Done</button>
        </div>
      </div>
    </div>
  );
}
