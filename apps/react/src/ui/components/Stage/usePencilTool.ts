import { useRef, type RefObject } from 'react';
import { makePencilToolController, type PencilToolController } from '@savig/ui-core';
import type { Point } from '@savig/interaction';
import { useEditor } from '../../store/store';

type ToLocal = (clientX: number, clientY: number) => Point | null;

/** Pencil (roadmap 16). Thin React adapter over `makePencilToolController`: it paints the raw
 *  in-progress line into the Stage's shared freehand preview path (the brush's), and the store
 *  cleans the line up in the chosen mode on release. */
export function usePencilTool(previewRef: RefObject<SVGPathElement | null>) {
  const ref = useRef<PencilToolController>();
  if (!ref.current) ref.current = makePencilToolController(useEditor);
  const ctrl = ref.current;

  return {
    begin: (start: Point) => ctrl.begin(start),
    move: (e: PointerEvent, toLocal: ToLocal): boolean => {
      const r = ctrl.move(() => toLocal(e.clientX, e.clientY));
      if (r.d !== null) {
        const el = previewRef.current;
        if (el) {
          el.setAttribute('d', r.d);
          el.setAttribute('visibility', 'visible');
        }
      }
      return r.consumed;
    },
    end: (): boolean => {
      const r = ctrl.end();
      if (r.consumed && previewRef.current) previewRef.current.setAttribute('visibility', 'hidden');
      return r.consumed;
    },
  };
}
