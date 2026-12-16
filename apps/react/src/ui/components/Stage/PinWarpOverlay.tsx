import { useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { pathToD, pinAt, warpedPath, type Box, type PathData, type PathPoint, type SceneObject } from '@savig/engine';

/** Asset Warp pins (roadmap 18, spec 2026-12-16-asset-warp-design), drawn in the selected
 *  drawing's own coordinates (the group carries its transform). Click the drawing to add a pin,
 *  drag a pin to bend it (the dashed preview follows; letting go commits one undo step), and
 *  double-click a pin to remove it. */
export function PinWarpOverlay({
  obj,
  path,
  box,
  transform,
  time,
  zoom,
  handleSize,
  onAdd,
  onMove,
  onRemove,
}: {
  obj: SceneObject;
  path: PathData;
  box: Box;
  transform: string;
  time: number;
  zoom: number;
  handleSize: number;
  onAdd: (p: PathPoint) => void;
  onMove: (pinId: string, p: PathPoint) => void;
  onRemove: (pinId: string) => void;
}) {
  const groupRef = useRef<SVGGElement | null>(null);
  const [drag, setDrag] = useState<{ id: string; at: PathPoint; moved: boolean } | null>(null);
  const pins = obj.pinWarp?.pins ?? [];
  const toLocal = (e: ReactPointerEvent): PathPoint | null => {
    const g = groupRef.current;
    const ctm = g?.getScreenCTM();
    const svg = g?.ownerSVGElement;
    if (!g || !ctm || !svg) return null;
    const p = svg.createSVGPoint();
    p.x = e.clientX;
    p.y = e.clientY;
    const q = p.matrixTransform(ctm.inverse());
    return { x: q.x, y: q.y };
  };
  const preview = (() => {
    if (!drag?.moved) return null;
    const moved: SceneObject = {
      ...obj,
      pinWarp: { pins: pins.map((p) => (p.id === drag.id ? { id: p.id, rest: p.rest, at: drag.at } : { id: p.id, rest: p.rest, at: pinAt(p, time) })) },
    };
    return pathToD(warpedPath(moved, path, time));
  })();
  const stroke = 1 / zoom;
  const pad = 8 / zoom;
  return (
    <g ref={groupRef} transform={transform} data-testid="warp-pins">
      {/* Clicks on the drawing's box add a pin there. */}
      <rect
        data-testid="warp-pin-area"
        x={box.x - pad}
        y={box.y - pad}
        width={box.width + 2 * pad}
        height={box.height + 2 * pad}
        fill="transparent"
        stroke="var(--color-accent)"
        strokeWidth={stroke}
        strokeOpacity={0.35}
        strokeDasharray={`${3 / zoom} ${3 / zoom}`}
        vectorEffect="non-scaling-stroke"
        style={{ cursor: 'crosshair' }}
        onPointerDown={(e) => {
          if (e.button !== 0) return;
          e.stopPropagation();
          const q = toLocal(e);
          if (q) onAdd(q);
        }}
      />
      {preview && <path d={preview} fill="none" stroke="var(--color-accent)" strokeWidth={stroke} strokeDasharray={`${4 / zoom} ${3 / zoom}`} pointerEvents="none" data-testid="warp-pin-preview" vectorEffect="non-scaling-stroke" />}
      {pins.map((pin) => {
        const at = drag?.id === pin.id ? drag.at : pinAt(pin, time);
        return (
          <circle
            key={pin.id}
            data-testid={`warp-pin-${pin.id}`}
            data-pin=""
            cx={at.x}
            cy={at.y}
            r={handleSize / 2}
            fill="#ffcc00"
            stroke="var(--color-panel)"
            strokeWidth={stroke}
            style={{ cursor: 'move' }}
            onDoubleClick={(e) => {
              e.stopPropagation();
              onRemove(pin.id);
            }}
            onPointerDown={(e) => {
              if (e.button !== 0) return;
              e.stopPropagation();
              (e.target as Element).setPointerCapture?.(e.pointerId);
              setDrag({ id: pin.id, at, moved: false });
            }}
            onPointerMove={(e) => {
              if (drag?.id !== pin.id) return;
              const q = toLocal(e);
              if (q) setDrag({ id: pin.id, at: q, moved: true });
            }}
            onPointerUp={(e) => {
              if (drag?.id !== pin.id) return;
              e.stopPropagation();
              const d = drag;
              setDrag(null);
              if (d.moved) onMove(pin.id, d.at);
            }}
          />
        );
      })}
    </g>
  );
}
