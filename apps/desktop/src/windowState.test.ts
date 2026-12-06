import { describe, expect, it } from 'vitest';
import { parseWindowState, restorableBounds } from './windowState';

const screen = { x: 0, y: 0, width: 1920, height: 1080 };

describe('window state', () => {
  it('parses saved state defensively', () => {
    expect(parseWindowState('{"x":10,"y":20,"width":1200,"height":800,"maximized":true}')).toEqual({ x: 10, y: 20, width: 1200, height: 800, maximized: true });
    expect(parseWindowState('{"x":"a"}')).toBeNull();
    expect(parseWindowState('nope')).toBeNull();
  });

  it('restores bounds that are on a screen, clamped to the minimum size', () => {
    expect(restorableBounds({ x: 100, y: 100, width: 800, height: 500, maximized: false }, [screen])).toEqual({ x: 100, y: 100, width: 1024, height: 640 });
  });

  it('drops bounds left on a display that is gone', () => {
    expect(restorableBounds({ x: 3000, y: 100, width: 1200, height: 800, maximized: false }, [screen])).toBeNull();
    expect(restorableBounds(null, [screen])).toBeNull();
  });

  it('trusts the save when no usable display geometry is reported', () => {
    expect(restorableBounds({ x: 40, y: 30, width: 1300, height: 820, maximized: false }, [{ x: 0, y: 0, width: 1, height: 1 }])).toEqual({ x: 40, y: 30, width: 1300, height: 820 });
  });
});
