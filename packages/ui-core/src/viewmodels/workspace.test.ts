import { describe, expect, it } from 'vitest';
import { DEFAULT_WORKSPACE, movePanel, togglePanel } from '@savig/editor-state';
import { workspaceDialogViewModel } from './workspace';
import { COMMANDS } from '../commands/registry';

describe('workspace dialog view model', () => {
  it('lists every panel in column order with move limits', () => {
    const vm = workspaceDialogViewModel(DEFAULT_WORKSPACE);
    expect(vm.rows.map((r) => r.id)).toEqual(['library', 'swatches', 'layers', 'outline', 'history', 'inspector', 'timeline']);
    expect(vm.rows[0]).toMatchObject({ title: 'Library', column: 'left', canMoveUp: false, canMoveDown: true });
    expect(vm.rows.at(-1)).toMatchObject({ column: null, visible: true });
    expect(vm.isDefault).toBe(true);
    const moved = workspaceDialogViewModel(togglePanel(movePanel(DEFAULT_WORKSPACE, 'layers', 'right', 0), 'timeline'));
    expect(moved.rows.find((r) => r.id === 'layers')).toMatchObject({ column: 'right', canMoveUp: false, canMoveDown: true });
    expect(moved.rows.at(-1)!.visible).toBe(false);
  });

  it('registers Window commands for every panel, the dialog and reset', () => {
    const ids = COMMANDS.filter((c) => c.category === 'Window').map((c) => c.id);
    expect(ids).toEqual(['window.panel.library', 'window.panel.swatches', 'window.panel.layers', 'window.panel.outline', 'window.panel.history', 'window.panel.inspector', 'window.panel.timeline', 'window.workspace', 'window.resetWorkspace']);
  });
});
