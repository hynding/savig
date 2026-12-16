import type { PointerEvent as ReactPointerEvent, RefObject } from 'react';
import { snapToFrame } from '@savig/engine';
import { useEditor } from '../../store/store';

/** Screen pixels of drag per frame for the Time Scrub tool. */
export const SCRUB_PX_PER_FRAME = 4;

/** Rotate view and Time Scrub tools (roadmap 19, spec 2026-12-16-view-rotation-time-scrub-design).
 *  Both take over a Stage press before any object sees it: Rotate view turns the view about the
 *  artboard centre (Shift snaps to 15°, double-click resets); Time Scrub drags the playhead,
 *  one frame per few pixels. Neither edits the document. */
export function useViewTools(contentRef: RefObject<SVGGElement | null>, width: number, height: number) {
  const centre = (): { x: number; y: number } | null => {
    const g = contentRef.current;
    const ctm = typeof g?.getScreenCTM === 'function' ? g.getScreenCTM() : null;
    if (!ctm) return null;
    return { x: ctm.a * (width / 2) + ctm.c * (height / 2) + ctm.e, y: ctm.b * (width / 2) + ctm.d * (height / 2) + ctm.f };
  };

  return {
    /** True when the press was taken by a view tool. */
    onPointerDownCapture(e: ReactPointerEvent): boolean {
      const s = useEditor.getState();
      if (e.button !== 0 || (s.activeTool !== 'rotateView' && s.activeTool !== 'timeScrub')) return false;
      e.stopPropagation();
      e.preventDefault();
      let move: (ev: PointerEvent) => void;
      if (s.activeTool === 'rotateView') {
        const c = centre();
        if (!c) return true;
        const angle = (x: number, y: number) => (Math.atan2(y - c.y, x - c.x) * 180) / Math.PI;
        const a0 = angle(e.clientX, e.clientY);
        const r0 = s.viewRotation;
        move = (ev) => {
          let r = r0 + angle(ev.clientX, ev.clientY) - a0;
          if (ev.shiftKey) r = Math.round(r / 15) * 15;
          useEditor.getState().setViewRotation(r);
        };
      } else {
        const fps = s.history.present.meta.fps;
        const t0 = s.time;
        const x0 = e.clientX;
        move = (ev) => {
          const frames = Math.round((ev.clientX - x0) / SCRUB_PX_PER_FRAME);
          useEditor.getState().seek(Math.max(0, snapToFrame(t0 + frames / fps, fps)));
        };
      }
      const up = () => {
        window.removeEventListener('pointermove', move);
        window.removeEventListener('pointerup', up);
      };
      window.addEventListener('pointermove', move);
      window.addEventListener('pointerup', up);
      return true;
    },
  };
}
