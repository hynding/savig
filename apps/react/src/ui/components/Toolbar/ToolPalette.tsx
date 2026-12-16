import { commandShortcutLabel } from '@savig/ui-core';
import { useEditor } from '../../store/store';
import type { ToolMode } from '../../store/store';
import { isMac } from '../../platform';
import { Icon, type IconName } from './ToolbarIcons';
import styles from './ToolPalette.module.css';

const TOOLS: { id: ToolMode; icon: IconName; label: string }[] = [
  { id: 'select', icon: 'select', label: 'Select' },
  { id: 'lasso', icon: 'lasso', label: 'Lasso' },
  { id: 'pen', icon: 'pen', label: 'Pen' },
  { id: 'node', icon: 'node', label: 'Node' },
  { id: 'scissors', icon: 'scissors', label: 'Scissors' },
  { id: 'rect', icon: 'rect', label: 'Rectangle' },
  { id: 'ellipse', icon: 'ellipse', label: 'Ellipse' },
  { id: 'polygon', icon: 'polygon', label: 'Polygon' },
  { id: 'star', icon: 'star', label: 'Star' },
  { id: 'line', icon: 'line', label: 'Line' },
  { id: 'pencil', icon: 'pencil', label: 'Pencil' },
  { id: 'brush', icon: 'brush', label: 'Brush' },
  { id: 'spray', icon: 'spray', label: 'Spray Brush' },
  { id: 'text', icon: 'text', label: 'Text' },
  { id: 'eyedropper', icon: 'eyedropper', label: 'Eyedropper' },
  { id: 'bucket', icon: 'bucket', label: 'Paint Bucket' },
  { id: 'inkBottle', icon: 'inkBottle', label: 'Ink Bottle' },
  { id: 'eraser', icon: 'eraser', label: 'Eraser' },
  { id: 'width', icon: 'width', label: 'Width' },
  { id: 'motion', icon: 'motion', label: 'Motion Path' },
  { id: 'rotate3d', icon: 'rotate3d', label: '3D Rotation' },
  { id: 'bone', icon: 'bone', label: 'Bone' },
  { id: 'camera', icon: 'camera', label: 'Camera' },
];

/** Hover tooltip text: "Rectangle (R)" when the tool has a shortcut, else "Rectangle". The shortcut
 *  is only in the title — aria-label stays the plain name (accessible name; keeps selectors stable). */
function tooltip(commandId: string, label: string): string {
  const key = commandShortcutLabel(commandId, isMac, useEditor.getState());
  return key ? `${label} (${key})` : label;
}

export function ToolPalette() {
  const activeTool = useEditor((s) => s.activeTool);
  const setActiveTool = useEditor((s) => s.setActiveTool);
  return (
    <div className={styles.bar} role="group" aria-label="Tools">
      {TOOLS.map((t) => (
        <button
          key={t.id}
          className={styles.btn}
          aria-label={t.label}
          title={tooltip(`tool.${t.id}`, t.label)}
          aria-pressed={activeTool === t.id}
          onClick={() => setActiveTool(t.id)}
        >
          <Icon name={t.icon} />
        </button>
      ))}
    </div>
  );
}
