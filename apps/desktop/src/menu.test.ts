import { describe, expect, it, vi } from 'vitest';
import type { MenuItemConstructorOptions } from 'electron';
import { buildMenuTemplate, sanitizeSections } from './menu';

const sections = [
  { title: 'File', items: [{ id: 'file.new', label: 'New project', enabled: true }, { id: 'file.open', label: 'Open project…', enabled: true }, { id: 'file.save', label: 'Save project', accelerator: 'CmdOrCtrl+S', enabled: true }] },
  { title: 'Edit', items: [{ id: 'edit.undo', label: 'Undo', accelerator: 'CmdOrCtrl+Z', enabled: false }, null, { id: 'edit.copyObject', label: 'Copy', enabled: true }] },
];

const ctx = (isMac: boolean, recentFiles: string[] = []) => ({
  isMac,
  appName: 'Savig',
  sections,
  recentFiles,
  runCommand: vi.fn(),
  openRecent: vi.fn(),
  clearRecent: vi.fn(),
});

const sub = (item: MenuItemConstructorOptions) => item.submenu as MenuItemConstructorOptions[];

describe('buildMenuTemplate', () => {
  it('merges the page Window section (workspaces) into the system Window menu', () => {
    const c = { ...ctx(true), sections: [...sections, { title: 'Window', items: [{ id: 'window.workspace', label: 'Workspace…', enabled: true }] }] };
    const t = buildMenuTemplate(c);
    expect(t.map((m) => m.label ?? m.role)).toEqual(['Savig', 'File', 'Edit', 'Window', 'help']);
    const items = sub(t[3]);
    expect(items.map((i) => i.label ?? i.role ?? i.type)).toEqual(['Workspace…', 'separator', 'minimize', 'zoom', 'separator', 'front']);
    (items[0].click as () => void)();
    expect(c.runCommand).toHaveBeenCalledWith('window.workspace');
  });

  it('wraps the page menus with the macOS app, Window and Help menus', () => {
    const t = buildMenuTemplate(ctx(true));
    expect(t.map((m) => m.label ?? m.role)).toEqual(['Savig', 'File', 'Edit', 'windowMenu', 'help']);
    expect(sub(t[1]).some((i) => i.role === 'quit')).toBe(false); // Quit lives in the app menu on mac
  });

  it('puts Open Recent after Open and Close/Quit at the end of File on Windows', () => {
    const c = ctx(false, ['/docs/A.savig']);
    const file = sub(buildMenuTemplate(c)[0]);
    expect(file.map((i) => i.label ?? i.role ?? i.type)).toEqual(['New project', 'Open project…', 'Open Recent', 'Save project', 'separator', 'close', 'quit']);
    const recent = sub(file[2]);
    expect(recent[0].label).toBe('A.savig');
    (recent[0].click as () => void)();
    expect(c.openRecent).toHaveBeenCalledWith('/docs/A.savig');
  });

  it('keeps accelerators, enabled state and separators, and clicks run the command', () => {
    const c = ctx(false);
    const edit = sub(buildMenuTemplate(c)[1]);
    expect(edit[0]).toMatchObject({ label: 'Undo', accelerator: 'CmdOrCtrl+Z', enabled: false });
    expect(edit[1]).toEqual({ type: 'separator' });
    (edit[2].click as () => void)();
    expect(c.runCommand).toHaveBeenCalledWith('edit.copyObject');
  });
});

describe('sanitizeSections', () => {
  it('drops malformed items and bad accelerators', () => {
    const out = sanitizeSections([
      { title: 'File', items: [{ id: 'a', label: 'A', accelerator: 'CmdOrCtrl+S', enabled: true }, { id: 5 }, null, { id: 'b', label: 'B', accelerator: 'rm -rf /' }] },
      'junk',
      { title: 3, items: [] },
    ]);
    expect(out).toEqual([{ title: 'File', items: [{ id: 'a', label: 'A', accelerator: 'CmdOrCtrl+S', enabled: true }, null, { id: 'b', label: 'B', enabled: true }] }]);
    expect(sanitizeSections('nope')).toEqual([]);
  });
});
