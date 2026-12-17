// Drag and drop (roadmap 20, spec 2026-12-17-interactive-movie-clips-design): the DOM side of the
// session's pointer position and hit tests, shared by the exported player and the editor's
// preview. "Stage space" is the coordinate space the drawn leaves sit in: the parent of the
// top-level drawing nodes, where an override's dx / dy translate applies. Every leaf node shares
// it (wrappers for masks, filters and blends carry no transform).
import { resolveAuthoredChain, type Project } from '@savig/engine';

type Box = { x: number; y: number; width: number; height: number };

interface MatrixLike {
  a: number; b: number; c: number; d: number; e: number; f: number;
  inverse(): MatrixLike;
  multiply(m: MatrixLike): MatrixLike;
}

function ctm(el: Element): MatrixLike | null {
  const g = el as unknown as { getScreenCTM?: () => MatrixLike | null };
  return typeof g.getScreenCTM === 'function' ? g.getScreenCTM() : null;
}

/** The element whose space is stage space: the parent of the shallowest drawn node. */
export function drawingRoot(nodes: ReadonlyMap<string, Element>): Element | null {
  let best: Element | null = null;
  let bestDepth = Infinity;
  for (const node of nodes.values()) {
    let depth = 0;
    for (let p = node.parentElement; p && p.tagName.toLowerCase() !== 'svg'; p = p.parentElement) depth++;
    if (depth < bestDepth && node.parentElement) {
      best = node.parentElement;
      bestDepth = depth;
    }
  }
  return best;
}

const apply = (m: MatrixLike, x: number, y: number) => ({ x: m.a * x + m.c * y + m.e, y: m.b * x + m.d * y + m.f });

/** A client (viewport) point in stage space, or null when the DOM can't map it. */
export function stagePoint(nodes: ReadonlyMap<string, Element>, clientX: number, clientY: number): { x: number; y: number } | null {
  const root = drawingRoot(nodes);
  const m = root ? ctm(root) : null;
  if (!m) return null;
  return apply(m.inverse(), clientX, clientY);
}

/** An authored object's drawn bounds in stage space (every render node under it, overrides
 *  included), or undefined when nothing of it is drawn or measurable. */
export function objectStageBounds(project: Project, nodes: ReadonlyMap<string, Element>, objectId: string): Box | undefined {
  const root = drawingRoot(nodes);
  const rootM = root ? ctm(root) : null;
  if (!rootM) return undefined;
  const inv = rootM.inverse();
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const [renderId, node] of nodes) {
    if (!resolveAuthoredChain(project, renderId).includes(objectId)) continue;
    const el = node as unknown as { getBBox?: () => Box; style?: CSSStyleDeclaration };
    if (typeof el.getBBox !== 'function') continue;
    if (node.getAttribute('display') === 'none' || node.getAttribute('visibility') === 'hidden') continue;
    let box: Box;
    try {
      box = el.getBBox();
    } catch {
      continue;
    }
    if (!(box.width > 0 || box.height > 0)) continue;
    const m = ctm(node);
    if (!m) continue;
    const toStage = inv.multiply(m);
    for (const [x, y] of [[box.x, box.y], [box.x + box.width, box.y], [box.x, box.y + box.height], [box.x + box.width, box.y + box.height]]) {
      const p = apply(toStage, x, y);
      minX = Math.min(minX, p.x);
      minY = Math.min(minY, p.y);
      maxX = Math.max(maxX, p.x);
      maxY = Math.max(maxY, p.y);
    }
  }
  return minX <= maxX ? { x: minX, y: minY, width: maxX - minX, height: maxY - minY } : undefined;
}
