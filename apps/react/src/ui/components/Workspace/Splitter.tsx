import { useRef } from 'react';
import { DEFAULT_WORKSPACE, WORKSPACE_LIMITS } from '@savig/editor-state';
import { useEditor } from '../../store/store';
import styles from './Workspace.module.css';

type Key = 'leftWidth' | 'rightWidth' | 'timelineHeight';
const LABELS: Record<Key, string> = { leftWidth: 'Resize left panels', rightWidth: 'Resize right panels', timelineHeight: 'Resize Timeline' };

/** A drag handle on one edge of the Stage (roadmap 20 workspaces): drag, or arrow keys, to size the
 *  column or Timeline on that side; double-click puts it back. */
export function Splitter({ edge }: { edge: 'left' | 'right' | 'bottom' }) {
  const key: Key = edge === 'left' ? 'leftWidth' : edge === 'right' ? 'rightWidth' : 'timelineHeight';
  const value = useEditor((s) => s.workspace[key]);
  const start = useRef<{ pos: number; size: number } | null>(null);
  const sign = edge === 'left' ? 1 : -1; // dragging right grows the left column, shrinks the right one / dragging down shrinks the Timeline
  const set = (px: number) => useEditor.getState().resizeWorkspace(key, px);
  const vertical = edge !== 'bottom';
  return (
    <div
      role="separator"
      aria-label={LABELS[key]}
      aria-orientation={vertical ? 'vertical' : 'horizontal'}
      aria-valuenow={value}
      aria-valuemin={WORKSPACE_LIMITS[key][0]}
      aria-valuemax={WORKSPACE_LIMITS[key][1]}
      tabIndex={0}
      className={`${styles.splitter} ${styles[edge]}`}
      onPointerDown={(e) => {
        e.preventDefault();
        (e.target as Element).setPointerCapture?.(e.pointerId);
        start.current = { pos: vertical ? e.clientX : e.clientY, size: value };
      }}
      onPointerMove={(e) => {
        if (!start.current) return;
        const d = (vertical ? e.clientX : e.clientY) - start.current.pos;
        set(start.current.size + sign * d);
      }}
      onPointerUp={() => {
        start.current = null;
      }}
      onDoubleClick={() => set(DEFAULT_WORKSPACE[key])}
      onKeyDown={(e) => {
        const grow = vertical ? (e.key === 'ArrowRight' ? sign : e.key === 'ArrowLeft' ? -sign : 0) : e.key === 'ArrowUp' ? 1 : e.key === 'ArrowDown' ? -1 : 0;
        if (!grow) return;
        e.preventDefault();
        e.stopPropagation();
        set(value + grow * (e.shiftKey ? 50 : 10));
      }}
    />
  );
}
