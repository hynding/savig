import { frameDrawingsInSpan, stripScale9Cell, type Project, type SceneObject } from '@savig/engine';

/** The scene object that owns a render leaf ("inst/child", repeater "id@n", 9-slice cells). */
const ownerOf = (renderId: string): string => stripScale9Cell(renderId.split('/')[0].replace(/@\d+$/, ''));

/** Edit Multiple Frames (roadmap 16): after the normal paint, show every frame-by-frame drawing
 *  in frames first..last at full strength (the painter hid those outside the playhead's key), so
 *  they can be seen, clicked and transformed together. Editor-only; exports never see it. */
export function revealMultiFrame(
  nodes: Map<string, SVGGraphicsElement>,
  project: Project,
  range: { first: number; last: number } | null,
): void {
  if (!range) return;
  const fps = project.meta.fps;
  const ids = frameDrawingsInSpan(project.objects, (range.first - 1) / fps, range.last / fps);
  if (ids.size === 0) return;
  const byId = new Map(project.objects.map((o) => [o.id, o] as const));
  const hidden = (o: SceneObject | undefined): boolean => {
    const seen = new Set<string>();
    for (let n = o; n && !seen.has(n.id); n = n.parentId ? byId.get(n.parentId) : undefined) {
      seen.add(n.id);
      if (n.hidden) return true;
    }
    return false;
  };
  for (const [renderId, node] of nodes) {
    const owner = ownerOf(renderId);
    if (ids.has(owner) && !hidden(byId.get(owner))) node.setAttribute('visibility', 'visible');
  }
}
