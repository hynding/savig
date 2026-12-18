// Native menu template (Roadmap 14 slice 5). The page sends its registry-derived menus as plain
// data (ui-core nativeMenuVM); this wraps them with the platform's standard menus. Type-only
// Electron import, so the template logic is unit-tested in Node.
import path from 'node:path';
import type { MenuItemConstructorOptions } from 'electron';
import type { DesktopMenuSection } from '../../../packages/services/src/platform/desktopBridge';

export interface MenuContext {
  isMac: boolean;
  appName: string;
  sections: DesktopMenuSection[];
  recentFiles: string[];
  runCommand(id: string): void;
  openRecent(filePath: string): void;
  clearRecent(): void;
  /** Help > Allow AI Agent Connections (roadmap 15 slice 8). */
  agentBridge?: { enabled: boolean; toggle(): void };
}

const MAX_SECTIONS = 12;
const MAX_ITEMS = 200;

/** Keeps only well-formed menu data from the page. */
export function sanitizeSections(input: unknown): DesktopMenuSection[] {
  if (!Array.isArray(input)) return [];
  const text = (v: unknown, max: number) => (typeof v === 'string' ? v.slice(0, max) : '');
  return input.slice(0, MAX_SECTIONS).flatMap((raw): DesktopMenuSection[] => {
    if (!raw || typeof raw !== 'object') return [];
    const { title, items } = raw as { title?: unknown; items?: unknown };
    if (typeof title !== 'string' || !Array.isArray(items)) return [];
    const clean = items.slice(0, MAX_ITEMS).map((it) => {
      if (it === null) return null;
      if (!it || typeof it !== 'object') return undefined;
      const { id, label, accelerator, enabled } = it as Record<string, unknown>;
      if (typeof id !== 'string' || typeof label !== 'string') return undefined;
      return {
        id: id.slice(0, 100),
        label: label.slice(0, 120),
        ...(typeof accelerator === 'string' && /^[\w+\][=,./;'`-]{1,40}$/.test(accelerator) ? { accelerator } : {}),
        enabled: enabled !== false,
      };
    });
    return [{ title: text(title, 40), items: clean.filter((i) => i !== undefined) }];
  });
}

export function buildMenuTemplate(ctx: MenuContext): MenuItemConstructorOptions[] {
  const fromPage = (section: DesktopMenuSection): MenuItemConstructorOptions[] =>
    section.items.map((item) =>
      item === null
        ? { type: 'separator' as const }
        : {
            label: item.label,
            enabled: item.enabled,
            ...(item.accelerator ? { accelerator: item.accelerator } : {}),
            click: () => ctx.runCommand(item.id),
          },
    );

  const recent: MenuItemConstructorOptions = {
    label: 'Open Recent',
    submenu: [
      ...ctx.recentFiles.map((p) => ({ label: path.basename(p), sublabel: path.dirname(p), click: () => ctx.openRecent(p) })),
      ...(ctx.recentFiles.length ? [{ type: 'separator' as const }] : []),
      { label: 'Clear Menu', enabled: ctx.recentFiles.length > 0, click: () => ctx.clearRecent() },
    ],
  };

  // The page's Window section (workspaces, roadmap 20) joins the system Window menu.
  const windowSection = ctx.sections.find((section) => section.title === 'Window');
  const pageMenus = ctx.sections.filter((section) => section !== windowSection).map((section): MenuItemConstructorOptions => {
    const items = fromPage(section);
    if (section.title === 'File') {
      // Open Recent sits after the page's Open item; Close / Quit close the menu.
      const openIndex = section.items.findIndex((i) => i?.id === 'file.open');
      items.splice(openIndex >= 0 ? openIndex + 1 : items.length, 0, recent);
      items.push({ type: 'separator' }, { role: 'close' });
      if (!ctx.isMac) items.push({ role: 'quit' });
    }
    return { label: section.title, submenu: items };
  });

  return [
    ...(ctx.isMac ? [{ label: ctx.appName, role: 'appMenu' as const }] : []),
    ...pageMenus,
    windowSection
      ? { label: 'Window', submenu: [...fromPage(windowSection), { type: 'separator' }, { role: 'minimize' }, { role: 'zoom' }, ...(ctx.isMac ? [{ type: 'separator' as const }, { role: 'front' as const }] : [])] }
      : { role: 'windowMenu' },
    {
      role: 'help',
      submenu: [
        { label: 'Keyboard Shortcuts', click: () => ctx.runCommand('view.shortcuts') },
        { label: 'Command Palette', click: () => ctx.runCommand('view.commandPalette') },
        { label: 'About Savig', click: () => ctx.runCommand('help.about') },
        ...(ctx.agentBridge
          ? [
              { type: 'separator' as const },
              {
                label: 'Allow AI Agent Connections',
                type: 'checkbox' as const,
                checked: ctx.agentBridge.enabled,
                toolTip: 'Lets an AI agent on this computer (the Savig MCP server) edit the open document',
                click: () => ctx.agentBridge!.toggle(),
              },
            ]
          : []),
        { type: 'separator' },
        { role: 'toggleDevTools' },
      ],
    },
  ];
}
