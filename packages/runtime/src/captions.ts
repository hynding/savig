// Captions in the published player (roadmap 19, spec 2026-12-16-captions-design): a caption line
// over the bottom of the page and a CC button that turns it on and off. Only built when the
// project has caption tracks; the cue lookup is the engine's.
import { captionTextAt, defaultCaptionTrack, type Project } from '@savig/engine';

export interface CaptionView {
  /** Show the cue at master time `t`. */
  update(t: number): void;
}

const CSS =
  '.savig-cc{position:fixed;left:50%;bottom:4%;transform:translateX(-50%);max-width:90%;padding:.25em .6em;border-radius:.2em;' +
  'background:rgba(0,0,0,.75);color:#fff;font:clamp(14px,3.2vw,28px)/1.3 system-ui,sans-serif;text-align:center;white-space:pre-line;pointer-events:none}' +
  '.savig-cc:empty,.savig-cc[hidden]{display:none}' +
  '.savig-cc-toggle{position:fixed;right:12px;bottom:12px;padding:2px 8px;border:1px solid #888;border-radius:4px;background:rgba(0,0,0,.6);color:#fff;font:600 12px system-ui,sans-serif;cursor:pointer}' +
  '.savig-cc-toggle[aria-pressed="false"]{opacity:.6}';

export function createCaptionView(svg: SVGSVGElement, project: Project): CaptionView | null {
  const track = defaultCaptionTrack(project.captions);
  if (!track || track.cues.length === 0) return null;
  const doc = svg.ownerDocument;
  const style = doc.createElement('style');
  style.textContent = CSS;
  doc.head?.appendChild(style);
  const box = doc.createElement('div');
  box.className = 'savig-cc';
  box.setAttribute('aria-live', 'polite');
  if (track.lang) box.setAttribute('lang', track.lang);
  const toggle = doc.createElement('button');
  toggle.type = 'button';
  toggle.className = 'savig-cc-toggle';
  toggle.textContent = 'CC';
  toggle.setAttribute('aria-label', `Captions (${track.label})`);
  toggle.setAttribute('aria-pressed', 'true');
  toggle.addEventListener('click', (e) => {
    e.stopPropagation();
    const on = toggle.getAttribute('aria-pressed') !== 'true';
    toggle.setAttribute('aria-pressed', String(on));
    box.hidden = !on;
  });
  // A click on the toggle must not start a click-to-play page.
  toggle.addEventListener('pointerdown', (e) => e.stopPropagation());
  const host = svg.parentNode ?? doc.body;
  host.insertBefore(box, svg.nextSibling);
  host.insertBefore(toggle, box.nextSibling);
  let last = '';
  return {
    update(t: number) {
      const text = captionTextAt(track, t);
      if (text !== last) {
        box.textContent = text;
        last = text;
      }
    },
  };
}
