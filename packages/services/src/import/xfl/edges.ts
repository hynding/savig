// Animate shape edges (roadmap 18 .fla import, clean-room from the public XFL description). A
// DOMShape lists <Edge> elements; each carries an `edges` string of drawing commands in twips:
//   !x y        move to
//   |x y  /x y  line to
//   [cx cy x y  ]cx cy x y   quadratic curve to
// Numbers are decimal twips or "#" hex fixed point (hex integer part, optional "." hex fraction of
// 1/256). An "S" plus digits after a coordinate marks selection and is ignored. Each edge names the
// fill on its left (fillStyle0) and right (fillStyle1) and its stroke; filled areas are recovered
// by chaining every edge that borders one fill into closed loops.
import type { PathData, PathNode } from '@savig/engine';

export interface Seg {
  x0: number;
  y0: number;
  /** Quadratic control point; absent = a straight line. */
  cx?: number;
  cy?: number;
  x1: number;
  y1: number;
}

export interface EdgeRecord {
  fill0: number;
  fill1: number;
  stroke: number;
  /** Runs of connected segments (a new run at every move). */
  runs: Seg[][];
}

const TWIPS = 20;

/** One edge-string number, in pixels. */
export function edgeNumber(tok: string): number {
  if (tok.startsWith('#')) {
    const [ip, fp = ''] = tok.slice(1).split('.');
    let int = parseInt(ip, 16);
    if (!Number.isFinite(int)) return NaN;
    // Hex integers are 32-bit two's complement.
    if (ip.length >= 8 && int >= 0x80000000) int -= 0x100000000;
    const frac = fp ? parseInt(fp, 16) / 16 ** fp.length : 0;
    return (int + (int < 0 ? -frac : frac)) / TWIPS;
  }
  return Number(tok) / TWIPS;
}

/** Decode an edges string into runs of segments (pixels). Malformed tokens end the run. */
export function decodeEdges(src: string): Seg[][] {
  const runs: Seg[][] = [];
  let run: Seg[] = [];
  let x = 0;
  let y = 0;
  const re = /([!|/[\]])|(S\d*)|(#-?[0-9A-Fa-f]+(?:\.[0-9A-Fa-f]+)?|-?\d+(?:\.\d+)?(?:[eE][-+]?\d+)?)/g;
  const toks: string[] = [];
  for (const m of src.matchAll(re)) {
    if (m[2]) continue; // selection marker
    toks.push(m[0]);
  }
  let i = 0;
  const nextNum = (): number => {
    const t = toks[i];
    if (t === undefined || /^[!|/[\]]$/.test(t)) return NaN;
    i++;
    return edgeNumber(t);
  };
  while (i < toks.length) {
    const cmd = toks[i++];
    if (cmd === '!') {
      const nx = nextNum();
      const ny = nextNum();
      if (!Number.isFinite(nx) || !Number.isFinite(ny)) break;
      if (run.length && (Math.abs(nx - x) > 1e-6 || Math.abs(ny - y) > 1e-6)) {
        runs.push(run);
        run = [];
      }
      x = nx;
      y = ny;
    } else if (cmd === '|' || cmd === '/') {
      const nx = nextNum();
      const ny = nextNum();
      if (!Number.isFinite(nx) || !Number.isFinite(ny)) break;
      run.push({ x0: x, y0: y, x1: nx, y1: ny });
      x = nx;
      y = ny;
    } else if (cmd === '[' || cmd === ']') {
      const cx = nextNum();
      const cy = nextNum();
      const nx = nextNum();
      const ny = nextNum();
      if (![cx, cy, nx, ny].every(Number.isFinite)) break;
      run.push({ x0: x, y0: y, cx, cy, x1: nx, y1: ny });
      x = nx;
      y = ny;
    } else {
      break;
    }
  }
  if (run.length) runs.push(run);
  return runs;
}

const reverse = (s: Seg): Seg => ({ x0: s.x1, y0: s.y1, ...(s.cx !== undefined ? { cx: s.cx, cy: s.cy } : {}), x1: s.x0, y1: s.y0 });
const key = (x: number, y: number) => `${Math.round(x * 20)},${Math.round(y * 20)}`;

/** Closed loops bounding each fill style (index → loops), oriented consistently. */
export function fillLoops(edges: EdgeRecord[]): Map<number, Seg[][]> {
  const byFill = new Map<number, Seg[]>();
  const add = (fill: number, s: Seg) => {
    if (!fill) return;
    let list = byFill.get(fill);
    if (!list) byFill.set(fill, (list = []));
    list.push(s);
  };
  for (const e of edges) {
    for (const run of e.runs) {
      for (const s of run) {
        if (e.fill1) add(e.fill1, s);
        if (e.fill0 && e.fill0 !== e.fill1) add(e.fill0, reverse(s));
      }
    }
  }
  const out = new Map<number, Seg[][]>();
  for (const [fill, segs] of byFill) {
    const byStart = new Map<string, number[]>();
    segs.forEach((s, idx) => {
      const k = key(s.x0, s.y0);
      const l = byStart.get(k);
      if (l) l.push(idx);
      else byStart.set(k, [idx]);
    });
    const used = new Uint8Array(segs.length);
    const loops: Seg[][] = [];
    for (let start = 0; start < segs.length; start++) {
      if (used[start]) continue;
      const loop: Seg[] = [];
      let cur = start;
      const origin = key(segs[start].x0, segs[start].y0);
      for (let guard = 0; guard <= segs.length; guard++) {
        used[cur] = 1;
        loop.push(segs[cur]);
        const endKey = key(segs[cur].x1, segs[cur].y1);
        if (endKey === origin) break;
        const nextIdx = byStart.get(endKey)?.find((j) => !used[j]);
        if (nextIdx === undefined) break; // an open boundary: closed by the path itself
        cur = nextIdx;
      }
      if (loop.length) loops.push(loop);
    }
    out.set(fill, loops);
  }
  return out;
}

/** Runs of segments drawn with each stroke style (index → runs), joining runs that meet. */
export function strokeRuns(edges: EdgeRecord[]): Map<number, Seg[][]> {
  const out = new Map<number, Seg[][]>();
  for (const e of edges) {
    if (!e.stroke) continue;
    let list = out.get(e.stroke);
    if (!list) out.set(e.stroke, (list = []));
    for (const run of e.runs) {
      const last = list[list.length - 1];
      const tail = last?.[last.length - 1];
      if (tail && key(tail.x1, tail.y1) === key(run[0].x0, run[0].y0)) last.push(...run);
      else list.push([...run]);
    }
  }
  return out;
}

/** A run of segments as a Savig path (quadratics become cubic handles). */
export function segsToPath(segs: Seg[], closed: boolean): PathData {
  const nodes: PathNode[] = [];
  const pt = (x: number, y: number) => ({ x: r(x), y: r(y) });
  segs.forEach((s, i) => {
    if (i === 0) nodes.push({ anchor: pt(s.x0, s.y0) });
    const from = nodes[nodes.length - 1];
    const isLast = i === segs.length - 1;
    const closesHere = closed && isLast && key(s.x1, s.y1) === key(segs[0].x0, segs[0].y0);
    const to: PathNode = closesHere ? nodes[0] : { anchor: pt(s.x1, s.y1) };
    if (s.cx !== undefined && s.cy !== undefined) {
      // Quadratic → cubic: each handle sits 2/3 of the way to the control point.
      from.out = pt(((s.cx - s.x0) * 2) / 3, ((s.cy - s.y0) * 2) / 3);
      to.in = pt(((s.cx - s.x1) * 2) / 3, ((s.cy - s.y1) * 2) / 3);
    }
    if (!closesHere) nodes.push(to);
  });
  return { nodes, closed };
}

const r = (n: number) => Math.round(n * 1000) / 1000 || 0;

/** Bounding box of segments (control points included: a safe outer box). */
export function segsBox(runs: Seg[][]): { minX: number; minY: number; maxX: number; maxY: number } | null {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const run of runs) {
    for (const s of run) {
      for (const [x, y] of [[s.x0, s.y0], [s.x1, s.y1], ...(s.cx !== undefined ? [[s.cx, s.cy!]] : [])]) {
        if (x < minX) minX = x;
        if (y < minY) minY = y;
        if (x > maxX) maxX = x;
        if (y > maxY) maxY = y;
      }
    }
  }
  return Number.isFinite(minX) ? { minX, minY, maxX, maxY } : null;
}
