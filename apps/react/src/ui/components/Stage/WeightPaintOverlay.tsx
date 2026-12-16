import { useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { paintWeightsDab, pathToD, skinnedPath, type PathData, type PathPoint, type SceneObject, type WeightPaintMode } from '@savig/engine';

/** Painted weights (roadmap 18, spec 2026-12-16-painted-weights-design). In the skinned drawing's
 *  own coordinates: every node is a dot coloured by the chosen bone's weight (blue 0 → red 1), a
 *  ring follows the pointer, and dragging paints into a working copy (the bent outline previews it);
 *  letting go commits the stroke as one undo step. */
export function WeightPaintOverlay({
  obj,
  objects,
  path,
  transform,
  time,
  zoom,
  boneIndex,
  radius,
  strength,
  mode,
  onCommit,
}: {
  obj: SceneObject;
  objects: SceneObject[];
  path: PathData;
  transform: string;
  time: number;
  zoom: number;
  boneIndex: number;
  radius: number;
  strength: number;
  mode: WeightPaintMode;
  onCommit: (weights: number[][]) => void;
}) {
  const groupRef = useRef<SVGGElement | null>(null);
  const [working, setWorking] = useState<number[][] | null>(null);
  const [cursor, setCursor] = useState<PathPoint | null>(null);
  const weights = working ?? obj.skin!.weights;
  const live: SceneObject = working ? { ...obj, skin: { ...obj.skin!, weights } } : obj;
  const bent = skinnedPath(objects, live, path, time);
  const nodes = bent.nodes.map((n) => n.anchor);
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
  const dab = (w: number[][], at: PathPoint) => paintWeightsDab(w, nodes, boneIndex, at, radius, strength, mode, path.closed);
  const heat = (v: number) => `hsl(${Math.round(240 * (1 - Math.min(1, Math.max(0, v))))} 90% 50%)`;
  const stroke = 1 / zoom;
  const big = 1e5;
  return (
    <g ref={groupRef} transform={transform} data-testid="weight-paint">
      <rect
        data-testid="weight-paint-area"
        x={-big}
        y={-big}
        width={2 * big}
        height={2 * big}
        fill="transparent"
        style={{ cursor: 'crosshair' }}
        onPointerDown={(e) => {
          if (e.button !== 0) return;
          e.stopPropagation();
          const q = toLocal(e);
          if (!q) return;
          (e.target as Element).setPointerCapture?.(e.pointerId);
          setWorking(dab(obj.skin!.weights.map((r) => [...r]), q));
        }}
        onPointerMove={(e) => {
          const q = toLocal(e);
          setCursor(q);
          if (working && q) setWorking(dab(working, q));
        }}
        onPointerLeave={() => setCursor(null)}
        onPointerUp={(e) => {
          if (!working) return;
          e.stopPropagation();
          const w = working;
          setWorking(null);
          onCommit(w);
        }}
      />
      {working && <path d={pathToD(bent)} fill="none" stroke="var(--color-accent)" strokeWidth={stroke} strokeDasharray={`${4 / zoom} ${3 / zoom}`} pointerEvents="none" data-testid="weight-paint-preview" vectorEffect="non-scaling-stroke" />}
      {nodes.map((p, i) => (
        <circle key={i} data-testid="weight-dot" data-weight={(weights[i]?.[boneIndex] ?? 0).toFixed(3)} cx={p.x} cy={p.y} r={3 / zoom} fill={heat(weights[i]?.[boneIndex] ?? 0)} pointerEvents="none" />
      ))}
      {cursor && <circle cx={cursor.x} cy={cursor.y} r={radius} fill="none" stroke="var(--color-accent)" strokeWidth={stroke} pointerEvents="none" vectorEffect="non-scaling-stroke" />}
    </g>
  );
}
