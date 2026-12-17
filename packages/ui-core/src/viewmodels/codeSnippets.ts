// Code Snippets (roadmap 20 slice 3, spec 2026-12-17-interactive-movie-clips-design): ready-made
// behaviors, in the spirit of Animate's Code Snippets panel. Each one is a Behavior template; an
// object snippet goes on the selected object, a global one becomes a project handler aimed at a
// chosen target. Framework-neutral so every UI offers the same list.
import type { Behavior, BehaviorAction, SceneObject } from '@savig/engine';
import { projectScenes } from '@savig/engine';
import type { EditorState } from '@savig/editor-state';

/** Stands for the chosen target object in a snippet's action args. */
export const SNIPPET_TARGET = '$target';

export interface CodeSnippet {
  id: string;
  category: 'Timeline' | 'Movie clips' | 'Drag and drop' | 'Timers' | 'Look' | 'Links' | 'Sound';
  title: string;
  description: string;
  /** 'object': goes on the selected object (pointer events). 'global': a project handler. */
  scope: 'object' | 'global';
  /** Does it need a target object (actions carry SNIPPET_TARGET)? */
  needsTarget: 'symbol' | 'any' | false;
  /** One or more behaviors, all added together (a timer's start and its handler, say). */
  behaviors: Array<Omit<Behavior, 'id'>>;
  /** Variables it reads, declared with these start values when missing. */
  variables?: Array<{ name: string; initial: number | boolean }>;
}

const act = (kind: BehaviorAction['kind'], args?: Record<string, string>, guard?: string): BehaviorAction => ({
  kind, ...(args ? { args } : {}), ...(guard ? { if: guard } : {}),
});
const T = SNIPPET_TARGET;

export const CODE_SNIPPETS: readonly CodeSnippet[] = [
  // Timeline
  { id: 'click-play', category: 'Timeline', title: 'Click to play', description: 'Clicking this object plays the main timeline.', scope: 'object', needsTarget: false, behaviors: [{ event: 'click', actions: [act('play')] }] },
  { id: 'click-stop', category: 'Timeline', title: 'Click to stop', description: 'Clicking this object stops the main timeline where it is.', scope: 'object', needsTarget: false, behaviors: [{ event: 'click', actions: [act('pause')] }] },
  { id: 'stop-at-start', category: 'Timeline', title: 'Stop at the start', description: 'The movie waits on its first frame until something plays it.', scope: 'global', needsTarget: false, behaviors: [{ event: 'sceneStart', actions: [act('pause')] }] },
  // Movie clips
  { id: 'click-clip-play', category: 'Movie clips', title: 'Click to play a movie clip', description: 'Clicking this object plays the target symbol instance on its own timeline.', scope: 'object', needsTarget: 'symbol', behaviors: [{ event: 'click', actions: [act('clipPlay', { targetId: T })] }] },
  { id: 'click-clip-stop', category: 'Movie clips', title: 'Click to stop a movie clip', description: 'Clicking this object holds the target instance on the frame it shows.', scope: 'object', needsTarget: 'symbol', behaviors: [{ event: 'click', actions: [act('clipStop', { targetId: T })] }] },
  { id: 'click-clip-next', category: 'Movie clips', title: 'Click for the next frame', description: 'Each click steps the target instance one frame on, wrapping at the end.', scope: 'object', needsTarget: 'symbol', behaviors: [{ event: 'click', actions: [act('clipStep', { targetId: T, by: '1' })] }] },
  { id: 'click-clip-prev', category: 'Movie clips', title: 'Click for the previous frame', description: 'Each click steps the target instance one frame back.', scope: 'object', needsTarget: 'symbol', behaviors: [{ event: 'click', actions: [act('clipStep', { targetId: T, by: '-1' })] }] },
  { id: 'clip-stop-at-start', category: 'Movie clips', title: 'Movie clip waits on frame 1', description: 'The target instance starts stopped on its first frame.', scope: 'global', needsTarget: 'symbol', behaviors: [{ event: 'sceneStart', actions: [act('clipGoto', { targetId: T, frame: '1' })] }] },
  // Drag and drop
  { id: 'drag', category: 'Drag and drop', title: 'Drag and drop', description: 'Press this object to drag it; it stays where it is let go.', scope: 'object', needsTarget: false, behaviors: [{ event: 'pointerdown', actions: [act('startDrag')] }] },
  { id: 'drop-on-target', category: 'Drag and drop', title: 'Hide the target when dropped on it', description: 'When this object is dropped over the target, the target hides (pair with Drag and drop).', scope: 'object', needsTarget: 'any', behaviors: [{ event: 'drop', actions: [act('hide', { targetId: T }, `hitTest('$self', '${T}')`)] }] },
  // Timers
  { id: 'every-second', category: 'Timers', title: 'Count every second', description: 'A repeating one-second timer adds 1 to the variable "count".', scope: 'global', needsTarget: false, variables: [{ name: 'count', initial: 0 }], behaviors: [
    { event: 'sceneStart', actions: [act('startTimer', { name: 'everySecond', seconds: '1', repeat: 'true' })] },
    { event: 'timer', key: 'everySecond', actions: [act('setVar', { name: 'count', value: 'count + 1' })] },
  ] },
  { id: 'show-after-delay', category: 'Timers', title: 'Show after 2 seconds', description: 'The target hides at the start and shows two seconds later.', scope: 'global', needsTarget: 'any', behaviors: [
    { event: 'sceneStart', actions: [act('hide', { targetId: T }), act('startTimer', { name: 'reveal', seconds: '2' })] },
    { event: 'timer', key: 'reveal', actions: [act('show', { targetId: T })] },
  ] },
  // Look
  { id: 'click-toggle', category: 'Look', title: 'Click to show or hide', description: 'Clicking this object hides the target, or shows it again.', scope: 'object', needsTarget: 'any', variables: [{ name: 'shown', initial: true }], behaviors: [{ event: 'click', actions: [act('setVar', { name: 'shown', value: 'shown == false' }), act('show', { targetId: T }, 'shown'), act('hide', { targetId: T }, 'shown == false')] }] },
  { id: 'hover-grow', category: 'Look', title: 'Grow on hover', description: 'The object grows to 110% while the pointer is over it.', scope: 'object', needsTarget: false, behaviors: [{ event: 'hoverEnter', actions: [act('setScale', { x: '1.1' })] }] },
  { id: 'hover-shrink', category: 'Look', title: 'Back to size on leave', description: 'Pair with Grow on hover: back to 100% when the pointer leaves.', scope: 'object', needsTarget: false, behaviors: [{ event: 'hoverLeave', actions: [act('setScale', { x: '1' })] }] },
  { id: 'click-spin', category: 'Look', title: 'Click to turn 45°', description: 'Each click turns the target another 45 degrees about its centre.', scope: 'object', needsTarget: 'any', variables: [{ name: 'turn', initial: 0 }], behaviors: [{ event: 'click', actions: [act('setVar', { name: 'turn', value: 'turn + 45' }), act('setRotation', { targetId: T, value: 'turn' })] }] },
  { id: 'click-red', category: 'Look', title: 'Click to paint red', description: 'Clicking this object fills the target red.', scope: 'object', needsTarget: 'any', behaviors: [{ event: 'click', actions: [act('setFill', { targetId: T, value: "'#e53935'" })] }] },
  // Links
  { id: 'click-link', category: 'Links', title: 'Click to open a web page', description: 'Clicking this object opens a web page in a new window (edit the address after adding).', scope: 'object', needsTarget: false, behaviors: [{ event: 'click', actions: [act('openUrl', { url: 'https://example.com', newWindow: 'true' })] }] },
  // Sound
  { id: 'click-stop-sounds', category: 'Sound', title: 'Click to stop all sounds', description: 'Clicking this object stops every sound scripts and buttons started.', scope: 'object', needsTarget: false, behaviors: [{ event: 'click', actions: [act('stopAllSounds')] }] },
];

/** The behaviors a snippet adds, with its target and owner filled in. */
export function snippetBehaviors(snippet: CodeSnippet, targetId: string | undefined, ownerId: string | null): Array<Omit<Behavior, 'id'>> {
  const fill = (s: string) => s.split(SNIPPET_TARGET).join(targetId ?? '').split('$self').join(ownerId ?? '');
  return snippet.behaviors.map((b) => ({
    ...b,
    actions: b.actions.map((a) => ({
      ...a,
      ...(a.args ? { args: Object.fromEntries(Object.entries(a.args).map(([k, v]) => [k, fill(v)])) } : {}),
      ...(a.if ? { if: fill(a.if) } : {}),
    })),
  }));
}

export interface SnippetTargetOption {
  id: string;
  name: string;
  symbol: boolean;
}

/** Objects a snippet can aim at: the current scene's top-level objects (groups included). */
export function snippetTargets(s: Pick<EditorState, 'history'>): SnippetTargetOption[] {
  const p = s.history.present;
  const assets = new Map(p.assets.map((a) => [a.id, a] as const));
  const out: SnippetTargetOption[] = [];
  const seen = new Set<string>();
  const add = (o: SceneObject) => {
    if (seen.has(o.id) || o.parentId) return;
    seen.add(o.id);
    out.push({ id: o.id, name: o.name, symbol: assets.get(o.assetId)?.kind === 'symbol' });
  };
  for (const sc of projectScenes(p)) sc.objects.forEach(add);
  return out;
}

/** Adds a snippet: on the selected object (object snippets) or as a project handler. Declares
 *  the variables it reads when they are not declared yet. Returns false when it can't be added
 *  (an object snippet with nothing selected, or a missing target). */
export function addCodeSnippet(
  s: Pick<EditorState, 'addBehavior' | 'addVariable' | 'history' | 'selectedObjectId'>,
  snippet: CodeSnippet,
  targetId?: string,
): boolean {
  if (snippet.needsTarget && !targetId) return false;
  const owner = snippet.scope === 'object' ? s.selectedObjectId : null;
  if (snippet.scope === 'object' && !owner) return false;
  const declared = new Set((s.history.present.interactions?.variables ?? []).map((v) => v.name));
  for (const v of snippet.variables ?? []) if (!declared.has(v.name)) s.addVariable(v.name, v.initial);
  for (const b of snippetBehaviors(snippet, targetId, owner)) s.addBehavior(owner, b);
  return true;
}
