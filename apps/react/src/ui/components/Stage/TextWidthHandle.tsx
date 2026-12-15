// Rich text (roadmap 17 slice 2): the wrap-width handle at a selected text's top-right corner.
// Drag it to give the text a wrap box (or resize it); double-click it to go back to auto width.
// Self-contained pointer capture: one commit when the drag ends.
import { useState } from 'react';
import type { LocalRect, TextAsset } from '@savig/engine';
import { useEditor } from '../../store/store';

const SIZE = 9;

export function TextWidthHandle({ asset, bbox, transform, zoom }: { asset: TextAsset; bbox: LocalRect; transform: string; zoom: number }) {
  const [drag, setDrag] = useState<{ left: number; width: number } | null>(null);
  const left = asset.width !== undefined ? 0 : bbox.x;
  const right = drag ? drag.left + drag.width : bbox.x + bbox.width;
  const size = SIZE / zoom;
  const local = (el: SVGElement, clientX: number, clientY: number) => {
    const g = el.parentNode as SVGGraphicsElement;
    const m = g.getScreenCTM();
    if (!m) return null;
    const p = new DOMPoint(clientX, clientY).matrixTransform(m.inverse());
    return { x: p.x, y: p.y };
  };
  return (
    <g transform={transform} data-testid="text-width-handles">
      {drag && <line x1={right} y1={bbox.y} x2={right} y2={bbox.y + bbox.height} stroke="var(--color-accent)" strokeDasharray={`${4 / zoom}`} strokeWidth={1 / zoom} />}
      <rect
        data-testid="text-width-handle"
        aria-label={asset.width !== undefined ? 'Wrap width (double-click for auto width)' : 'Drag to wrap text'}
        x={right + 4 / zoom}
        y={bbox.y - size / 2}
        width={size}
        height={size}
        rx={asset.width !== undefined ? 0 : size / 2}
        fill="var(--color-panel)"
        stroke="var(--color-accent)"
        strokeWidth={1.5 / zoom}
        style={{ cursor: 'ew-resize' }}
        onPointerDown={(e) => {
          e.stopPropagation();
          e.currentTarget.setPointerCapture(e.pointerId);
          setDrag({ left, width: bbox.x + bbox.width - left });
        }}
        onPointerMove={(e) => {
          if (!drag) return;
          const p = local(e.currentTarget, e.clientX, e.clientY);
          if (p) setDrag({ left: drag.left, width: Math.max(asset.fontSize, p.x - 4 / zoom - drag.left) });
        }}
        onPointerUp={() => {
          if (!drag) return;
          setDrag(null);
          useEditor.getState().setTextAssetFields({ width: Math.round(drag.width) });
        }}
        onDoubleClick={(e) => {
          e.stopPropagation();
          useEditor.getState().setTextAssetFields({ width: undefined, ...(asset.align === 'justify' ? { align: undefined } : {}) });
        }}
      />
    </g>
  );
}
