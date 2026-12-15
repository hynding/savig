// Document outline (roadmap 17 slice 6, spec 2026-12-15-outline-design): a Movie Explorer-style
// tree of the whole document. Scenes hold their objects front-first (groups nest their children);
// a symbol instance holds the symbol's own objects, so the tree shows what each instance draws.
// Pure and shared by the editor's Outline panel and the agents' outline tool.
import { projectScenes } from './scenes';
import type { Asset, Project, SceneObject } from './types';

export type OutlineKind = 'scene' | 'group' | 'frames' | 'bone' | 'symbol' | 'button' | 'text' | 'shape' | 'image' | 'svg' | 'other';

/** Kinds grouped the way the panel's show/hide toggles name them. */
export type OutlineCategory = 'shapes' | 'text' | 'symbols' | 'images' | 'groups';
export const OUTLINE_CATEGORIES: readonly OutlineCategory[] = ['shapes', 'text', 'symbols', 'images', 'groups'];

export function outlineCategory(kind: OutlineKind): OutlineCategory | null {
  switch (kind) {
    case 'shape':
    case 'svg':
      return 'shapes';
    case 'text':
      return 'text';
    case 'symbol':
    case 'button':
      return 'symbols';
    case 'image':
      return 'images';
    case 'group':
    case 'frames':
    case 'bone':
      return 'groups';
    default:
      return null;
  }
}

export interface OutlineNode {
  /** Unique in the tree: scene id, then the symbol path and object id. */
  key: string;
  kind: OutlineKind;
  name: string;
  /** A short description: text content, shape type, symbol name, picture size… */
  detail: string;
  sceneId: string;
  /** Symbols to enter (outermost first) to edit this object. */
  path: string[];
  objectId?: string;
  assetId?: string;
  hidden?: boolean;
  locked?: boolean;
  children: OutlineNode[];
}

export interface Outline {
  scenes: OutlineNode[];
  /** Nodes in all. */
  count: number;
  /** True when the tree stopped at `maxNodes`. */
  truncated: boolean;
}

export const OUTLINE_MAX_NODES = 5000;

function short(s: string, max = 32): string {
  const flat = s.replace(/\s+/g, ' ').trim();
  return flat.length > max ? `${flat.slice(0, max - 1)}…` : flat;
}

function kindOf(o: SceneObject, a: Asset | undefined): OutlineKind {
  if (o.isGroup) return o.frames ? 'frames' : o.bone ? 'bone' : 'group';
  switch (a?.kind) {
    case 'symbol':
      return a.button ? 'button' : 'symbol';
    case 'text':
      return 'text';
    case 'vector':
      return 'shape';
    case 'image':
      return 'image';
    case 'svg':
      return 'svg';
    default:
      return 'other';
  }
}

function detailOf(o: SceneObject, a: Asset | undefined): string {
  if (o.isGroup) return o.frames ? `${o.frames.keys.length} frame${o.frames.keys.length === 1 ? '' : 's'}` : '';
  switch (a?.kind) {
    case 'symbol':
      return a.name;
    case 'text':
      return JSON.stringify(short(a.content));
    case 'vector':
      return a.primitive ? a.primitive.kind : a.shapeType;
    case 'image':
      return `${a.width}×${a.height}`;
    case 'svg':
      return a.name;
    default:
      return a ? a.kind : 'missing asset';
  }
}

/** The document's outline. `maxNodes` caps a huge or deeply nested document. */
export function buildOutline(project: Project, maxNodes = OUTLINE_MAX_NODES): Outline {
  const assets = new Map(project.assets.map((a) => [a.id, a]));
  let count = 0;
  let truncated = false;
  const byZ = (a: SceneObject, b: SceneObject) => b.zOrder - a.zOrder;

  const objectNodes = (objects: SceneObject[], sceneId: string, path: string[]): OutlineNode[] => {
    const childrenOf = new Map<string | undefined, SceneObject[]>();
    const ids = new Set(objects.map((o) => o.id));
    for (const o of objects) {
      const parent = o.parentId && ids.has(o.parentId) ? o.parentId : undefined;
      const list = childrenOf.get(parent) ?? [];
      list.push(o);
      childrenOf.set(parent, list);
    }
    const seen = new Set<string>();
    const build = (o: SceneObject): OutlineNode | null => {
      if (seen.has(o.id)) return null;
      seen.add(o.id);
      if (count >= maxNodes) {
        truncated = true;
        return null;
      }
      count++;
      const a = o.isGroup ? undefined : assets.get(o.assetId);
      const node: OutlineNode = {
        key: `${sceneId}/${path.join('/')}${path.length ? '/' : ''}${o.id}`,
        kind: kindOf(o, a),
        name: o.name,
        detail: detailOf(o, a),
        sceneId,
        path,
        objectId: o.id,
        ...(a ? { assetId: a.id } : {}),
        ...(o.hidden ? { hidden: true } : {}),
        ...(o.locked ? { locked: true } : {}),
        children: [],
      };
      if (o.isGroup) {
        node.children = (childrenOf.get(o.id) ?? []).sort(byZ).map(build).filter((n): n is OutlineNode => n !== null);
      } else if (a?.kind === 'symbol' && !path.includes(a.id)) {
        node.children = objectNodes(a.objects, sceneId, [...path, a.id]);
      }
      return node;
    };
    return (childrenOf.get(undefined) ?? []).sort(byZ).map(build).filter((n): n is OutlineNode => n !== null);
  };

  const scenes = projectScenes(project).map((scene) => {
    count++;
    return { key: scene.id, kind: 'scene' as const, name: scene.name, detail: `${+scene.duration.toFixed(3)}s`, sceneId: scene.id, path: [], children: objectNodes(scene.objects, scene.id, []) };
  });
  return { scenes, count, truncated };
}

/** The outline as indented text lines, for agents ("- Box (shape rect) #box"). */
export function outlineText(outline: Outline): string {
  const lines: string[] = [];
  const walk = (n: OutlineNode, depth: number) => {
    const flags = [n.hidden ? 'hidden' : '', n.locked ? 'locked' : ''].filter(Boolean).join(', ');
    const what = n.kind === 'scene' ? `Scene "${n.name}" (${n.detail})` : `${n.name} (${n.kind}${n.detail ? ` ${n.detail}` : ''})${n.objectId ? ` #${n.objectId}` : ''}${flags ? ` [${flags}]` : ''}`;
    lines.push(`${'  '.repeat(depth)}- ${what}`);
    for (const c of n.children) walk(c, depth + 1);
  };
  for (const s of outline.scenes) walk(s, 0);
  if (outline.truncated) lines.push(`… stopped at ${outline.count} items`);
  return lines.join('\n');
}
