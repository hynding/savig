// Accessible published HTML (roadmap 19, spec 2026-12-16-accessible-html-design): labels the
// player's SVG for screen readers and makes buttons reachable from the keyboard. The targets and
// their names come from the engine's `accessibleTargets`; this file only touches the DOM.
import { accessibleTargets, resolveAuthoredChain, type Project } from '@savig/engine';

const SVG_NS = 'http://www.w3.org/2000/svg';

/** `page` is the published page's title and description (HTML publish settings), which label the
 *  whole picture. The element that stands for each labelled object: a plain `<g>` wrapped around the object's
 *  nodes when they sit together (it draws nothing), else its first node. Keyed by object id. */
export function applyAccessibility(
  svg: SVGSVGElement,
  nodes: Map<string, Element>,
  project: Project,
  page: { label?: string; description?: string } = {},
): Map<string, { el: Element; role: string }> {
  const out = new Map<string, { el: Element; role: string }>();
  const targets = accessibleTargets(project);
  const label = typeof page.label === 'string' ? page.label.trim() : '';
  const description = typeof page.description === 'string' ? page.description.trim() : '';
  const labelPage = !!(label || description);
  if (targets.length === 0 && !labelPage) return out;
  const doc = svg.ownerDocument;
  let descN = 0;
  const addDesc = (host: Element, text: string): string => {
    const id = `savig-desc-${++descN}`;
    const d = doc.createElementNS(SVG_NS, 'desc');
    d.setAttribute('id', id);
    d.textContent = text;
    host.insertBefore(d, host.firstChild);
    return id;
  };

  if (targets.length > 0) {
    const byOwner = new Map<string, Element[]>();
    for (const [renderId, node] of nodes) {
      if (node.closest('defs')) continue;
      const owner = resolveAuthoredChain(project, renderId)[0];
      if (!owner) continue;
      const list = byOwner.get(owner);
      if (list) list.push(node);
      else byOwner.set(owner, [node]);
    }
    for (const t of targets) {
      const els = (byOwner.get(t.objectId) ?? []).filter((n, _i, all) => !all.some((m) => m !== n && m.contains(n)));
      if (els.length === 0) continue;
      const together = els.every((n, i) => n.parentNode === els[0].parentNode && (i === 0 || els[i - 1].nextElementSibling === n));
      let el: Element = els[0];
      if (together) {
        const g = doc.createElementNS(SVG_NS, 'g');
        els[0].parentNode!.insertBefore(g, els[0]);
        for (const n of els) g.appendChild(n);
        el = g;
      }
      el.setAttribute('data-savig-a11y', t.objectId);
      if (t.role === 'hidden') {
        el.setAttribute('aria-hidden', 'true');
        continue;
      }
      el.setAttribute('role', t.role);
      if (t.name) el.setAttribute('aria-label', t.name);
      if (t.description && el.tagName.toLowerCase() === 'g') el.setAttribute('aria-describedby', addDesc(el, t.description));
      if (t.tabIndex !== undefined) el.setAttribute('tabindex', String(t.tabIndex));
      out.set(t.objectId, { el, role: t.role });
    }
  }

  if (labelPage) {
    if (label) svg.setAttribute('aria-label', label);
    if (description) svg.setAttribute('aria-describedby', addDesc(svg, description));
    // A picture with nothing to press reads as one image; otherwise its parts stay reachable.
    if (![...out.values()].some((x) => x.role === 'button' || x.el.hasAttribute('tabindex'))) svg.setAttribute('role', 'img');
  }
  return out;
}

/** True when the visitor's system asks for reduced motion. */
export function prefersReducedMotion(win: { matchMedia?: (q: string) => { matches: boolean } } | null): boolean {
  return !!win && typeof win.matchMedia === 'function' && win.matchMedia('(prefers-reduced-motion: reduce)').matches;
}
