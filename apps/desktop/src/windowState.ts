// Remembered window size and position (Roadmap 14 slice 5). Pure helpers so the "is it still on
// a screen" rule is unit-tested without Electron.

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface WindowState extends Rect {
  maximized: boolean;
}

export const DEFAULT_SIZE = { width: 1440, height: 900 };
export const MIN_SIZE = { width: 1024, height: 640 };

export function parseWindowState(json: string): WindowState | null {
  try {
    const v = JSON.parse(json) as Record<string, unknown>;
    const n = (k: string) => (typeof v[k] === 'number' && Number.isFinite(v[k]) ? (v[k] as number) : NaN);
    const state = { x: n('x'), y: n('y'), width: n('width'), height: n('height'), maximized: v.maximized === true };
    return [state.x, state.y, state.width, state.height].every(Number.isFinite) ? state : null;
  } catch {
    return null;
  }
}

/** The saved bounds when enough of the window's title bar is on one of the displays' work areas
 *  (a monitor may have been unplugged), clamped to the minimum size; otherwise null (centre a
 *  default window). */
export function restorableBounds(saved: WindowState | null, workAreas: Rect[]): Rect | null {
  if (!saved) return null;
  const width = Math.max(MIN_SIZE.width, Math.round(saved.width));
  const height = Math.max(MIN_SIZE.height, Math.round(saved.height));
  const titleBar = { x: saved.x, y: saved.y, width, height: 40 };
  // No usable display geometry reported (headless or a display still waking up): trust the save.
  const usable = workAreas.filter((a) => a.width >= 200 && a.height >= 200);
  if (usable.length === 0) return { x: Math.round(saved.x), y: Math.round(saved.y), width, height };
  const visible = usable.some((a) => overlap(titleBar, a) >= Math.min(200, width) * 40 * 0.5);
  return visible ? { x: Math.round(saved.x), y: Math.round(saved.y), width, height } : null;
}

function overlap(a: Rect, b: Rect): number {
  const w = Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x);
  const h = Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y);
  return w > 0 && h > 0 ? w * h : 0;
}
