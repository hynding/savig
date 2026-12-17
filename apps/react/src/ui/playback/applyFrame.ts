import { applyCamera, applyFrameToNodes, computeFrame, type FrameOptions } from '@savig/runtime/frame';
import type { Project } from '@savig/engine';
import { previewBridge } from '../preview/previewBridge';
import { useEditor } from '../store/store';
import { selectActiveSymbolAsset } from '../store/selectors';
import { revealMultiFrame } from './multiFrame';

// The editor's imperative paint path. Delegates to the SAME computeFrame +
// applyFrameToNodes the standalone runtime uses, so the live preview matches the
// exported bundle byte-for-byte — including animated geometry and fractional anchors.
export function applyFrame(
  nodes: Map<string, SVGGraphicsElement>,
  project: Project,
  time: number,
): void {
  // Button symbols: in preview, hovered/pressed button instances paint their Over/Down state.
  const session = previewBridge.getSession();
  // While editing a button symbol, the Stage can preview one state's content.
  const s = useEditor.getState();
  const rootButtonState = selectActiveSymbolAsset(s)?.button ? (s.buttonPreviewState ?? 'all') : undefined;
  const svg = nodes.values().next().value?.ownerSVGElement;
  // Camera depth (roadmap 16): depth and attached layers take their own camera only while the
  // Stage looks through the camera (its group then carries data-savig-camera); otherwise the
  // Stage shows the authored, world-space layout.
  const lookingThrough = !!svg && typeof svg.querySelector === 'function' && svg.querySelector('[data-savig-camera]') !== null;
  const opts: FrameOptions = session || rootButtonState
    ? { buttonStates: session?.buttonStates(), rootButtonState, ...(session ? { clipTimes: session.clipTimes() } : {}) }
    : {};
  applyFrameToNodes(nodes, computeFrame(project, time, { ...opts, cameraDepth: lookingThrough }));
  // Edit Multiple Frames (roadmap 16): editing only, never while previewing.
  if (!session) revealMultiFrame(nodes, project, s.multiFrame);
  // Camera view (spec 2026-11-18-camera-tool): the Stage's [data-savig-camera] group, when it is
  // looking through the camera, follows the camera exactly as the exported player does.
  if (svg && typeof svg.querySelector === 'function') applyCamera(svg, project, time);
  // M9 interactivity post-pass: no-op outside preview (previewBridge.postApply short-circuits
  // when no session is set), so this costs nothing for the common (non-preview) paint path.
  previewBridge.postApply(nodes, project, time);
}
