/** Savig MCP tools — the agent-facing surface. Each tool's LOGIC lives here as a pure handler over
 *  a stateful `Session` (the in-progress Project), independent of the MCP transport, so it's
 *  directly unit-testable. `server.ts` wires this table to the protocol. Mutating tools return a
 *  describe + a thumbnail image so the agent sees the effect of each edit. */
import { FILTER_KINDS, FORMAT_VERSION, SAVIG_VERSION, bakeProjectSprings, createProject, naturalCompare, resolveTimeline } from '@savig/engine';
import type { MotionPart, SoundSync, GradientStop, DataAsset, TraceCorners, TraceCurveFit, AnchorMode, ShapeHint, Behavior, BehaviorAction, Easing, EasingName, AnimatableProperty, PathData, Project, Value, VectorStyle, TextField, FindQuery, Transition, TrimProperty, VoicedViseme } from '@savig/engine';
import { renderProjectDocument } from '@savig/services/export/renderDocument';
import { exportLottie, exportProject } from '@savig/services';
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join as joinPath, resolve as resolvePath } from 'node:path';
import { checkRead, checkWrite, type FileSandbox } from './sandbox';
import { describeVersionReport, loadSavig, saveSavig, type AssetBinaries } from '@savig/services';
import {
  addDataTable,
  setDataTable,
  bindDataDriver,
  bindAudioDriver,
  unbindDriver,
  openLottie,
  importLottieInto,
  openAnimate,
  importAnimateInto,
  importPsdInto,
  openPsd,
  addImage,
  addImageSequence,
  addVideoReference,
  setGuide,
  paintBucket,
  erase,
  setBlendMode,
  setDepth,
  setParentLayer,
  brushSymmetric,
  decoFill,
  type DecoFillInput,
  setStrokeBrush,
  type StrokeBrushInput,
  type BrushSymmetryInput,
  setPublishSettings,
  listLibrary,
  deleteUnusedItems,
  duplicateSymbol as duplicateSymbolCore,
  newSymbol as newSymbolCore,
  replaceBitmap as replaceBitmapCore,
  setBitmapSmoothing as setBitmapSmoothingCore,
  swapBitmap as swapBitmapCore,
  importLibraryFrom,
  publishSettingsOf,
  setSkew,
  setRotation3D,
  setWidthProfile,
  cutRegion,
  warpShape,
  bakePerspective,
  setCameraModifier,
  setTextAnimation,
  setTextStyle,
  findInDocument,
  listFilterPresets,
  applyFilterPresetTo,
  filterPresetOf,
  filterPresetPack,
  readFilterPresets,
  replaceInDocument,
  documentOutline,
  documentOutlineText,
  setTextField,
  type TextStyleInput,
  setModifier,
  createMask,
  createButton,
  setGuides,
  createLibraryFolder,
  renameLibraryFolder,
  deleteLibraryFolder,
  moveToLibraryFolder,
  addSwatch,
  editSwatch,
  applySwatch,
  spray,
  pencilPath,
  brushPath,
  setFillPicture,
  addPin,
  movePin,
  removePin,
  paintSkinWeights,
  setSkinWeights,
  getSkinWeights,
  breakApart,
  transformFrames,
  distributeToLayers,
  lipSync,
  wavLevels,
  wavVowels,
  setButtonStates,
  setSymbolScale9,
  setSymbolButton,
  setClipSound,
  addSymbolSound,
  removeSymbolSound,
  setButtonSound,
  setMaskStyle,
  addFilter,
  setFilter,
  removeFilter,
  animateFilter,
  releaseMask,
  reveal,
  addRect,
  addEllipse,
  addPath,
  addText,
  setAnchor,
  setKeyframe,
  describeProject,
  validateProject,
  compileShort,
  decompileProject,
  addShortObjects,
  setObjectNotes,
  setDocumentNotes,
  setSceneNotes,
  addMarker,
  updateMarker,
  removeMarker,
  type NotesPatch,
  buildCharacter,
  blinkKeys,
  walkCycleKeys,
  bounceInKeys,
  lipSyncTextKeys,
  twoLinkIK,
  type CharacterKey,
  type CharacterRig,
  type ShortObject,
  type WalkJoints,
  type Viseme,
  fadeIn,
  fadeOut,
  moveTo,
  motionPreset,
  saveMotionPreset,
  exportPresetPack,
  importPresetPack,
  BUILTIN_MOTION_PRESETS,
  setTrim,
  setTrimKeyframe,
  setRepeat,
  outlineStrokePath,
  blendPaths,
  drawOn,
  setCamera,
  panTo,
  zoomTo,
  templates,
  getTemplate,
  withScene,
  withSymbol,
  isolateScene,
  groupObjects,
  ungroupObjects,
  createSymbol,
  placeInstance,
  findObjects,
  updateObject,
  setStyle,
  duplicateObjects,
  arrangeObject,
  removeObjects,
  addScene,
  removeScene,
  reorderScene,
  setSceneDuration,
  setSceneTransition,
  addAudioTrack,
  addAudioClip,
  setTrackEffect,
  addBehavior,
  updateBehavior,
  removeBehavior,
  setVariable,
  removeVariable,
  addFrameLayer,
  addFrameKey,
  frameKeyAtTime,
  putInFrameKey,
  insertFrames,
  removeFrames,
  clearFrameKey,
  flipbook,
  shapeTween,
  removeShapeTween,
  addBone,
  setBoneSpring,
  attachToBone,
  poseIK,
  setBoneRotation,
  bindSkin,
  unbindSkin,
  convertToFrames as convertToFramesCore,
  resolveEasing,
  saveEase as saveEaseCore,
  deleteEase as deleteEaseCore,
  listEases,
  smoothShape,
  straightenShape,
  optimizeShape,
  expandFill,
  softenFillEdges,
  applyStroke,
  transferMotion,
  setAccessibility,
  type AccessibilityPatch,
  addCaptions,
  removeCaptions,
  type ShortDoc,
  addCodeSnippet,
  codeSnippetList,
} from '@savig/core';
import { checkShortDoc, checkProjectJson, formatSchemaIssues } from '@savig/core/schema';
import { renderContactSheet, CONTACT_SHEET_MAX, type Region } from '@savig/core/node';
import { renderFramePng, renderThumbnail, renderGif, renderSpriteSheet, renderTextureAtlas, renderAnimatedImage, renderFrameSequence, renderAnimatedSvgNode, renderCssSvgNode, traceImageObject, magicWandObject, migrateFile, installNodeTextMetrics, decodeVideo, readAnimateSource, animateName, renderVideo } from '@savig/core/node';
type VideoFormatName = 'mp4' | 'webm' | 'mov';
import { toBase64 } from './base64';

/** A find/find_replace tool's query fields. */
function findQueryOf(a: Record<string, unknown>): FindQuery {
  const q: FindQuery = { kind: a.kind as FindQuery['kind'], find: String(a.find ?? '') };
  for (const k of ['matchCase', 'wholeWord', 'regex'] as const) if (typeof a[k] === 'boolean') q[k] = a[k] as boolean;
  if (typeof a.tolerance === 'number') q.tolerance = a.tolerance;
  if (typeof a.sceneId === 'string') q.sceneId = a.sceneId;
  return q;
}

/** add_text's paragraph/character keys, applied with setTextStyle after the text exists. */
const RICH_TEXT_KEYS = ['width', 'align', 'lineHeight', 'paragraphSpacing', 'bold', 'italic', 'underline', 'letterSpacing'] as const;

// Break Apart measures and outlines text with resvg (the same fonts as the PNG renders).
installNodeTextMetrics();

/** A frame key argument: `keyId` (string) or a `time` inside the key's span; null when neither. */
function keyArg(a: Record<string, unknown>): string | number | null {
  if (typeof a.keyId === 'string' && a.keyId) return a.keyId;
  if (typeof a.time === 'number' && Number.isFinite(a.time)) return a.time;
  return null;
}

const FILTER_HELP =
  'kind: blur {blur px} | dropShadow {dx, dy, blur, opacity 0..1, color} | glow {blur, strength 0..10, opacity, color} | ' +
  'adjustColor {brightness, contrast, saturation (each -1..1), hue (-180..180 deg)} | ' +
  'bevel {blur, strength, distance, angle deg, type 0 inner/1 outer/2 full, knockout 0|1, color = highlight, shadowColor} | ' +
  'gradientGlow / gradientBevel {blur, strength, distance, angle, type, knockout, ramp: [{offset 0..1, color, opacity?}] (2..32 stops)} | ' +
  'colorTransform {redMultiplier, greenMultiplier, blueMultiplier, alphaMultiplier (each -10..10, default 1), redOffset, greenOffset, blueOffset, alphaOffset (each -255..255, default 0)}: each channel = value x multiplier + offset (Animate Advanced colour effect)';

/** A gradient filter's color ramp (2..32 stops). */
const RAMP_SCHEMA = {
  type: 'array',
  minItems: 2,
  maxItems: 32,
  items: {
    type: 'object',
    properties: { offset: { type: 'number', minimum: 0, maximum: 1 }, color: { type: 'string' }, opacity: { type: 'number', minimum: 0, maximum: 1 } },
    required: ['offset', 'color'],
  },
};

export interface Session {
  project: Project;
  currentSceneId?: string;
  /** Binary payloads (audio) of the opened .savig, written back on save. Absent = none. */
  binaries?: AssetBinaries;
  /** The .savig this session was opened from or last saved to; save_file's default path. */
  filePath?: string;
  /** Folder sandbox (roadmap 16): where file tools may read and write. The stdio server always
   *  sets it (default: its working folder); absent = unrestricted (library use and tests). */
  sandbox?: FileSandbox;
  /** Named undo stack (roadmap 15 slice 1): one entry per tool call that changed the document. */
  history?: HistoryEntry[];
  /** Redo stack: entries undone since the last edit, most recent last. */
  future?: HistoryEntry[];
  /** When set, object tools edit inside this library symbol instead of the current scene
   *  (edit_symbol / exit_symbol; roadmap 15 slice 2). */
  editingSymbolId?: string;
  /** Set by connect_editor (roadmap 15 slice 8): tools edit the desktop app's open document. */
  editor?: import('./editorLink').EditorLink;
}

/** Run `fn` on the objects the session is editing: inside the symbol being edited, otherwise the
 *  current scene (the root for a single-scene project). */
function scoped<T extends { project: Project }>(session: Session, fn: (p: Project) => T): T {
  if (session.editingSymbolId) return withSymbol(session.project, session.editingSymbolId, fn);
  return withScene(session.project, session.currentSceneId, fn);
}

/** A document state with the name of the tool call that LEFT it (undo restores it). */
export interface HistoryEntry {
  label: string;
  project: Project;
  currentSceneId?: string;
  binaries?: AssetBinaries;
  filePath?: string;
  /** The call swapped the whole document (open_file, new_short, load_*): undoing it also brings
   *  back the previous file binding. Other steps leave the binding alone, so undo never makes
   *  save_file forget where to write. */
  swapsFile?: boolean;
}

/** Undo depth: the oldest entries drop off past this. */
export const HISTORY_LIMIT = 100;

type Content =
  | { type: 'text'; text: string }
  | { type: 'image'; data: string; mimeType: string };
export interface ToolResult {
  content: Content[];
  isError?: boolean;
}

export interface ToolDef {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
  run(session: Session, args: Record<string, unknown>): ToolResult;
}

const text = (s: string): Content => ({ type: 'text', text: s });
const pngImage = (png: Uint8Array): Content => ({ type: 'image', data: toBase64(png), mimeType: 'image/png' });

/** The master-timeline time at which the current scene starts (0 for single-scene), so the
 *  thumbnail shows the scene the agent is currently editing. */
function currentSceneTime(session: Session): number {
  if (!session.project.scenes || !session.currentSceneId) return 0;
  const span = resolveTimeline(session.project).find((sp) => sp.scene.id === session.currentSceneId);
  return span ? span.start : 0;
}

/** Mutating-tool result: a status line + the current describe + a fresh thumbnail. */
export function edited(session: Session, status: string): ToolResult {
  // Sprung bones (spec 2026-11-14-bone-springs) follow the keyed motion: re-bake after every edit.
  session.project = bakeProjectSprings(session.project);
  const where = session.editingSymbolId ? `\n(Editing inside symbol "${session.editingSymbolId}"; exit_symbol to go back.)` : '';
  return { content: [text(`${status}${where}\n\n${describeProject(session.project)}`), pngImage(renderThumbnail(session.project, { time: currentSceneTime(session) }))] };
}

function validationText(project: Project): string {
  const issues = validateProject(project);
  if (issues.length === 0) return '✓ no validation issues';
  return issues.map((i) => `[${i.severity}] ${i.code}: ${i.message}`).join('\n');
}

// Parameter-position destructuring (not a local variable) so the dropped key's eslint
// no-unused-vars is covered by the shared `argsIgnorePattern: '^_'` rule — mirrors
// editor-state's audioSlice.ts `omitAudioTracks`/`omitClipTrackId`.
function omitAudioTracks({ audioTracks: _dropped, ...rest }: Project): Omit<Project, 'audioTracks'> {
  return rest;
}
function omitClipTrackId({ trackId: _t, ...rest }: Project['audioClips'][number]): Project['audioClips'][number] {
  return rest;
}

const obj = (properties: Record<string, unknown>, required: string[] = []): Record<string, unknown> => ({
  type: 'object',
  properties,
  required,
  additionalProperties: false,
});
const num = { type: 'number' };
const str = { type: 'string' };
const bool = { type: 'boolean' };
/** The 4 named easings (`EasingName`) — narrower than the engine's `Easing` type (which also
 *  accepts a cubic-bezier tuple, not expressible as a single MCP string arg). Used to validate
 *  the `blend` tool's optional `easing` input. */
const EASING_NAMES: EasingName[] = ['linear', 'easeIn', 'easeOut', 'easeInOut'];

/** SavigScript language cheat-sheet — embedded verbatim in every M9 interactivity tool's
 *  description (tool descriptions are the agent's manual; there is no other doc surface it sees). */
const SCRIPT_CHEATSHEET =
  'Expressions: numbers/strings/booleans, vars, time/sceneIndex/sceneTime/random(), mouseX/mouseY (pointer on the stage), ' +
  "xOf('objectId')/yOf('objectId') (sampled animated position — collision guards can read " +
  "keyframed objects directly), frameOf('instanceId') (the 1-based frame a symbol instance shows), " +
  "hitTest('a', 'b') (do two objects' drawn bounds overlap), " +
  '+ - * / % == != < <= > >= && || ?: — no loops/functions/member access; ≤500 chars.';

/** Optional frame-by-frame target on the add_* tools: with `layerId` + `time`, the new object is
 *  filed under the key that STARTS at `time` on that layer (created blank if none does), and its
 *  coordinates are read in the layer's space. */
const KEY_TARGET = { layerId: str, time: num };
const KEY_TARGET_DOC =
  ' Frame-by-frame: pass layerId + time to draw it on that frame of a frame layer (the key starting at `time` is created if missing; coordinates are layer-local).';

/** A data table from `path`, `text` or `columns` + `rows` (exactly one). */
function dataInput(session: Session, a: Record<string, unknown>, tool: string): { text?: string; fileName?: string; columns?: string[]; rows?: DataAsset['rows'] } {
  const given = [a.path, a.text, a.columns].filter((v) => v !== undefined).length;
  if (given !== 1) throw new Error('give exactly one of `path`, `text`, or `columns` + `rows`');
  if (typeof a.path === 'string') {
    const path = checkRead(session.sandbox, a.path, tool);
    return { text: readFileSync(path, 'utf8'), fileName: resolvePath(a.path) };
  }
  if (typeof a.text === 'string') return { text: a.text };
  return { columns: a.columns as string[], rows: a.rows as DataAsset['rows'] };
}

function addInScene(session: Session, a: Record<string, unknown>, build: (p: Project) => { project: Project; id: string }): { id: string; where: string } {
  const r = scoped(session, (p) => {
    const made = build(p);
    if (a.layerId === undefined) return made;
    if (typeof a.layerId !== 'string' || typeof a.time !== 'number') throw new Error('layerId needs a numeric time (seconds) too');
    const key = frameKeyAtTime(made.project, a.layerId, a.time);
    return { project: putInFrameKey(key.project, made.id, a.layerId, key.id), id: made.id };
  });
  session.project = r.project;
  return { id: r.id, where: a.layerId === undefined ? '' : ` on layer "${a.layerId as string}" at ${a.time as number}s` };
}

/** Forget the file binding: the document no longer comes from (or saves to) a .savig. */
function detachFile(session: Session): void {
  delete session.filePath;
  delete session.binaries;
}

function snapshot(session: Session, label: string, swapsFile?: boolean): HistoryEntry {
  const e: HistoryEntry = { label, project: session.project };
  if (swapsFile) e.swapsFile = true;
  if (session.currentSceneId !== undefined) e.currentSceneId = session.currentSceneId;
  if (session.binaries !== undefined) e.binaries = session.binaries;
  if (session.filePath !== undefined) e.filePath = session.filePath;
  return e;
}

function restore(session: Session, e: HistoryEntry, withFile = true): void {
  session.project = e.project;
  session.currentSceneId = e.currentSceneId;
  if (e.currentSceneId === undefined) delete session.currentSceneId;
  // Stay inside the edited symbol unless the restored document no longer has it.
  if (session.editingSymbolId && !e.project.assets.some((a) => a.id === session.editingSymbolId && a.kind === 'symbol')) delete session.editingSymbolId;
  if (!withFile) return;
  session.binaries = e.binaries;
  session.filePath = e.filePath;
  if (e.binaries === undefined) delete session.binaries;
  if (e.filePath === undefined) delete session.filePath;
}

/** The history name for a call: the tool plus the object(s) or file it targeted. */
export function historyLabel(name: string, a: Record<string, unknown>): string {
  const target =
    typeof a.objectId === 'string' ? a.objectId
      : typeof a.instanceId === 'string' ? a.instanceId
        : Array.isArray(a.ids) ? (a.ids as unknown[]).filter((x) => typeof x === 'string').join(', ')
          : Array.isArray(a.objectIds) ? (a.objectIds as unknown[]).filter((x) => typeof x === 'string').join(', ')
            : typeof a.id === 'string' ? a.id
              : typeof a.path === 'string' ? a.path
                : '';
  return target ? `${name} ${target}` : name;
}

/** Tools that run outside history: the history tools themselves, and save_file (it writes the
 *  document out but does not change it). */
const HISTORY_TOOLS = new Set(['undo', 'redo', 'history', 'save_file']);

/** Run a tool by name, recording a named undo step when it changed the document. The MCP server
 *  calls this (not `tool.run`) so every edit can be undone; errors leave history untouched. */
export function runTool(session: Session, name: string, args: Record<string, unknown>): ToolResult {
  const tool = tools.find((t) => t.name === name);
  if (!tool) return { content: [text(`Unknown tool: ${name}`)], isError: true };
  if (HISTORY_TOOLS.has(name)) return tool.run(session, args);
  const before = snapshot(session, historyLabel(name, args));
  let result: ToolResult;
  try {
    result = tool.run(session, args);
  } catch (e) {
    restore(session, before); // a throwing tool must not leave a half-applied edit
    throw e;
  }
  if (result.isError) {
    restore(session, before);
    return result;
  }
  const swapsFile = session.filePath !== before.filePath || session.binaries !== before.binaries;
  if (session.project !== before.project || swapsFile) {
    if (swapsFile) before.swapsFile = true;
    const history = [...(session.history ?? []), before];
    session.history = history.length > HISTORY_LIMIT ? history.slice(history.length - HISTORY_LIMIT) : history;
    session.future = [];
  }
  return result;
}

/** Resolve the save/open path the agent gave (relative = the server's working folder). */
function savigPath(p: string): string {
  const abs = resolvePath(p);
  return abs.toLowerCase().endsWith('.savig') ? abs : `${abs}.savig`;
}

// Sound sync, repeats and loops (roadmap 19), shared by the audio-clip tools.
const SOUND_PROPS = { sync: { type: 'string', enum: ['stream', 'event', 'start', 'stop'] }, repeat: num, loop: bool };
const SOUND_HELP =
  'sync: "stream" (default; follows the playhead), "event" (plays whole from its start, never from the middle), ' +
  '"start" (event, but not while the same sound plays) or "stop" (plays nothing; silences the same sound there). ' +
  'repeat: plays back to back (1 clears). loop: true repeats to the timeline\'s end.';
function soundArgs(a: Record<string, unknown>): { sync?: SoundSync; repeat?: number; loop?: boolean } {
  return {
    ...(typeof a.sync === 'string' ? { sync: a.sync as SoundSync } : {}),
    ...(typeof a.repeat === 'number' ? { repeat: a.repeat } : {}),
    ...(typeof a.loop === 'boolean' ? { loop: a.loop } : {}),
  };
}

function objectRows(rows: ReturnType<typeof findObjects>): string {
  if (rows.length === 0) return 'No matching objects.';
  return rows
    .map((r) => `${r.id} "${r.name}" (${r.kind}) z=${r.zOrder}${r.parentId ? ` parent=${r.parentId}` : ''}${r.hidden ? ' hidden' : ''}${r.locked ? ' locked' : ''}${r.tags ? ` tags=[${r.tags.join(', ')}]` : ''}${r.notes ? ` notes=${JSON.stringify(r.notes.length > 80 ? `${r.notes.slice(0, 79)}…` : r.notes)}` : ''}`)
    .join('\n');
}

const ARRANGE_OPS = ['front', 'forward', 'backward', 'back'] as const;

/** Preview options shared by the render tools (roadmap 15 slice 3). */
const PREVIEW_ARGS = {
  scene: { type: ['string', 'number'], description: 'A scene id or 0-based index: render only that scene, timed from its own start.' },
  region: obj({ x: num, y: num, width: num, height: num }, ['x', 'y', 'width', 'height']),
};
const PREVIEW_DOC =
  'scene (id or 0-based index) renders just that scene of a multi-scene project, with times from the scene\'s start; ' +
  'region { x, y, width, height } (artboard units) zooms in on part of the artboard.';

function previewOf(session: Session, a: Record<string, unknown>): { project: Project; note: string } {
  if (a.scene === undefined) return { project: session.project, note: '' };
  if (typeof a.scene !== 'string' && typeof a.scene !== 'number') throw new Error('scene must be a scene id or a 0-based index');
  const project = isolateScene(session.project, a.scene);
  return { project, note: ` (scene "${project.scenes![0].name}")` };
}

/** Characters (roadmap 15 slice 6): rigs built from parts on joints, plus timed performances. */
type Performance =
  | ({ kind: 'walk' } & WalkJoints & { start?: number; steps?: number; stepTime?: number; hipSwing?: number; kneeBend?: number; armSwing?: number; bob?: number })
  | { kind: 'blink'; slot: string; times: number[]; open?: string; closed?: string; hold?: number }
  | { kind: 'bounceIn'; at?: number; duration?: number; height?: number; squash?: number }
  | { kind: 'say'; slot: string; text: string; start?: number; rate?: number; names?: Partial<Record<Viseme, string>> };

function performanceKeys(p: Performance): CharacterKey[] {
  switch (p.kind) {
    case 'walk':
      return walkCycleKeys(p, p);
    case 'blink':
      return blinkKeys(p.slot, p.times, p);
    case 'bounceIn':
      return bounceInKeys(p);
    case 'say':
      return lipSyncTextKeys(p.slot, p.text, p);
    default:
      throw new Error(`add_character: unknown performance kind "${(p as { kind?: string }).kind}" (walk, blink, bounceIn, say)`);
  }
}

function addObjectsChecked(session: Session, tool: string, objects: ShortObject[]): ToolResult | undefined {
  const problems = checkShortDoc({ objects });
  if (problems.length) {
    return { isError: true, content: [text(`${tool}: the objects don't match the ShortDoc schema; nothing was added.\n${formatSchemaIssues(problems)}`)] };
  }
  session.project = scoped(session, (p) => ({ project: addShortObjects(p, objects) })).project;
  return undefined;
}

const point = obj({ x: num, y: num }, ['x', 'y']);

const characterTools: ToolDef[] = [
  {
    name: 'add_objects',
    description:
      'Add ShortDoc objects (the same JSON as load_dsl\'s `objects`: shapes, text, images, groups, instances of library symbols, frame layers, bones) to the CURRENT document, ' +
      'in the current scene or symbol, in front of what is there. Unlike load_dsl nothing is replaced. Ids already in use are refused.',
    inputSchema: obj({ objects: { type: 'array', items: { type: 'object' } } }, ['objects']),
    run(session, a) {
      const objects = a.objects as ShortObject[];
      const fail = addObjectsChecked(session, 'add_objects', objects);
      if (fail) return fail;
      return edited(session, `Added ${objects.length} object${objects.length === 1 ? '' : 's'}.\n${validationText(session.project)}`);
    },
  },
  {
    name: 'add_character',
    description:
      'Build a rigged character and add it to the current scene as one group. ' +
      'rig: { id (prefix for every id: "<id>:<joint|part>"), name?, pivot?: {x,y}, joints?: { <joint>: { parent?, pivot: {x,y}, name? } }, ' +
      'parts: [{ joint?, shape: <ShortDoc rect/ellipse/path/text with an id> }] (back to front), ' +
      'swaps?: { <slot>: { joint?, default, options: { <option>: <shape> } } } (one option shown at a time: mouths, eyes, hands) }. ' +
      'Joints become nested groups turning about their pivot (written in the character\'s drawing space). ' +
      'keys?: [{ t, joints?: { <joint>: { rotation?, x?, y?, scaleX?, scaleY? } }, swaps?: { <slot>: <option> }, root?: { …pose, opacity? }, easing? }] — ' +
      'each joint property and swap is keyed only at the keys that mention it, so independent motions merge; rotations are raw degrees (clockwise, 0 = rest). ' +
      'performances?: canned keys merged in: { kind: "walk", hipL, kneeL, hipR, kneeR, shoulderL?, shoulderR?, start?, steps?, stepTime?, hipSwing?, kneeBend?, armSwing?, bob? } | ' +
      '{ kind: "blink", slot, times: [s], open?, closed?, hold? } | { kind: "bounceIn", at?, duration?, height?, squash? } | ' +
      '{ kind: "say", slot, text, start?, rate?, names?: { rest|MBP|AI|E|O|U|FV: option } } (rough lip sync from text; mouth options named by viseme unless mapped). ' +
      'swapBlend?: cross-fade seconds (default 1/24). Use two_link_ik to pose a limb at a point.',
    inputSchema: obj(
      { rig: { type: 'object' }, keys: { type: 'array', items: { type: 'object' } }, performances: { type: 'array', items: { type: 'object' } }, swapBlend: num },
      ['rig'],
    ),
    run(session, a) {
      const keys = [...((a.keys as CharacterKey[] | undefined) ?? []), ...((a.performances as Performance[] | undefined) ?? []).flatMap(performanceKeys)];
      const group = buildCharacter(a.rig as CharacterRig, { keys, swapBlend: a.swapBlend as number | undefined });
      const fail = addObjectsChecked(session, 'add_character', [group]);
      if (fail) return fail;
      const n = (function count(o: ShortObject): number {
        return 1 + (o.type === 'group' ? o.children.reduce((s, c) => s + count(c), 0) : 0);
      })(group);
      return edited(session, `Added character "${group.id}" (${n} objects, ${keys.length} keys).\n${validationText(session.project)}`);
    },
  },
  {
    name: 'two_link_ik',
    description:
      'Two-segment inverse kinematics (an arm or leg that hangs straight down at rest): the rotations, in degrees, of the upper segment and of the lower one relative to it ' +
      'that put the end at target. bend: "left" or "right" of the root-to-target line picks the elbow/knee direction. Out-of-reach targets are reached for straight. ' +
      'Feed the angles to add_character keys (joints.<upper>.rotation, joints.<lower>.rotation). Changes nothing.',
    inputSchema: obj({ root: point, lengths: { type: 'array', items: num, minItems: 2, maxItems: 2 }, target: point, bend: { type: 'string', enum: ['left', 'right'] } }, ['root', 'lengths', 'target']),
    run(_session, a) {
      const [upper, lower] = twoLinkIK(a.root as { x: number; y: number }, a.lengths as [number, number], a.target as { x: number; y: number }, (a.bend as 'left' | 'right' | undefined) ?? 'left');
      const r = (v: number) => Math.round(v * 100) / 100;
      return { content: [text(`upper ${r(upper)}°, lower ${r(lower)}°`)] };
    },
  },
];

/** Notes, tags and timeline markers (roadmap 15 slice 7). */
const sceneRef = { type: ['string', 'number'], description: 'Scene id, name or 0-based index (default: the current scene).' };

function markerScene(session: Session, a: Record<string, unknown>): string | number | undefined {
  if (session.editingSymbolId) throw new Error('Markers belong to a scene timeline; exit_symbol first.');
  return (a.scene as string | number | undefined) ?? (session.project.scenes ? session.currentSceneId : undefined);
}

function notesPatch(a: Record<string, unknown>): NotesPatch {
  if (a.notes === undefined && a.tags === undefined) throw new Error('Give notes and/or tags (null or "" / [] clears).');
  return { notes: a.notes as string | null | undefined, tags: a.tags as string[] | null | undefined };
}

/** Live editor link (roadmap 15 slice 8). These two are async and run in editorLink.ts
 *  (dispatchTool); the entries here only list them. */
const editorLinkTools: ToolDef[] = [
  {
    name: 'connect_editor',
    description:
      'Work on the document open in the Savig desktop app instead of a private copy. The user must first turn on Help > Allow AI Agent Connections in the app. ' +
      'While connected, every tool reads the current document from the app and each edit lands there as one named History step ("Agent: …") the user can see and undo; ' +
      'undo / redo / history act on the app\'s History; open_file / save_file are refused (the user saves). Optional bridgeFile: path of the bridge info file (default ~/.savig/agent-bridge.json).',
    inputSchema: obj({ bridgeFile: str }),
    run() {
      return { isError: true, content: [text('connect_editor runs only through the MCP server.')] };
    },
  },
  {
    name: 'disconnect_editor',
    description: 'Stop editing the desktop app\'s document; the session keeps a local copy to keep working on or save_file.',
    inputSchema: obj({}),
    run() {
      return { isError: true, content: [text('disconnect_editor runs only through the MCP server.')] };
    },
  },
  {
    name: 'list_editor_documents',
    description:
      'After connect_editor: the documents open as tabs in the Savig desktop app (id, name, unsaved changes, which is in front). ' +
      'Tools edit the tab this session connected to; if the user brings another tab forward, tools stop with a note until switch_editor_document picks one.',
    inputSchema: obj({}),
    run() {
      return { isError: true, content: [text('list_editor_documents: connect_editor first.')] };
    },
  },
  {
    name: 'switch_editor_document',
    description: 'After connect_editor: bring the document tab `id` (from list_editor_documents) to the front in the app; tools then edit it.',
    inputSchema: obj({ id: str }, ['id']),
    run() {
      return { isError: true, content: [text('switch_editor_document: connect_editor first.')] };
    },
  },
];

const notesTools: ToolDef[] = [
  {
    name: 'set_notes',
    description:
      'Attach notes (free text: intent, TODOs, what a part is for) and tags (short labels like "hero", "background", "walk") for people and later agents; never drawn, left out of exports. ' +
      'objectId: an object in the current scene or symbol; scene (id, name or index) without objectId: that scene; neither: the whole document. ' +
      'A field left out is kept; null, "" or [] clears it. describe shows them; find_objects searches them (tag, text).',
    inputSchema: obj({ objectId: str, scene: sceneRef, notes: { type: ['string', 'null'] }, tags: { type: ['array', 'null'], items: str } }),
    run(session, a) {
      const patch = notesPatch(a);
      if (a.objectId !== undefined) {
        session.project = scoped(session, (p) => ({ project: setObjectNotes(p, a.objectId as string, patch) })).project;
        return { content: [text(`Updated notes on "${a.objectId}".`)] };
      }
      if (a.scene !== undefined) {
        session.project = setSceneNotes(session.project, a.scene as string | number, patch);
        return { content: [text(`Updated notes on scene ${JSON.stringify(a.scene)}.`)] };
      }
      session.project = setDocumentNotes(session.project, patch);
      return { content: [text('Updated the document notes.')] };
    },
  },
  {
    name: 'add_marker',
    description:
      'Name a moment on a timeline ("beat 1", "door slams", "line 2 starts"): a flag on the editor\'s timeline ruler. time in seconds on that scene\'s clock; scene defaults to the current one. ' +
      'Key things relative to it with marker times from describe. Not exported.',
    inputSchema: obj({ time: num, label: str, id: str, scene: sceneRef }, ['time', 'label']),
    run(session, a) {
      const r = addMarker(session.project, { time: a.time as number, label: a.label as string, id: a.id as string | undefined, scene: markerScene(session, a) });
      session.project = r.project;
      const warn = validateProject(session.project).find((i) => i.code === 'marker-out-of-range' && i.message.includes(`"${(a.label as string).trim()}"`));
      return { content: [text(`Added marker "${r.id}" at ${a.time}s.${warn ? ` Warning: ${warn.message}.` : ''}`)] };
    },
  },
  {
    name: 'update_marker',
    description: 'Move (time) or rename (label) a timeline marker, named by id or exact label.',
    inputSchema: obj({ marker: str, time: num, label: str, scene: sceneRef }, ['marker']),
    run(session, a) {
      session.project = updateMarker(session.project, a.marker as string, { time: a.time as number | undefined, label: a.label as string | undefined }, markerScene(session, a));
      return { content: [text(`Updated marker ${JSON.stringify(a.marker)}.`)] };
    },
  },
  {
    name: 'remove_marker',
    description: 'Remove a timeline marker, named by id or exact label.',
    inputSchema: obj({ marker: str, scene: sceneRef }, ['marker']),
    run(session, a) {
      session.project = removeMarker(session.project, a.marker as string, markerScene(session, a));
      return { content: [text(`Removed marker ${JSON.stringify(a.marker)}.`)] };
    },
  },
];

const ids = { type: 'array', items: str };

/** Groups and symbols (roadmap 15 slice 2). */
const groupTools: ToolDef[] = [
  {
    name: 'group',
    description:
      'Group top-level objects (groups nest) into a new group anchored at their bounding-box centre. Nothing moves. ' +
      'Move, rotate, scale or key the group to move them together. Optional id and name.',
    inputSchema: obj({ ids, id: str, name: str }, ['ids']),
    run(session, a) {
      let id = '';
      session.project = scoped(session, (p) => {
        const r = groupObjects(p, a.ids as string[], { id: a.id as string | undefined, name: a.name as string | undefined });
        id = r.id;
        return r;
      }).project;
      return edited(session, `Grouped ${(a.ids as string[]).join(', ')} as "${id}".`);
    },
  },
  {
    name: 'ungroup',
    description:
      'Dissolve groups: their children keep their look and move up a level. A group\'s own keyframes are dropped (its time-0 pose is baked in). Frame layers and bones can\'t be ungrouped.',
    inputSchema: obj({ ids }, ['ids']),
    run(session, a) {
      let freed: string[] = [];
      session.project = scoped(session, (p) => {
        const r = ungroupObjects(p, a.ids as string[]);
        freed = r.ids;
        return r;
      }).project;
      return edited(session, `Ungrouped ${(a.ids as string[]).join(', ')}; freed ${freed.join(', ') || 'nothing'}.`);
    },
  },
  {
    name: 'break_apart',
    description:
      'Break Apart (Flash Ctrl+B), one level per call: a group ungroups; a symbol instance becomes a group (same id, transform and animation) of independent, editable copies of the symbol\'s contents; ' +
      'a text of several characters becomes one text per character, each where it was drawn (spaces dropped; named after its letter); a one-character text becomes a filled outline shape (same id). ' +
      '`toShapes: true` takes texts straight to outlines. Frame layers, bones, masks, locked objects and texts on a path are skipped with a reason. Works in the current scene / symbol. Returns the new ids and any notes.',
    inputSchema: obj({ ids, toShapes: { type: 'boolean' } }, ['ids']),
    run(session, a) {
      let made: string[] = [];
      let notes: string[] = [];
      let skipped: { id: string; reason: string }[] = [];
      session.project = scoped(session, (p) => {
        const r = breakApart(p, a.ids as string[], { toShapes: a.toShapes === true });
        made = r.ids;
        notes = r.notes;
        skipped = r.skipped;
        return r;
      }).project;
      const extra = [...notes, ...skipped.map((x) => `Skipped "${x.id}": ${x.reason}.`)];
      return edited(session, `Broke apart ${(a.ids as string[]).join(', ')}; now ${made.join(', ')}.${extra.length ? ` ${extra.join(' ')}` : ''}`);
    },
  },
  {
    name: 'transform_frames',
    description:
      'Edit Multiple Frames: move, scale and rotate every drawing of frame-by-frame layer `layerId` across frames `first`..`last` (1-based, inclusive; default all) together, ' +
      'as if the whole flipbook were one picture. `dx`/`dy` move (layer coordinates), `scale` (uniform, default 1) and `rotation` (degrees, default 0) turn about (`originX`, `originY`), ' +
      'default the centre of those drawings\' combined box. Use it to reposition or resize a hand-drawn animation without redrawing each frame.',
    inputSchema: obj({ layerId: str, first: num, last: num, dx: num, dy: num, scale: num, rotation: num, originX: num, originY: num }, ['layerId']),
    run(session, a) {
      let ids: string[] = [];
      session.project = scoped(session, (p) => {
        const r = transformFrames(p, a.layerId as string, {
          first: a.first as number | undefined, last: a.last as number | undefined, dx: a.dx as number | undefined, dy: a.dy as number | undefined,
          scale: a.scale as number | undefined, rotation: a.rotation as number | undefined,
          originX: a.originX as number | undefined, originY: a.originY as number | undefined,
        });
        ids = r.ids;
        return r;
      }).project;
      return edited(session, `Transformed ${ids.length} drawing${ids.length === 1 ? '' : 's'} on "${a.layerId as string}": ${ids.join(', ')}.`);
    },
  },
  {
    name: 'distribute_to_layers',
    description:
      'Distribute to Layers: move objects out of their groups to the top level so each gets its own Layers row and timeline, keeping its look (group transforms are baked in, at the group\'s first frame if it is animated). ' +
      'Passing a group distributes its children and removes it; groups left empty go too. Each lands just above the top-level group it came from. Symbol instances with an automatic name take the symbol\'s name. ' +
      'Objects in frame-by-frame layers or under bones are skipped. Typical use: break_apart a text, then distribute_to_layers the letters.',
    inputSchema: obj({ ids }, ['ids']),
    run(session, a) {
      let moved: string[] = [];
      let skipped: { id: string; reason: string }[] = [];
      let notes: string[] = [];
      session.project = scoped(session, (p) => {
        const r = distributeToLayers(p, a.ids as string[]);
        moved = r.ids;
        skipped = r.skipped;
        notes = r.notes;
        return r;
      }).project;
      const extra = [...notes, ...skipped.map((x) => `Skipped "${x.id}": ${x.reason}.`)];
      return edited(session, `Distributed ${moved.join(', ')} to their own layers.${extra.length ? ` ${extra.join(' ')}` : ''}`);
    },
  },
  {
    name: 'create_symbol',
    description:
      'Convert top-level objects (with their group contents) into a reusable library symbol, leaving one instance where they were; it draws exactly as before. ' +
      'Then place_instance adds more copies, and edit_symbol changes every instance at once. Instances can be moved, scaled, keyed and time-remapped on their own. ' +
      'Optional symbolId, instanceId, name; button: true makes a button symbol (see set_button_states).',
    inputSchema: obj({ objectIds: ids, symbolId: str, instanceId: str, name: str, button: bool }, ['objectIds']),
    run(session, a) {
      if (session.editingSymbolId) {
        return { isError: true, content: [text('create_symbol: exit_symbol first; symbols are made from scene objects.')] };
      }
      let made = { symbolId: '', instanceId: '' };
      session.project = scoped(session, (p) => {
        const r = createSymbol(p, a.objectIds as string[], {
          symbolId: a.symbolId as string | undefined, instanceId: a.instanceId as string | undefined,
          name: a.name as string | undefined, button: a.button as boolean | undefined,
        });
        made = r;
        return r;
      }).project;
      return edited(session, `Created symbol "${made.symbolId}" with instance "${made.instanceId}".`);
    },
  },
  {
    name: 'place_instance',
    description:
      'Place another instance of a library symbol on top of the current scene (or inside the symbol being edited). ' +
      'x/y put the content\'s centre there; without them it sits where the symbol\'s content was drawn. Optional id and name.',
    inputSchema: obj({ symbolId: str, x: num, y: num, id: str, name: str }, ['symbolId']),
    run(session, a) {
      let id = '';
      session.project = scoped(session, (p) => {
        const r = placeInstance(p, a.symbolId as string, {
          id: a.id as string | undefined, name: a.name as string | undefined,
          x: a.x as number | undefined, y: a.y as number | undefined, insideSymbolId: session.editingSymbolId,
        });
        id = r.id;
        return r;
      }).project;
      return edited(session, `Placed instance "${id}" of "${a.symbolId as string}".`);
    },
  },
  {
    name: 'edit_symbol',
    description:
      'Edit inside a library symbol: from now on the object tools (add_*, set_keyframe, find_objects, update_object, set_style, group, …) work on the symbol\'s own timeline, ' +
      'and every instance shows the change. Coordinates are the symbol\'s own. exit_symbol returns to the scene.',
    inputSchema: obj({ symbolId: str }, ['symbolId']),
    run(session, a) {
      const id = a.symbolId as string;
      if (!session.project.assets.some((x) => x.id === id && x.kind === 'symbol')) {
        return { isError: true, content: [text(`edit_symbol: no symbol "${id}". describe lists the library.`)] };
      }
      session.editingSymbolId = id;
      return edited(session, `Now editing inside symbol "${id}".`);
    },
  },
  {
    name: 'exit_symbol',
    description: 'Stop editing inside a symbol; object tools work on the current scene again.',
    inputSchema: obj({}),
    run(session) {
      const was = session.editingSymbolId;
      delete session.editingSymbolId;
      return edited(session, was ? `Back in the scene (left symbol "${was}").` : 'Already editing the scene.');
    },
  },
];

/** Documents and editing existing objects (roadmap 15 slice 1). */
const documentTools: ToolDef[] = [
  {
    name: 'open_file',
    description:
      'Open a .savig file from disk as the working project (replaces it; undo brings the previous one back). ' +
      'The file is upgraded from older versions and checked exactly as the editor does. Relative paths are from the server\'s working folder. ' +
      'File tools only read inside the server\'s read folders and write inside its write folders (default: its working folder; --read-root / --write-root widen them). ' +
      'save_file later writes back to the same path by default.',
    inputSchema: obj({ path: str }, ['path']),
    run(session, a) {
      const path = resolvePath(a.path as string);
      let bytes: Uint8Array;
      try {
        bytes = new Uint8Array(readFileSync(checkRead(session.sandbox, path, 'open_file')));
      } catch (e) {
        if (/is outside the folders/.test((e as Error).message)) return { isError: true, content: [text((e as Error).message)] };
        return { isError: true, content: [text(`open_file: cannot read ${path}: ${(e as Error).message}`)] };
      }
      let file;
      try {
        file = loadSavig(bytes);
      } catch (e) {
        return { isError: true, content: [text(`open_file: ${path} is not a readable .savig: ${(e as Error).message}`)] };
      }
      session.project = file.project;
      session.currentSceneId = file.project.scenes?.[0]?.id;
      delete session.editingSymbolId;
      session.filePath = path;
      if (Object.keys(file.binaries).length) session.binaries = file.binaries;
      else delete session.binaries;
      const schema = checkProjectJson(JSON.parse(JSON.stringify(session.project)), 10);
      const schemaNote = schema.length ? `\nSchema problems (first ${schema.length}):\n${formatSchemaIssues(schema)}` : '';
      const versionNote = file.versionReport ? describeVersionReport(file.versionReport) : null;
      return edited(session, `Opened ${path}.${versionNote ? ` ${versionNote}` : ''}\n${validationText(session.project)}${schemaNote}`);
    },
  },
  {
    name: 'import_lottie',
    description:
      'Import a Lottie animation (bodymovin .json or a .lottie archive) from `path`, or Lottie JSON given as `json` (text or object). ' +
      'as "symbol" (default) adds it to the working project as one library symbol whose timeline is the animation\'s, and places an instance ' +
      'with the centre of the Lottie\'s stage at x/y (default: the artboard centre); ids are prefixed "lottie-" (or "lottie2-"…) so repeated imports never collide. ' +
      'as "document" replaces the working project with the animation (undo brings the previous one back). ' +
      'Shapes, paths, gradients, strokes, trims, transforms (with motion paths), precomps, parenting, mattes, masks, images and text carry over; ' +
      'anything that can\'t (expressions, merge paths, effects…) is listed as a warning.',
    inputSchema: obj({ path: str, json: {}, as: { type: 'string', enum: ['symbol', 'document'] }, x: num, y: num, name: str, id: str }),
    run(session, a) {
      if ((a.path === undefined) === (a.json === undefined)) {
        return { isError: true, content: [text('import_lottie: give exactly one of `path` or `json`')] };
      }
      let source: Uint8Array | string;
      if (a.path !== undefined) {
        const path = resolvePath(a.path as string);
        try {
          source = new Uint8Array(readFileSync(checkRead(session.sandbox, path, 'import_lottie')));
        } catch (e) {
          if (/is outside the folders/.test((e as Error).message)) return { isError: true, content: [text((e as Error).message)] };
          return { isError: true, content: [text(`import_lottie: cannot read ${path}: ${(e as Error).message}`)] };
        }
      } else source = typeof a.json === 'string' ? a.json : JSON.stringify(a.json);
      const fileName = typeof a.path === 'string' ? a.path.replace(/^.*[\\/]/, '').replace(/\.(json|lottie)$/i, '') : '';
      const name = (a.name as string | undefined) ?? (fileName || undefined);
      const warnText = (w: string[]) => (w.length ? `\nNot carried over:\n${w.map((m) => `- ${m}`).join('\n')}` : '');
      try {
        if (a.as === 'document') {
          const r = openLottie(source, name ? { name } : {});
          session.project = r.project;
          detachFile(session);
          session.currentSceneId = session.project.scenes?.[0]?.id;
          delete session.editingSymbolId;
          return edited(session, `Opened the Lottie "${r.project.meta.name}" as the working project.${warnText(r.warnings)}`);
        }
        let res: { symbolId: string; id: string; warnings: string[] } | undefined;
        session.project = scoped(session, (p) => {
          const r = importLottieInto(p, source, {
            x: a.x as number | undefined, y: a.y as number | undefined, id: a.id as string | undefined, ...(name ? { name } : {}),
          });
          res = r;
          return r;
        }).project;
        return edited(session, `Imported the Lottie as symbol "${res!.symbolId}" and placed instance "${res!.id}".${warnText(res!.warnings)}`);
      } catch (e) {
        return { isError: true, content: [text(`import_lottie: ${(e as Error).message}`)] };
      }
    },
  },
  {
    name: 'import_animate',
    description:
      'Import an Adobe Animate document from `path`: a .fla saved by Animate CS5 or later, an unpacked XFL folder, or its .xfl file. ' +
      'as "document" (default) replaces the working project with it (undo brings the previous one back); ' +
      'as "symbol" adds its main timeline to the working project as one library symbol (ids prefixed "fla-", "fla2-"…) and places an instance ' +
      'with the centre of its stage at x/y (default: the artboard centre). ' +
      'Layers (frame-by-frame where content changes), folders, guide and mask layers, shapes, rectangles and ovals, symbols with graphic/movie clip/button timing and 9-slice, ' +
      'classic tweens (eases, custom eases, rotation, colour effects, motion guides), bitmaps and bitmap fills, text and fields, scenes and the stage colour carry over; ' +
      'colour effects become a colorTransform filter. Anything else (sounds, ActionScript, shape tweens, instance filters…) is listed as a warning.',
    inputSchema: obj({ path: str, as: { type: 'string', enum: ['document', 'symbol'] }, x: num, y: num, name: str, id: str }),
    run(session, a) {
      if (typeof a.path !== 'string' || !a.path) return { isError: true, content: [text('import_animate: give `path`')] };
      const path = resolvePath(a.path);
      let source: ReturnType<typeof readAnimateSource>;
      try {
        source = readAnimateSource(checkRead(session.sandbox, path, 'import_animate'));
      } catch (e) {
        if (/is outside the folders/.test((e as Error).message)) return { isError: true, content: [text((e as Error).message)] };
        return { isError: true, content: [text(`import_animate: cannot read ${path}: ${(e as Error).message}`)] };
      }
      const name = (a.name as string | undefined) ?? (animateName(path) || undefined);
      const warnText = (w: string[]) => (w.length ? `\nNot carried over:\n${w.map((m) => `- ${m}`).join('\n')}` : '');
      try {
        if (a.as !== 'symbol') {
          const r = openAnimate(source, name ? { name } : {});
          session.project = r.project;
          detachFile(session);
          session.currentSceneId = session.project.scenes?.[0]?.id;
          delete session.editingSymbolId;
          return edited(session, `Opened the Animate document "${r.project.meta.name}" as the working project.${warnText(r.warnings)}`);
        }
        let res: { symbolId: string; id: string; warnings: string[] } | undefined;
        session.project = scoped(session, (p) => {
          const r = importAnimateInto(p, source, {
            x: a.x as number | undefined, y: a.y as number | undefined, id: a.id as string | undefined, ...(name ? { name } : {}),
          });
          res = r;
          return r;
        }).project;
        return edited(session, `Imported the Animate document as symbol "${res!.symbolId}" and placed instance "${res!.id}".${warnText(res!.warnings)}`);
      } catch (e) {
        return { isError: true, content: [text(`import_animate: ${(e as Error).message}`)] };
      }
    },
  },
  {
    name: 'import_psd',
    description:
      'Import a Photoshop document (.psd or .psb) from `path`. ' +
      'as "document" (default) replaces the working project with it at the canvas size (undo brings the previous one back); ' +
      'as "symbol" adds it to the working project as one still library symbol (ids prefixed "psd-", "psd2-"…) and places an instance ' +
      'with the centre of its canvas at x/y (default: the artboard centre). ' +
      'Each pixel layer becomes a bitmap where it sat, groups stay groups, and visibility, opacity (with fill opacity), blend modes and layer / group / clipping masks carry over ' +
      '(masks are baked into the bitmaps). Text layers stay pictures. Adjustment and fill layers, layer effects and vector masks are listed as warnings.',
    inputSchema: obj({ path: str, as: { type: 'string', enum: ['document', 'symbol'] }, x: num, y: num, name: str, id: str }),
    run(session, a) {
      if (typeof a.path !== 'string' || !a.path) return { isError: true, content: [text('import_psd: give `path`')] };
      const path = resolvePath(a.path);
      let bytes: Uint8Array;
      try {
        bytes = new Uint8Array(readFileSync(checkRead(session.sandbox, path, 'import_psd')));
      } catch (e) {
        if (/is outside the folders/.test((e as Error).message)) return { isError: true, content: [text((e as Error).message)] };
        return { isError: true, content: [text(`import_psd: cannot read ${path}: ${(e as Error).message}`)] };
      }
      const name = (a.name as string | undefined) ?? (path.replace(/^.*[\\/]/, '').replace(/\.(psd|psb)$/i, '') || undefined);
      const warnText = (w: string[]) => (w.length ? `\nNot carried over:\n${w.map((m) => `- ${m}`).join('\n')}` : '');
      try {
        if (a.as !== 'symbol') {
          const r = openPsd(bytes, name ? { name } : {});
          session.project = r.project;
          detachFile(session);
          delete session.currentSceneId;
          delete session.editingSymbolId;
          return edited(session, `Opened the Photoshop document "${r.project.meta.name}" (${r.project.objects.filter((o) => !o.isGroup).length} layer(s)) as the working project.${warnText(r.warnings)}`);
        }
        let res: { symbolId: string; id: string; warnings: string[] } | undefined;
        session.project = scoped(session, (p) => {
          const r = importPsdInto(p, bytes, {
            x: a.x as number | undefined, y: a.y as number | undefined, id: a.id as string | undefined, ...(name ? { name } : {}),
          });
          res = r;
          return r;
        }).project;
        return edited(session, `Imported the Photoshop document as symbol "${res!.symbolId}" and placed instance "${res!.id}".${warnText(res!.warnings)}`);
      } catch (e) {
        return { isError: true, content: [text(`import_psd: ${(e as Error).message}`)] };
      }
    },
  },
  {
    name: 'add_data_table',
    description:
      'Add a data table (roadmap 16) to the library, for bind_driver: a CSV / TSV / JSON file at `path`, CSV/TSV/JSON `text`, or `columns` + `rows`. ' +
      'JSON may be records ([{"year": 2020, "units": 4}]), rows with a header row, or an object of columns. The first CSV row names the columns; numbers become numbers. ' +
      'Returns the table id (default generated; give `id` to choose it).',
    inputSchema: obj({ path: str, text: str, columns: { type: 'array', items: str }, rows: { type: 'array', items: { type: 'array' } }, id: str, name: str }),
    run(session, a) {
      try {
        const input = dataInput(session, a, 'add_data_table');
        let id = '';
        session.project = scoped(session, (p) => {
          const r = addDataTable(p, { ...input, id: a.id as string | undefined, name: a.name as string | undefined });
          id = r.id;
          return r;
        }).project;
        const t = session.project.assets.find((x) => x.id === id) as DataAsset;
        return edited(session, `Added data table "${id}" (${t.name}): ${t.rows.length} rows, columns ${t.columns.join(', ')}.`);
      } catch (e) {
        return { isError: true, content: [text(`add_data_table: ${(e as Error).message}`)] };
      }
    },
  },
  {
    name: 'set_data_table',
    description: 'Replace a data table\'s rows (a re-import) from `path`, `text` or `columns` + `rows`; every property it drives, in every scene and symbol, re-bakes.',
    inputSchema: obj({ id: str, path: str, text: str, columns: { type: 'array', items: str }, rows: { type: 'array', items: { type: 'array' } }, name: str }, ['id']),
    run(session, a) {
      try {
        session.project = setDataTable(session.project, a.id as string, { ...dataInput(session, a, 'set_data_table'), name: a.name as string | undefined });
        return edited(session, `Updated data table "${a.id as string}".`);
      } catch (e) {
        return { isError: true, content: [text(`set_data_table: ${(e as Error).message}`)] };
      }
    },
  },
  {
    name: 'bind_driver',
    description:
      'Drive a numeric property of an object (x, y, scaleX, scaleY, rotation, opacity, skew, 3D rotation, width/height/radius/cornerRadius, polygon/star params) ' +
      'from a data-table column (`table` + `column`; rows every `every` seconds from `start`, default one per frame, or at `timeColumn`\'s seconds; `easing` between rows) ' +
      'or from audio loudness (`wavPath`, a WAV file starting at `start` seconds; the loudest frame = 1). value = offset + scale × source; ' +
      '`smoothing` averages over that many seconds; mode "add" adds to the property\'s own keys instead of replacing them. ' +
      'The values are baked into the property\'s keyframes (every export plays them) and re-bake when the table changes; the driven track can\'t be hand-keyed until unbind_driver.',
    inputSchema: obj({
      objectId: str, property: str, table: str, column: str, timeColumn: str, every: num, start: num,
      easing: { type: 'string', enum: ['linear', 'easeIn', 'easeOut', 'easeInOut'] }, wavPath: str,
      scale: num, offset: num, smoothing: num, mode: { type: 'string', enum: ['replace', 'add'] },
    }, ['objectId', 'property']),
    run(session, a) {
      const prop = a.property as AnimatableProperty;
      const shaping = { scale: a.scale as number | undefined, offset: a.offset as number | undefined, smoothing: a.smoothing as number | undefined, mode: a.mode as 'replace' | 'add' | undefined };
      try {
        if ((a.table === undefined) === (a.wavPath === undefined)) throw new Error('give a `table` + `column`, or a `wavPath`');
        let wav: Uint8Array | undefined;
        if (typeof a.wavPath === 'string') wav = new Uint8Array(readFileSync(checkRead(session.sandbox, a.wavPath, 'bind_driver')));
        session.project = scoped(session, (p) => ({
          project: wav
            ? bindAudioDriver(p, a.objectId as string, prop, { wav, start: a.start as number | undefined, ...shaping })
            : bindDataDriver(p, a.objectId as string, prop, {
                table: a.table as string, column: a.column as string, timeColumn: a.timeColumn as string | undefined,
                every: a.every as number | undefined, start: a.start as number | undefined, easing: a.easing as EasingName | undefined, ...shaping,
              }),
        })).project;
        return edited(session, `Drove ${prop} of "${a.objectId as string}".`);
      } catch (e) {
        return { isError: true, content: [text(`bind_driver: ${(e as Error).message.replace(/^savig\/core: /, '')}`)] };
      }
    },
  },
  {
    name: 'unbind_driver',
    description: 'Stop driving a property. Its baked keys stay as ordinary keys, or with `restore: true` its own keys from before it was driven come back.',
    inputSchema: obj({ objectId: str, property: str, restore: bool }, ['objectId', 'property']),
    run(session, a) {
      try {
        session.project = scoped(session, (p) => ({ project: unbindDriver(p, a.objectId as string, a.property as AnimatableProperty, { restore: a.restore === true }) })).project;
        return edited(session, `Unbound the ${a.property as string} driver of "${a.objectId as string}".`);
      } catch (e) {
        return { isError: true, content: [text(`unbind_driver: ${(e as Error).message.replace(/^savig\/core: /, '')}`)] };
      }
    },
  },
  {
    name: 'migrate_file',
    description:
      `Upgrade a .savig or project .json on disk to this Savig's file format (${FORMAT_VERSION}; Savig ${SAVIG_VERSION}) without opening it. ` +
      'In place unless output is given; an in-place upgrade across a major format keeps the old file as name.vNN.savig. ' +
      'check: true only reports the file\'s format and whether it needs upgrading. A file from a newer major is refused; one from a newer minor is left alone in place. ' +
      'Does not touch the working project.',
    inputSchema: obj({ path: str, output: str, check: bool }, ['path']),
    run(session, a) {
      try {
        // Reading needs a read root; rewriting in place (with its backup beside it) or writing
        // `output` needs a write root.
        const output = typeof a.output === 'string' && a.output ? a.output : undefined;
        const source = checkRead(session.sandbox, a.path as string, 'migrate_file');
        if (a.check !== true) checkWrite(session.sandbox, output ?? (a.path as string), 'migrate_file');
        const r = migrateFile(session.sandbox ? source : resolvePath(a.path as string), {
          ...(output ? { output: session.sandbox ? checkWrite(session.sandbox, output, 'migrate_file') : resolvePath(output) } : {}),
          ...(a.check === true ? { check: true } : {}),
        });
        return { content: [text(r.message)] };
      } catch (e) {
        const m = (e as Error).message;
        return { isError: true, content: [text(m.startsWith('migrate_file:') ? m : `migrate_file: ${m}`)] };
      }
    },
  },
  {
    name: 'save_file',
    description:
      'Save the working project as a .savig file the editor and desktop app open. path defaults to the file it was opened from or last saved to; ' +
      '".savig" is added when missing and missing folders are created. An existing file at the path is replaced.',
    inputSchema: obj({ path: str }),
    run(session, a) {
      const given = typeof a.path === 'string' && a.path ? a.path : session.filePath;
      if (!given) return { isError: true, content: [text('save_file: give a path (this project was not opened from a file).')] };
      const path = savigPath(given);
      let target: string;
      try {
        target = checkWrite(session.sandbox, path, 'save_file');
      } catch (e) {
        return { isError: true, content: [text((e as Error).message)] };
      }
      const bytes = saveSavig({ project: session.project, binaries: session.binaries ?? {} });
      mkdirSync(dirname(target), { recursive: true });
      writeFileSync(target, bytes);
      session.filePath = path;
      const issues = validateProject(session.project).filter((i) => i.severity === 'error');
      const warn = issues.length ? `\nNote: ${issues.length} validation error(s); run validate.` : '';
      return { content: [text(`Saved ${bytes.length} bytes to ${path}.${warn}`)] };
    },
  },
  {
    name: 'find_objects',
    description:
      'List objects in the current scene, back to front, as `id "name" (kind) z=… parent=…`. Filter by name (case-insensitive substring of the name or id), ' +
      'kind (vector, text, image, svg, symbol, group, frames, bone), parentId (direct children of a group, frame layer or bone), ' +
      'tag (objects carrying that tag) or text (substring of the name, id, notes or tags). Rows show tags and the start of any notes.',
    inputSchema: obj({ name: str, kind: str, parentId: str, tag: str, text: str }),
    run(session, a) {
      const rows = scoped(session, (p) => ({
        project: p,
        rows: findObjects(p, { name: a.name as string | undefined, kind: a.kind as string | undefined, parentId: a.parentId as string | undefined, tag: a.tag as string | undefined, text: a.text as string | undefined }),
      })).rows;
      return { content: [text(objectRows(rows))] };
    },
  },
  {
    name: 'update_object',
    description:
      'Change an existing object: name, hidden, locked, and its static base transform (x, y, rotation in degrees, scaleX, scaleY, opacity 0..1). ' +
      'A property that has keyframes keeps following them; use set_keyframe for those (the reply says which were shadowed).',
    inputSchema: obj({ objectId: str, name: str, hidden: bool, locked: bool, x: num, y: num, rotation: num, scaleX: num, scaleY: num, opacity: num }, ['objectId']),
    run(session, a) {
      const { objectId, ...patch } = a;
      let shadowed: string[] = [];
      session.project = scoped(session, (p) => {
        const r = updateObject(p, objectId as string, patch);
        shadowed = r.shadowed;
        return r;
      }).project;
      const note = shadowed.length ? ` Note: ${shadowed.join(', ')} ${shadowed.length === 1 ? 'has' : 'have'} keyframes, which still win; key them with set_keyframe.` : '';
      return edited(session, `Updated "${objectId as string}".${note}`);
    },
  },
  {
    name: 'set_style',
    description:
      'Restyle an existing shape or text: fill, stroke (CSS colors or "none"), strokeWidth, strokeLinecap (butt/round/square), strokeLinejoin (miter/round/bevel), ' +
      'strokeScale (shapes: how the stroke thickness follows the object\'s scale — normal, none = keeps its width, horizontal / vertical = follows one axis, hairline = always 1 px); ' +
      'text also takes fontSize, fontFamily, textAnchor (start/middle/end) and content. A new fill/stroke replaces that paint\'s gradient.',
    inputSchema: obj({
      objectId: str, fill: str, stroke: str, strokeWidth: num,
      strokeLinecap: { type: 'string', enum: ['butt', 'round', 'square'] }, strokeLinejoin: { type: 'string', enum: ['miter', 'round', 'bevel'] },
      strokeScale: { type: 'string', enum: ['normal', 'none', 'horizontal', 'vertical', 'hairline'] },
      fontSize: num, fontFamily: str, textAnchor: { type: 'string', enum: ['start', 'middle', 'end'] }, content: str,
    }, ['objectId']),
    run(session, a) {
      const { objectId, ...patch } = a;
      let animated: string[] = [];
      session.project = scoped(session, (p) => {
        const r = setStyle(p, objectId as string, patch);
        animated = r.animated;
        return r;
      }).project;
      const note = animated.length ? ` Note: ${animated.join(', ')} ${animated.length === 1 ? 'is' : 'are'} animated by a color track, which still wins over time.` : '';
      return edited(session, `Restyled "${objectId as string}".${note}`);
    },
  },
  {
    name: 'duplicate_objects',
    description:
      'Duplicate objects; a group, frame layer or bone brings its contents. Copies are named "<name> copy", offset by `offset` px (default 10) and stacked on top. ' +
      'Returns the new ids in the same order.',
    inputSchema: obj({ ids: { type: 'array', items: str }, offset: num }, ['ids']),
    run(session, a) {
      let made: string[] = [];
      session.project = scoped(session, (p) => {
        const r = duplicateObjects(p, a.ids as string[], { offset: a.offset as number | undefined });
        made = r.ids;
        return r;
      }).project;
      return edited(session, `Duplicated: ${(a.ids as string[]).map((id, i) => `${id} → ${made[i]}`).join(', ')}.`);
    },
  },
  {
    name: 'delete_objects',
    description: 'Delete objects from the current scene. A group, frame layer or bone takes its contents with it; assets nothing else uses are removed too.',
    inputSchema: obj({ ids: { type: 'array', items: str } }, ['ids']),
    run(session, a) {
      const ids = a.ids as string[];
      session.project = scoped(session, (p) => {
        const missing = ids.filter((id) => !p.objects.some((o) => o.id === id));
        if (missing.length) throw new Error(`No object ${missing.map((m) => `"${m}"`).join(', ')}. Use find_objects to see the ids.`);
        return { project: removeObjects(p, ids) };
      }).project;
      return edited(session, `Deleted ${ids.join(', ')}.`);
    },
  },
  {
    name: 'arrange',
    description: 'Restack an object: front, forward (one step up), backward (one step down) or back.',
    inputSchema: obj({ objectId: str, op: { type: 'string', enum: [...ARRANGE_OPS] } }, ['objectId', 'op']),
    run(session, a) {
      if (!ARRANGE_OPS.includes(a.op as (typeof ARRANGE_OPS)[number])) return { isError: true, content: [text(`arrange: op must be one of ${ARRANGE_OPS.join(', ')}`)] };
      session.project = scoped(session, (p) => ({ project: arrangeObject(p, a.objectId as string, a.op as (typeof ARRANGE_OPS)[number]) })).project;
      return edited(session, `Moved "${a.objectId as string}" ${a.op as string}.`);
    },
  },
  {
    name: 'undo',
    description: 'Undo the last change (or the last `steps` changes). Every tool call that changed the document is one step; see history.',
    inputSchema: obj({ steps: num }),
    run(session, a) {
      const steps = Math.max(1, Math.floor((a.steps as number | undefined) ?? 1));
      const undone: string[] = [];
      for (let i = 0; i < steps && session.history?.length; i++) {
        const prev = session.history.pop()!;
        session.future = [...(session.future ?? []), snapshot(session, prev.label, prev.swapsFile)];
        restore(session, prev, prev.swapsFile === true);
        undone.push(prev.label);
      }
      if (!undone.length) return { isError: true, content: [text('undo: nothing to undo.')] };
      return edited(session, `Undid: ${undone.join('; ')}.`);
    },
  },
  {
    name: 'redo',
    description: 'Redo the last undone change (or `steps` of them). Any new edit clears the redo list.',
    inputSchema: obj({ steps: num }),
    run(session, a) {
      const steps = Math.max(1, Math.floor((a.steps as number | undefined) ?? 1));
      const redone: string[] = [];
      for (let i = 0; i < steps && session.future?.length; i++) {
        const next = session.future.pop()!;
        session.history = [...(session.history ?? []), snapshot(session, next.label, next.swapsFile)];
        restore(session, next, next.swapsFile === true);
        redone.push(next.label);
      }
      if (!redone.length) return { isError: true, content: [text('redo: nothing to redo.')] };
      return edited(session, `Redid: ${redone.join('; ')}.`);
    },
  },
  {
    name: 'history',
    description: 'List the named changes you can undo (oldest first) and redo.',
    inputSchema: obj({}),
    run(session) {
      const h = session.history ?? [];
      const f = session.future ?? [];
      const lines = [h.length ? `Undo (oldest first):\n${h.map((e, i) => `${i + 1}. ${e.label}`).join('\n')}` : 'Nothing to undo.'];
      if (f.length) lines.push(`Redo (next first):\n${[...f].reverse().map((e, i) => `${i + 1}. ${e.label}`).join('\n')}`);
      return { content: [text(lines.join('\n\n'))] };
    },
  },
];

export const tools: ToolDef[] = [
  ...documentTools,
  ...groupTools,
  ...characterTools,
  ...notesTools,
  ...editorLinkTools,
  {
    name: 'new_short',
    description: 'Start a new, empty animated short (resets the working project). Sets artboard size and fps.',
    inputSchema: obj({ name: str, width: num, height: num, fps: num, loop: { type: 'boolean' } }),
    run(session, args) {
      session.project = createProject(args as Partial<Project['meta']>);
      detachFile(session);
      session.currentSceneId = session.project.scenes?.[0]?.id;
      delete session.editingSymbolId;
      return edited(session, 'Started a new short.');
    },
  },
  {
    name: 'load_dsl',
    description: 'Replace the working project with a compiled ShortDoc (declarative JSON: meta + rect/ellipse/path/text objects with style, base, and animate tracks). ' +
      'Frame-by-frame: an object { type: "frames", id?, x?, y?, end?, keys: [{ time, label?, tween?, objects: [shapes in layer space] }] } is a cel layer — each key shows its drawing until the next key (the last until end); ' +
      'tween: "shape" (or { easing, hints: [{ a: {x,y}, b: {x,y} }] }) on a key morphs its drawing into the next key\'s (shape tween; hints pin outline spots). ' +
      'Masks: any object (or frames layer) with `mask: true` is not drawn — its filled area reveals every object with `maskedBy: "<mask id>"`; animate the mask for wipes/reveals. ' +
      'Filters: `filters: [{ kind: "blur"|"dropShadow"|"glow"|"adjustColor", id?, color?, enabled?, <param>: number, animate?: { <param>: [{ t, value, easing? }] } }]` on any object or frames layer, applied in order ' +
      '(blur: blur; dropShadow: dx, dy, blur, opacity, color; glow: blur, strength, opacity, color; adjustColor: brightness, contrast, saturation (-1..1), hue (deg)). ' +
      'Bones: { type: "bone", id?, x, y, length, angle? (deg, 0 = right, 90 = down), min?, max?, pinned?, base?: { rotation }, animate?: { rotation: [{ t, value, easing? }] }, children: [child bones | shapes] } is an armature tree — ' +
      'a child bone without x/y starts at its parent\'s tip; child shapes are attached drawings, written in REST-pose artboard coordinates; rotation (deg away from rest) is the pose. ' +
      'Skinning: a TOP-LEVEL rect/ellipse/path with an id and `skin: ["boneId", …]` is bent smoothly by those bones (a tail, tentacle, soft limb) instead of moving rigidly; write it in rest-pose coordinates. ' +
      'Skew: `base: { skewX, skewY }` (degrees, ±85) shears any object about its anchor; `animate: { skewX: [...] }` keys it. ' +
      '3D rotation: `base: { rotationX, rotationY }` (degrees) turns any object in depth about its anchor (orthographic; rotationY 180 = its back); `animate: { rotationY: [{ t: 0, value: 0 }, { t: 1, value: 360 }] }` flips it. ' +
      'Images: { type: "image", src: "data:image/png;base64,…", x, y, width?, height? } places a bitmap (top-left at x,y; natural size by default). Any object may carry `guide: true` (editor-only reference, never exported). ' +
      'Groups: { type: "group", id?, name?, anchor?, base?, animate?, children: [objects in the group\'s space] } moves its children as one. ' +
      'Symbols: top-level `symbols: [{ id, name?, button?, objects: [...] }]` are drawn once; { type: "instance", symbol: "<id>", id?, x?, y?, base?, animate? } places one (x/y = where the content\'s centre goes); a symbol may place symbols listed before it. ' +
      'Any object or frame layer may carry `blend: "multiply"` (or screen, overlay, darken, lighten, color-dodge, color-burn, hard-light, soft-light, difference, exclusion, hue, saturation, color, luminosity) — how it combines with what is beneath (set_blend_mode also takes group ids; a group blends as one).',
    inputSchema: obj({ doc: { type: 'object' } }, ['doc']),
    run(session, args) {
      // Schema first (roadmap 15 slice 4): a malformed doc fails with pointed errors, unloaded.
      const problems = checkShortDoc(args.doc);
      if (problems.length) {
        return { isError: true, content: [text(`load_dsl: the doc doesn't match the ShortDoc schema; nothing was loaded.\n${formatSchemaIssues(problems)}`)] };
      }
      session.project = compileShort(args.doc as ShortDoc);
      detachFile(session);
      session.currentSceneId = session.project.scenes?.[0]?.id;
      delete session.editingSymbolId;
      return edited(session, `Loaded DSL.\n${validationText(session.project)}`);
    },
  },
  {
    name: 'add_rect',
    description: 'Add a rectangle at (x,y) with width/height. Optional id and fill/stroke/strokeWidth.' + KEY_TARGET_DOC,
    inputSchema: obj({ x: num, y: num, width: num, height: num, id: str, fill: str, stroke: str, strokeWidth: num, ...KEY_TARGET }, ['x', 'y', 'width', 'height']),
    run(session, a) {
      const r = addInScene(session, a, (p) =>
        addRect(p, { x: a.x as number, y: a.y as number, width: a.width as number, height: a.height as number, id: a.id as string | undefined, style: styleFrom(a) }),
      );
      return edited(session, `Added rect "${r.id}"${r.where}.`);
    },
  },
  {
    name: 'add_ellipse',
    description: 'Add an ellipse whose bounding box is (x,y,width,height). Optional id and fill/stroke/strokeWidth.' + KEY_TARGET_DOC,
    inputSchema: obj({ x: num, y: num, width: num, height: num, id: str, fill: str, stroke: str, strokeWidth: num, ...KEY_TARGET }, ['x', 'y', 'width', 'height']),
    run(session, a) {
      const r = addInScene(session, a, (p) =>
        addEllipse(p, { x: a.x as number, y: a.y as number, width: a.width as number, height: a.height as number, id: a.id as string | undefined, style: styleFrom(a) }),
      );
      return edited(session, `Added ellipse "${r.id}"${r.where}.`);
    },
  },
  {
    name: 'add_text',
    description:
      'Add a text object (title/caption/paragraph) at (x,y) = its top-left. Optional fontSize, fontFamily, fill, stroke, textAnchor (start/middle/end), id. ' +
      'Paragraph text: `width` wraps lines at that many px, `align` left|center|right|justify, `lineHeight` (x font size, default 1.2), `paragraphSpacing` (px between "\\n" paragraphs), ' +
      '`bold`, `italic`, `underline`, `letterSpacing` (px). Style part of the text afterwards with set_text_style.' + KEY_TARGET_DOC,
    inputSchema: obj({
      content: str, x: num, y: num, fontSize: num, fontFamily: str, fill: str, stroke: str, textAnchor: { type: 'string', enum: ['start', 'middle', 'end'] }, id: str,
      width: num, align: { type: 'string', enum: ['left', 'center', 'right', 'justify'] }, lineHeight: num, paragraphSpacing: num, bold: bool, italic: bool, underline: bool, letterSpacing: num,
      ...KEY_TARGET,
    }, ['content', 'x', 'y']),
    run(session, a) {
      const r = addInScene(session, a, (p) =>
        addText(p, {
          content: a.content as string,
          x: a.x as number,
          y: a.y as number,
          fontSize: a.fontSize as number | undefined,
          fontFamily: a.fontFamily as string | undefined,
          fill: a.fill as string | undefined,
          stroke: a.stroke as string | undefined,
          textAnchor: a.textAnchor as 'start' | 'middle' | 'end' | undefined,
          id: a.id as string | undefined,
        }),
      );
      const rich = Object.fromEntries(RICH_TEXT_KEYS.map((k) => [k, a[k]]).filter(([, v]) => v !== undefined));
      if (Object.keys(rich).length) session.project = scoped(session, (p) => ({ project: setTextStyle(p, r.id, rich as TextStyleInput) })).project;
      return edited(session, `Added text "${r.id}"${r.where}.`);
    },
  },
  {
    name: 'add_path',
    description:
      'Add a vector path object. `path` = { nodes: [{ anchor: {x,y}, in?: {x,y}, out?: {x,y} }, …], closed } — ' +
      'anchors in artboard coords, in/out bezier handles as offsets from the anchor (absent = corner). ' +
      'Geometry is normalized to the bbox origin with the object base at the bbox top-left. Optional id and fill/stroke/strokeWidth.' + KEY_TARGET_DOC,
    inputSchema: obj({ path: { type: 'object' }, id: str, fill: str, stroke: str, strokeWidth: num, ...KEY_TARGET }, ['path']),
    run(session, a) {
      // Sanitize the raw agent-supplied structure (blend-count precedent): the MCP input schema
      // only enforces "object", and a nodes-less path would reach pathBounds as a raw TypeError.
      const path = a.path as Partial<PathData> | undefined;
      if (!path || !Array.isArray(path.nodes) || path.nodes.length < 2) {
        return { isError: true, content: [text('add_path: path.nodes must be an array of at least 2 { anchor: {x,y} } nodes')] };
      }
      const r = addInScene(session, a, (p) =>
        addPath(p, { path: path as PathData, id: a.id as string | undefined, style: styleFrom(a) }),
      );
      return edited(session, `Added path "${r.id}"${r.where}.`);
    },
  },
  {
    name: 'pencil_path',
    description:
      'Pencil tool: draw a freehand line `points` [{x,y}…] (artboard coords, e.g. a sampled hand-drawn stroke) and let Savig clean it up into a stroked path, like the editor\'s Pencil. ' +
      '`mode` "smooth" (default) fits a few clean Bézier curves, keeping sharp corners; "straighten" makes straight segments and recognizes shapes (a loop near an oval becomes an ellipse or circle, ' +
      'three corners a triangle, four near-right corners a rectangle; a nearly level/45° line snaps; `recognizeShapes: false` turns that off); "ink" keeps the hand-drawn wobble. ' +
      '`tolerance` px loosens or tightens the fit (defaults ink 0.75, smooth 3, straighten 6). Stroke `stroke` (hex, default #000000), `strokeWidth` (default 2); `fill` applies only to a closed result. ' +
      'Returns the new path id and the shape it became.' + KEY_TARGET_DOC,
    inputSchema: obj({
      points: { type: 'array', items: obj({ x: num, y: num }, ['x', 'y']) },
      mode: { type: 'string', enum: ['smooth', 'straighten', 'ink'] }, tolerance: num, recognizeShapes: { type: 'boolean' },
      stroke: str, strokeWidth: num, fill: str, id: str, name: str, ...KEY_TARGET,
    }, ['points']),
    run(session, a) {
      if (!Array.isArray(a.points)) return { isError: true, content: [text('pencil_path: points must be an array of { x, y }')] };
      let made: { shape: string; nodes: number } = { shape: '', nodes: 0 };
      const r = addInScene(session, a, (p) => {
        const out = pencilPath(p, {
          points: a.points as { x: number; y: number }[], mode: a.mode as 'smooth' | 'straighten' | 'ink' | undefined,
          tolerance: a.tolerance as number | undefined, recognizeShapes: a.recognizeShapes as boolean | undefined,
          stroke: a.stroke as string | undefined, strokeWidth: a.strokeWidth as number | undefined, fill: a.fill as string | undefined,
          id: a.id as string | undefined, name: a.name as string | undefined,
        });
        made = out;
        return out;
      });
      return edited(session, `Drew pencil path "${r.id}"${r.where}: ${made.shape} with ${made.nodes} nodes.`);
    },
  },
  {
    name: 'brush_path',
    description:
      'Brush tool: paint a stroke along `points` [{x,y,pressure?}…] (artboard coords; pressure 0..1, default 0.5) with a brush, like the editor\'s Brush. ' +
      '`brush` names one: Pen (default, 2px), Fineliner, Marker, Inker (tapered, pressure), Soft brush (tapered, pressure), Ribbon (long tapers). ' +
      'Override `size` (px), `smoothing` 0..1, `taperIn`/`taperOut` 0..0.5 (fraction of the stroke), `usePressure`, `pressureSensitivity` 0..1; `color` hex (default #000000). ' +
      'A plain brush gives a round-capped stroked path; tapers or pressure bake it to a filled outline. Returns the new id. ' +
      'Symmetry brush: `symmetry` { mode: mirror | rotate | kaleidoscope, cx, cy (centre, default the artboard centre), copies ' +
      '(rotate / kaleidoscope, 2..24, default 6, the drawn stroke included; kaleidoscope mirrors each), angle (mirror line in degrees, ' +
      'default 90 = vertical) } paints every copy and groups them ("Symmetry"); the returned id is the group.' + KEY_TARGET_DOC,
    inputSchema: obj({
      points: { type: 'array', items: obj({ x: num, y: num, pressure: num }, ['x', 'y']) },
      brush: str, size: num, smoothing: num, taperIn: num, taperOut: num, usePressure: bool, pressureSensitivity: num,
      color: str, id: str, name: str,
      symmetry: obj({ mode: str, cx: num, cy: num, copies: num, angle: num }, ['mode']),
      ...KEY_TARGET,
    }, ['points']),
    run(session, a) {
      if (!Array.isArray(a.points)) return { isError: true, content: [text('brush_path: points must be an array of { x, y }')] };
      let outline = false;
      let copies = 0;
      const r = addInScene(session, a, (p) => {
        if (a.symmetry !== undefined) {
          const out = brushSymmetric(p, {
            points: a.points as { x: number; y: number; pressure?: number }[], brush: a.brush as string | undefined,
            size: a.size as number | undefined, smoothing: a.smoothing as number | undefined,
            taperIn: a.taperIn as number | undefined, taperOut: a.taperOut as number | undefined,
            usePressure: a.usePressure as boolean | undefined, pressureSensitivity: a.pressureSensitivity as number | undefined,
            color: a.color as string | undefined, id: a.id as string | undefined, name: a.name as string | undefined,
            symmetry: a.symmetry as BrushSymmetryInput,
          });
          outline = out.outline;
          copies = out.ids.length;
          return out;
        }
        const out = brushPath(p, {
          points: a.points as { x: number; y: number; pressure?: number }[], brush: a.brush as string | undefined,
          size: a.size as number | undefined, smoothing: a.smoothing as number | undefined,
          taperIn: a.taperIn as number | undefined, taperOut: a.taperOut as number | undefined,
          usePressure: a.usePressure as boolean | undefined, pressureSensitivity: a.pressureSensitivity as number | undefined,
          color: a.color as string | undefined, id: a.id as string | undefined, name: a.name as string | undefined,
        });
        outline = out.outline;
        return out;
      });
      if (copies) return edited(session, `Painted ${copies} symmetric brush strokes, grouped as "${r.id}"${r.where}${outline ? ' (filled outlines)' : ''}.`);
      return edited(session, `Painted brush stroke "${r.id}"${r.where}${outline ? ' (filled outline)' : ''}.`);
    },
  },
  {
    name: 'deco_fill',
    description:
      'Deco fill (like the editor\'s Shape > Deco Fill…): fill an area with copies of a drawing, grouped as one object ("Deco grid" / "Deco vine"). ' +
      '`kind`: grid (rows and columns), brick (every other row shifted half a step) or vine (branching stems with leaves and flowers). ' +
      'Area: `area` { x, y, width, height }, or `inObject` (an object id: its box, and a vector drawing keeps only copies inside its outline); absent = the artboard. ' +
      '`grid` { spacingX, spacingY (px, default 24), rotation (degrees), scale, jitter (0..1 scatter), seed }. ' +
      '`vine` { startX, startY (default bottom middle), segment (px, default 24), branchAngle (degrees, 35), branchChance (0..1, 0.3), length (segments per stem, 24), leafEvery, scale, flowers (bool, default true), seed }. ' +
      '`symbolId` repeats a library symbol (the tile, or the vine\'s leaf), `flowerSymbolId` the vine\'s flower; absent = built-in drawings in `color`. ' +
      'The same seed gives the same fill. Returns the group id and how many copies.' + KEY_TARGET_DOC,
    inputSchema: obj({
      kind: str,
      area: obj({ x: num, y: num, width: num, height: num }, ['x', 'y', 'width', 'height']),
      inObject: str,
      grid: obj({ spacingX: num, spacingY: num, rotation: num, scale: num, jitter: num, seed: num }),
      vine: obj({ startX: num, startY: num, segment: num, branchAngle: num, branchChance: num, length: num, leafEvery: num, scale: num, flowers: bool, seed: num }),
      symbolId: str, flowerSymbolId: str, color: str, id: str, name: str,
      ...KEY_TARGET,
    }, ['kind']),
    run(session, a) {
      let count = 0;
      const r = addInScene(session, a, (p) => {
        const out = decoFill(p, a as unknown as DecoFillInput);
        count = out.count;
        return out;
      });
      return edited(session, `Deco fill "${r.id}": ${count} copies${r.where}.`);
    },
  },
  {
    name: 'set_bitmap_fill',
    description:
      'Bitmap fill: fill shape `id` (rect, ellipse or path) with library picture `imageId` (from add_image), tiled at its natural size in the shape\'s own space. ' +
      '`x`/`y` move the tiles, `rotation` (degrees) turns them, `scale` (0.01–100) sizes them. `imageId: null` goes back to the plain fill. ' +
      'Wins over the fill color and gradient; not keyed. Lottie export draws the plain fill instead.',
    inputSchema: obj({ id: str, imageId: { type: ['string', 'null'] }, x: num, y: num, rotation: num, scale: num }, ['id', 'imageId']),
    run(session, a) {
      session.project = scoped(session, (p) => ({
        project: setFillPicture(p, a.id as string, a.imageId === null ? null : {
          imageId: a.imageId as string,
          ...(a.x !== undefined ? { x: a.x as number } : {}),
          ...(a.y !== undefined ? { y: a.y as number } : {}),
          ...(a.rotation !== undefined ? { rotation: a.rotation as number } : {}),
          ...(a.scale !== undefined ? { scale: a.scale as number } : {}),
        }),
      })).project;
      return edited(session, a.imageId === null ? `"${a.id}" is back to its plain fill.` : `"${a.id}" is filled with picture "${a.imageId}".`);
    },
  },
  {
    name: 'magic_wand',
    description:
      'Magic Wand: cut the area of similar color around pixel (`x`, `y`) of image object `id` (picture pixels, 0,0 = its top-left) out as a new shape laid exactly over the picture, ' +
      'with the picture\'s transform and animation. `fill` "picture" (default: a bitmap fill of the same picture, so it shows the same pixels) or "color" (the area\'s average color). ' +
      '`tolerance` 0–100 (default 15), `contiguous` (default true; false takes every matching pixel), `curveFit` pixels | tight (default) | normal | smooth. Returns the new id.',
    inputSchema: obj({
      id: str, x: num, y: num, fill: { type: 'string', enum: ['picture', 'color'] }, tolerance: num, contiguous: bool,
      curveFit: { type: 'string', enum: ['pixels', 'tight', 'normal', 'smooth'] }, newId: str,
    }, ['id', 'x', 'y']),
    run(session, a) {
      let info = { id: '', area: 0, color: '' };
      session.project = scoped(session, (p) => {
        const r = magicWandObject(p, a.id as string, {
          x: a.x as number, y: a.y as number, fill: a.fill as 'picture' | 'color' | undefined,
          tolerance: a.tolerance as number | undefined, contiguous: a.contiguous as boolean | undefined,
          curveFit: a.curveFit as TraceCurveFit | undefined, id: a.newId as string | undefined,
        });
        info = r;
        return { project: r.project };
      }).project;
      return edited(session, `Cut out "${info.id}" from "${a.id}": ${info.area} px² around ${info.color}.`);
    },
  },
  {
    name: 'add_line',
    description:
      'Add a straight stroked line from (x1,y1) to (x2,y2) — the primitive for stick figures, limbs, ' +
      'ground lines, connectors. Visible by default (black 4px round-cap stroke); override with stroke/strokeWidth. Optional id.' + KEY_TARGET_DOC,
    inputSchema: obj({ x1: num, y1: num, x2: num, y2: num, id: str, stroke: str, strokeWidth: num, ...KEY_TARGET }, ['x1', 'y1', 'x2', 'y2']),
    run(session, a) {
      const path: PathData = {
        closed: false,
        nodes: [
          { anchor: { x: a.x1 as number, y: a.y1 as number } },
          { anchor: { x: a.x2 as number, y: a.y2 as number } },
        ],
      };
      const r = addInScene(session, a, (p) =>
        addPath(p, {
          path,
          id: a.id as string | undefined,
          style: {
            fill: 'none',
            stroke: (a.stroke as string | undefined) ?? '#000000',
            strokeWidth: (a.strokeWidth as number | undefined) ?? 4,
            strokeLinecap: 'round',
          },
        }),
      );
      return edited(session, `Added line "${r.id}"${r.where}.`);
    },
  },
  {
    name: 'add_frame_layer',
    description:
      'Add a frame-by-frame (cel) layer — Flash-style: each key shows its own drawing from its time until the next key, the last one until `end`. ' +
      '`keys` = start times in seconds (frame-snapped; default one key at 0), optional `labels` parallel to it. `end` defaults to one frame past the last key. ' +
      'The layer sits at (x,y) (default 0,0); drawings filed under it use layer-local coordinates. Draw into it with add_rect/add_ellipse/add_path/add_line/add_text + layerId/time, or lay existing drawings out with flipbook.',
    inputSchema: obj({ id: str, name: str, x: num, y: num, keys: { type: 'array', items: num }, labels: { type: 'array', items: str }, end: num }),
    run(session, a) {
      const times = (a.keys as number[] | undefined) ?? [];
      const labels = (a.labels as string[] | undefined) ?? [];
      const r = scoped(session, (p) =>
        addFrameLayer(p, {
          id: a.id as string | undefined,
          name: a.name as string | undefined,
          x: a.x as number | undefined,
          y: a.y as number | undefined,
          end: a.end as number | undefined,
          keys: times.length ? times.map((time, i) => ({ time, label: labels[i] })) : undefined,
        }),
      );
      session.project = r.project;
      return edited(session, `Added frame layer "${r.id}".`);
    },
  },
  {
    name: 'add_frame_key',
    description:
      'Add a key on a frame layer at `time` (seconds). Blank by default (F7); copy_previous = true starts it with a copy of the drawing shown just before (F6), ready to tweak. ' +
      'The new key holds until the next key (or the layer end — a key past the end extends the layer). Optional label and id.',
    inputSchema: obj({ layerId: str, time: num, label: str, id: str, copy_previous: bool }, ['layerId', 'time']),
    run(session, a) {
      const r = scoped(session, (p) =>
        addFrameKey(p, a.layerId as string, { time: a.time as number, label: a.label as string | undefined, id: a.id as string | undefined, copyPrevious: a.copy_previous === true }),
      );
      session.project = r.project;
      return edited(session, `Added ${a.copy_previous === true ? 'copied' : 'blank'} key "${r.id}" at ${a.time}s on "${a.layerId}".`);
    },
  },
  {
    name: 'insert_frames',
    description: 'F5 on a frame layer: hold the drawing at `time` for `count` more frames (default 1); later keys and the layer end shift right.',
    inputSchema: obj({ layerId: str, time: num, count: num }, ['layerId', 'time']),
    run(session, a) {
      session.project = scoped(session, (p) => ({
        project: insertFrames(p, a.layerId as string, a.time as number, (a.count as number | undefined) ?? 1),
      })).project;
      return edited(session, `Inserted ${(a.count as number | undefined) ?? 1} frame(s) at ${a.time}s on "${a.layerId}".`);
    },
  },
  {
    name: 'remove_frames',
    description:
      'Shift+F5 on a frame layer: remove `count` frames at `time` (default 1); later keys and the end shift left. A key whose hold shrinks to nothing is dropped with its drawing. Errors when impossible.',
    inputSchema: obj({ layerId: str, time: num, count: num }, ['layerId', 'time']),
    run(session, a) {
      session.project = scoped(session, (p) => ({
        project: removeFrames(p, a.layerId as string, a.time as number, (a.count as number | undefined) ?? 1),
      })).project;
      return edited(session, `Removed ${(a.count as number | undefined) ?? 1} frame(s) at ${a.time}s on "${a.layerId}".`);
    },
  },
  {
    name: 'clear_frame_key',
    description: 'Shift+F6 on a frame layer: delete key `keyId` and its drawing; the previous key then holds across its frames. The only key is kept but emptied.',
    inputSchema: obj({ layerId: str, keyId: str }, ['layerId', 'keyId']),
    run(session, a) {
      session.project = scoped(session, (p) => ({
        project: clearFrameKey(p, a.layerId as string, a.keyId as string),
      })).project;
      return edited(session, `Cleared key "${a.keyId}" on "${a.layerId}".`);
    },
  },
  {
    name: 'flipbook',
    description:
      'Lay existing top-level drawings out as consecutive frames of an EMPTY frame layer: `drawings` = one array of object ids per frame (draw them in layer space first, e.g. with add_ellipse). ' +
      'Each drawing is held `hold` frames (default 1; 2 = "on twos", 3 = "on threes"), starting at `start` (default 0). Replaces the layer\'s keys (ids "<layerId>-k0", "-k1", …) and sets its end.',
    inputSchema: obj({ layerId: str, drawings: { type: 'array', items: { type: 'array', items: str } }, hold: num, start: num }, ['layerId', 'drawings']),
    run(session, a) {
      const drawings = a.drawings as unknown;
      if (!Array.isArray(drawings) || !drawings.every((d) => Array.isArray(d) && d.every((x) => typeof x === 'string'))) {
        return { isError: true, content: [text('flipbook: drawings must be an array of arrays of object ids')] };
      }
      session.project = scoped(session, (p) => ({
        project: flipbook(p, a.layerId as string, drawings as string[][], { hold: a.hold as number | undefined, start: a.start as number | undefined }),
      })).project;
      return edited(session, `Flipbook: ${drawings.length} drawing(s) on "${a.layerId}", ${(a.hold as number | undefined) ?? 1} frame(s) each.`);
    },
  },
  {
    name: 'shape_tween',
    description:
      'Flash "Create Shape Tween" on a frame layer: the drawing of one key morphs into the NEXT key\'s drawing over the frames between them — outline, solid fill/stroke colour and opacity blend. ' +
      'Pick the key by `keyId`, or by `time` (any time inside its span). Rectangles, ellipses and simple paths morph (paired in stacking order; an unpaired drawing shrinks into / grows out of its centre); text, groups and symbols just hold. ' +
      'Call again after editing either drawing to re-derive it; `easing` = linear (default) | easeIn | easeOut | easeInOut. ' +
      'Shape hints fix a morph that twists or slides: `hints` = [{ a: {x,y}, b: {x,y} }] in the layer\'s coordinates — the start drawing\'s outline point nearest `a` morphs to the end drawing\'s outline point nearest `b` ' +
      '(e.g. pin a star\'s top tip to a square\'s top-left corner). Put them in the same order around both outlines; up to 26; `[]` clears them; omitted keeps the existing ones.',
    inputSchema: obj({ layerId: str, keyId: str, time: num, easing: str, hints: { type: 'array', items: obj({ a: obj({ x: num, y: num }, ['x', 'y']), b: obj({ x: num, y: num }, ['x', 'y']) }, ['a', 'b']) } }, ['layerId']),
    run(session, a) {
      const key = keyArg(a);
      if (key === null) return { isError: true, content: [text('shape_tween: pass keyId or time')] };
      const easing = a.easing as string | undefined;
      if (easing !== undefined && !EASING_NAMES.includes(easing as EasingName)) {
        return { isError: true, content: [text(`shape_tween: invalid easing "${easing}" — must be one of ${EASING_NAMES.join(', ')}`)] };
      }
      session.project = scoped(session, (p) => ({
        project: shapeTween(p, a.layerId as string, key, { easing: easing as EasingName | undefined, ...(a.hints !== undefined ? { hints: a.hints as ShapeHint[] } : {}) }),
      })).project;
      return edited(session, `Shape tween on "${a.layerId}" from key ${typeof key === 'string' ? `"${key}"` : `at ${key}s`} to the next key.`);
    },
  },
  {
    name: 'remove_shape_tween',
    description: 'Remove a frame layer key\'s shape tween (by `keyId` or a `time` inside its span): its drawing holds again, as it was at the key.',
    inputSchema: obj({ layerId: str, keyId: str, time: num }, ['layerId']),
    run(session, a) {
      const key = keyArg(a);
      if (key === null) return { isError: true, content: [text('remove_shape_tween: pass keyId or time')] };
      session.project = scoped(session, (p) => ({
        project: removeShapeTween(p, a.layerId as string, key),
      })).project;
      return edited(session, `Removed the shape tween on "${a.layerId}".`);
    },
  },
  {
    name: 'add_bone',
    description:
      'Flash-style bone (armature): a joint at (x, y) pointing `angle` degrees (0 = right, 90 = down) for `length` px. Pass `parentId` to chain it onto another bone — it then starts at that bone\'s tip unless x/y are given. ' +
      'Coordinates are artboard space while the armature is at rest, so lay the whole skeleton out, attach drawings (attach_to_bone), then pose it (pose_ik / set_bone_rotation). ' +
      '`min`/`max` limit the joint (degrees away from rest); `pinned` stops IK from rotating it or anything above it; `spring` { strength, damping } adds follow-through (see set_bone_spring). Bones are never drawn.',
    inputSchema: obj({ id: str, name: str, parentId: str, x: num, y: num, length: num, angle: num, min: num, max: num, pinned: bool, spring: obj({ strength: num, damping: num }, ['strength']) }, ['length']),
    run(session, a) {
      let id = '';
      session.project = scoped(session, (p) => {
        const r = addBone(p, a as unknown as Parameters<typeof addBone>[1]);
        id = r.id;
        return { project: r.project };
      }).project;
      return edited(session, `Added bone "${id}"${a.parentId ? ` on "${a.parentId}"` : ''}.`);
    },
  },
  {
    name: 'set_bone_spring',
    description:
      'Flash-style spring on bone `boneId`: follow-through and overshoot, simulated from the armature\'s motion and re-baked after every edit (a tail, antenna, ponytail or floppy ear swings and settles instead of moving rigidly). ' +
      '`strength` 0–100 (0 removes the spring; higher = stiffer, faster swing), `damping` 0–100 (default 30; higher = settles sooner). Springs on the outer bones of a chain whip the most; the keyed pose stays what you keyed.',
    inputSchema: obj({ boneId: str, strength: num, damping: num }, ['boneId', 'strength']),
    run(session, a) {
      const strength = a.strength as number;
      const spring = strength === 0 ? null : { strength, ...(a.damping !== undefined ? { damping: a.damping as number } : {}) };
      session.project = scoped(session, (p) => ({ project: setBoneSpring(p, a.boneId as string, spring) })).project;
      return edited(session, spring ? `Bone "${a.boneId}" springs (strength ${strength}).` : `Removed the spring from bone "${a.boneId}".`);
    },
  },
  {
    name: 'attach_to_bone',
    description: 'Attach drawings (`objectIds`) to bone `boneId`: they stay where they are on screen and from then on move with the bone when it rotates (an arm\'s sleeve, a hand).',
    inputSchema: obj({ boneId: str, objectIds: { type: 'array', items: str } }, ['boneId', 'objectIds']),
    run(session, a) {
      const ids = a.objectIds as unknown;
      if (!Array.isArray(ids) || !ids.every((x) => typeof x === 'string')) return { isError: true, content: [text('attach_to_bone: objectIds must be an array of ids')] };
      session.project = scoped(session, (p) => ({ project: attachToBone(p, a.boneId as string, ids as string[]) })).project;
      return edited(session, `Attached ${ids.length} object(s) to bone "${a.boneId}".`);
    },
  },
  {
    name: 'pose_ik',
    description:
      'Inverse kinematics: bend bone `boneId` and the bones above it (up to a pinned bone) so its tip reaches (x, y) in artboard space at `time`, keyframing the rotation of every bone in that chain there. ' +
      'Pose at two or more times to animate (e.g. a wave); joint limits are respected and an unreachable target leaves the chain pointing at it. `easing` applies to the keys written.',
    inputSchema: obj({ boneId: str, x: num, y: num, time: num, easing: str }, ['boneId', 'x', 'y', 'time']),
    run(session, a) {
      const easing = a.easing as string | undefined;
      if (easing !== undefined && !EASING_NAMES.includes(easing as EasingName)) {
        return { isError: true, content: [text(`pose_ik: invalid easing "${easing}" — must be one of ${EASING_NAMES.join(', ')}`)] };
      }
      session.project = scoped(session, (p) => ({
        project: poseIK(p, a.boneId as string, { x: a.x as number, y: a.y as number }, { time: a.time as number, easing: easing as EasingName | undefined }),
      })).project;
      return edited(session, `Posed "${a.boneId}" toward (${a.x}, ${a.y}) at ${a.time}s.`);
    },
  },
  {
    name: 'set_bone_rotation',
    description:
      'Forward kinematics: rotate one bone to `rotation` degrees away from its rest direction (clamped to its limits); its child bones and drawings follow. With `time` it writes a keyframe, without it the static pose.',
    inputSchema: obj({ boneId: str, rotation: num, time: num, easing: str }, ['boneId', 'rotation']),
    run(session, a) {
      const easing = a.easing as string | undefined;
      if (easing !== undefined && !EASING_NAMES.includes(easing as EasingName)) {
        return { isError: true, content: [text(`set_bone_rotation: invalid easing "${easing}" — must be one of ${EASING_NAMES.join(', ')}`)] };
      }
      session.project = scoped(session, (p) => ({
        project: setBoneRotation(p, a.boneId as string, a.rotation as number, { time: a.time as number | undefined, easing: easing as EasingName | undefined }),
      })).project;
      return edited(session, `Bone "${a.boneId}" rotation ${a.rotation}°${a.time !== undefined ? ` at ${a.time}s` : ''}.`);
    },
  },
  {
    name: 'bind_skin',
    description:
      'Bone skinning (Flash shape armature): bend ONE drawing (`objectId`: a rect, ellipse or path — rects/ellipses become paths in place) smoothly with `boneIds`, instead of moving it rigidly. ' +
      'Use it for tails, tentacles, ropes, soft limbs: lay the bones along the drawing (it must NOT be attached to a bone), bind, then pose the bones (pose_ik / set_bone_rotation). ' +
      'The drawing is captured against the armature at `time` (default 0); `atRest: true` captures it with every bone at rotation 0.',
    inputSchema: obj({ objectId: str, boneIds: { type: 'array', items: str }, time: num, atRest: bool }, ['objectId', 'boneIds']),
    run(session, a) {
      const ids = a.boneIds as unknown;
      if (!Array.isArray(ids) || !ids.every((x) => typeof x === 'string')) return { isError: true, content: [text('bind_skin: boneIds must be an array of bone ids')] };
      session.project = scoped(session, (p) => ({
        project: bindSkin(p, a.objectId as string, ids as string[], { time: a.time as number | undefined, atRest: a.atRest as boolean | undefined }),
      })).project;
      return edited(session, `Bound "${a.objectId}" to ${ids.length} bone(s).`);
    },
  },
  {
    name: 'unbind_skin',
    description: 'Remove a drawing\'s skin: it stops bending with the bones and keeps its rest outline.',
    inputSchema: obj({ objectId: str }, ['objectId']),
    run(session, a) {
      session.project = scoped(session, (p) => ({ project: unbindSkin(p, a.objectId as string) })).project;
      return edited(session, `Unbound "${a.objectId}".`);
    },
  },
  {
    name: 'paint_weights',
    description:
      'Painted bone weights: one weight-brush dab on skinned drawing `objectId` (after bind_skin) for bone `boneId`, centred at local (`x`,`y`) (the drawing\'s own coordinates, as posed at `time`, default 0). ' +
      'Nodes within `radius` change with a soft falloff: `mode` "add" (default) pulls them toward that bone, "remove" away from it, "smooth" evens it out with their neighbours; `strength` 0–1 (default 0.5). ' +
      'Other bones rebalance so each node still sums to 1. Use get_skin_weights to see the nodes and weights.',
    inputSchema: obj({ objectId: str, boneId: str, x: num, y: num, radius: num, strength: num, mode: { type: 'string', enum: ['add', 'remove', 'smooth'] }, time: num }, ['objectId', 'boneId', 'x', 'y', 'radius']),
    run(session, a) {
      let changed = 0;
      session.project = scoped(session, (p) => {
        const r = paintSkinWeights(p, a.objectId as string, a.boneId as string, { x: a.x as number, y: a.y as number }, {
          radius: a.radius as number, strength: a.strength as number | undefined,
          mode: a.mode as 'add' | 'remove' | 'smooth' | undefined, time: a.time as number | undefined,
        });
        changed = r.changed;
        return { project: r.project };
      }).project;
      return edited(session, `Painted ${a.boneId} weights on "${a.objectId}": ${changed} node${changed === 1 ? '' : 's'} changed.`);
    },
  },
  {
    name: 'set_skin_weights',
    description:
      'Replace every bone weight of skinned drawing `objectId`: `weights` is one row per node (get_skin_weights lists them), one weight per bone in the skin\'s bone order, each row summing to 1.',
    inputSchema: obj({ objectId: str, weights: { type: 'array', items: { type: 'array', items: num } } }, ['objectId', 'weights']),
    run(session, a) {
      session.project = scoped(session, (p) => ({ project: setSkinWeights(p, a.objectId as string, a.weights as number[][]) })).project;
      return edited(session, `Set the weights of "${a.objectId}".`);
    },
  },
  {
    name: 'get_skin_weights',
    description: 'List skinned drawing `objectId`\'s bones and, per node (rest position in its own coordinates), its weight for each bone.',
    inputSchema: obj({ objectId: str }, ['objectId']),
    run(session, a) {
      const r = scoped(session, (p) => ({ project: p, out: getSkinWeights(p, a.objectId as string) })).out;
      const rows = r.nodes.map((n, i) => `${i}: (${+n.x.toFixed(2)}, ${+n.y.toFixed(2)}) ${n.weights.map((w) => +w.toFixed(3)).join(' ')}`);
      return { content: [text(`bones: ${r.bones.join(', ')}\n${rows.join('\n')}`)] };
    },
  },
  {
    name: 'add_warp_pin',
    description:
      'Asset Warp: pin drawing `objectId` (rect, ellipse or path; the first pin turns a rect/ellipse into a smooth path) at local (`x`,`y`) — its own coordinates, a rect\'s top-left is 0,0. ' +
      'Moving pins (move_warp_pin) bends the drawing around them, rigidly like a puppet: pin a tail at its base and tip, then move the tip. Up to 64 pins. Returns the pin id.',
    inputSchema: obj({ objectId: str, x: num, y: num, id: str, time: num }, ['objectId', 'x', 'y']),
    run(session, a) {
      let pin = '';
      session.project = scoped(session, (p) => {
        const r = addPin(p, a.objectId as string, { x: a.x as number, y: a.y as number }, { id: a.id as string | undefined, time: a.time as number | undefined });
        pin = r.id;
        return { project: r.project };
      }).project;
      return edited(session, `Pinned "${a.objectId}": pin "${pin}".`);
    },
  },
  {
    name: 'move_warp_pin',
    description:
      'Move Asset Warp pin `pinId` of `objectId` to local (`x`,`y`). With `time` the move is a keyframe there (keys on two or more times animate the bend); without, the pin just moves.',
    inputSchema: obj({ objectId: str, pinId: str, x: num, y: num, time: num }, ['objectId', 'pinId', 'x', 'y']),
    run(session, a) {
      session.project = scoped(session, (p) => ({
        project: movePin(p, a.objectId as string, a.pinId as string, { x: a.x as number, y: a.y as number }, { time: a.time as number | undefined }),
      })).project;
      return edited(session, `Moved pin "${a.pinId}"${a.time !== undefined ? ` (keyed at ${a.time}s)` : ''}.`);
    },
  },
  {
    name: 'remove_warp_pin',
    description: 'Remove Asset Warp pin `pinId` from `objectId`; removing the last pin removes the warp.',
    inputSchema: obj({ objectId: str, pinId: str }, ['objectId', 'pinId']),
    run(session, a) {
      session.project = scoped(session, (p) => ({ project: removePin(p, a.objectId as string, a.pinId as string) })).project;
      return edited(session, `Removed pin "${a.pinId}".`);
    },
  },
  {
    name: 'create_mask',
    description:
      'Flash-style mask: `maskId` (an existing shape, group or frame layer) stops being drawn and its filled AREA (colour ignored, alpha respected) reveals each of `targetIds`; ' +
      'everything outside it is hidden. Animate the mask (move/scale/morph) for wipes, spotlights and reveals. Put the mask above its targets by convention. ' +
      '`invert: true` flips it: the mask HIDES what it covers and shows the rest (a hole, a keyhole, a spotlight cut out of a dark overlay). ' +
      '`luminance: true` makes the mask\'s BRIGHTNESS reveal instead of its area (white shows, black hides, greys and gradients fade softly).',
    inputSchema: obj({ maskId: str, targetIds: { type: 'array', items: str }, invert: bool, luminance: bool }, ['maskId', 'targetIds']),
    run(session, a) {
      const targetIds = a.targetIds as unknown;
      if (!Array.isArray(targetIds) || !targetIds.every((x) => typeof x === 'string')) {
        return { isError: true, content: [text('create_mask: targetIds must be an array of object ids')] };
      }
      session.project = scoped(session, (p) => ({
        project: createMask(p, a.maskId as string, targetIds as string[], { invert: a.invert as boolean | undefined, luminance: a.luminance as boolean | undefined }),
      })).project;
      return edited(session, `"${a.maskId}" now masks ${(targetIds as string[]).join(', ')}.`);
    },
  },
  {
    name: 'create_button',
    description:
      'Flash-style button: move top-level objects `objectIds` into a new BUTTON symbol and place one instance where they were. ' +
      'In the exported HTML player (and the editor preview) the instance switches to its Over state while hovered and Down while pressed; ' +
      'static exports (SVG, PNG, GIF, video, Lottie) draw the Up state. `states` maps a member id to the states it shows in ' +
      '(any of "up", "over", "down", "hit"); members not listed show in up/over/down. "hit" content is never drawn but widens the clickable area. ' +
      'Add behaviors (add_behavior) to the instance for what a click does.',
    inputSchema: obj(
      { objectIds: { type: 'array', items: str }, symbolId: str, instanceId: str, name: str, states: { type: 'object', additionalProperties: { type: 'array', items: str } } },
      ['objectIds'],
    ),
    run(session, a) {
      const ids = a.objectIds as unknown;
      if (!Array.isArray(ids) || !ids.every((x) => typeof x === 'string')) {
        return { isError: true, content: [text('create_button: objectIds must be an array of object ids')] };
      }
      session.project = scoped(session, (p) => ({
        project: createButton(p, ids as string[], {
          symbolId: a.symbolId as string | undefined,
          instanceId: a.instanceId as string | undefined,
          name: a.name as string | undefined,
          states: a.states as Record<string, string[]> | undefined,
        }),
      })).project;
      return edited(session, `Made a button from ${(ids as string[]).join(', ')}.`);
    },
  },
  {
    name: 'set_button_states',
    description:
      'Set which states object `objectId` inside symbol `symbolId` shows in: any of "up", "over", "down", "hit" ("hit" = invisible, only widens the clickable area). ' +
      'Up+over+down is the default. Pass `button: false` (with no objectId) to turn the symbol back into an ordinary symbol, or `button: true` to make any symbol a button.',
    inputSchema: obj({ symbolId: str, objectId: str, states: { type: 'array', items: str }, button: bool }, ['symbolId']),
    run(session, a) {
      const symbolId = a.symbolId as string;
      let p = session.project;
      if (typeof a.button === 'boolean') p = setSymbolButton(p, symbolId, a.button);
      if (a.objectId !== undefined) {
        const states = a.states as unknown;
        if (!Array.isArray(states) || !states.every((x) => typeof x === 'string')) {
          return { isError: true, content: [text('set_button_states: states must be an array of state names')] };
        }
        p = setButtonStates(p, symbolId, a.objectId as string, states as string[]);
      } else if (typeof a.button !== 'boolean') {
        return { isError: true, content: [text('set_button_states: give objectId + states, and/or button')] };
      }
      session.project = p;
      return edited(session, `Button "${symbolId}" updated.`);
    },
  },
  {
    name: 'set_scale9',
    description:
      '9-slice scaling (Flash scale-9 grid) for symbol `symbolId`: when an instance is scaled, its corners keep their size, its edges stretch along one axis and only the middle stretches both ways (rounded buttons, panels, frames). ' +
      'left/top/right/bottom are the guides\' distances in from the edges of the symbol\'s drawn content box (default: a quarter of the shorter side; missing ones keep their value). ' +
      '`enabled: false` turns it off. Works in every export except Lottie, which scales such symbols normally.',
    inputSchema: obj({ symbolId: str, left: num, top: num, right: num, bottom: num, enabled: bool }, ['symbolId']),
    run(session, a) {
      const symbolId = a.symbolId as string;
      if (a.enabled === false) {
        session.project = setSymbolScale9(session.project, symbolId, null);
        return edited(session, `9-slice scaling off for "${symbolId}".`);
      }
      const insets: Record<string, number> = {};
      for (const k of ['left', 'top', 'right', 'bottom'] as const) if (typeof a[k] === 'number') insets[k] = a[k] as number;
      session.project = setSymbolScale9(session.project, symbolId, Object.keys(insets).length ? insets : true);
      const sym = session.project.assets.find((x) => x.id === symbolId);
      const g = sym?.kind === 'symbol' ? sym.scale9 : undefined;
      return edited(session, `9-slice grid on "${symbolId}": insets l/t/r/b ${g ? [g.left, g.top, g.right, g.bottom].map((v) => +v.toFixed(2)).join('/') : '?'}.`);
    },
  },
  {
    name: 'set_guides',
    description:
      'Replace the ruler guides on the root Stage: `guides` is a list of { axis, pos } where axis "x" is a vertical line at x = pos and "y" a horizontal line at y = pos (Stage pixels). ' +
      'Guides are editor aids for a person working in the editor (objects snap to them while dragging); no export draws them. Pass an empty list to remove them all.',
    inputSchema: obj({ guides: { type: 'array', items: obj({ axis: str, pos: num }, ['axis', 'pos']) } }, ['guides']),
    run(session, a) {
      if (!Array.isArray(a.guides)) return { isError: true, content: [text('set_guides: guides must be an array of { axis, pos }')] };
      session.project = setGuides(session.project, a.guides as { axis: 'x' | 'y'; pos: number }[]);
      return edited(session, `${(a.guides as unknown[]).length} guide(s) set.`);
    },
  },
  {
    name: 'list_library',
    description:
      'List the library: every imported SVG, bitmap, sound, data table and symbol as `id "name" kind uses=N [UNUSED] [in Folder] [sharp]`. ' +
      'uses counts objects anywhere (inside symbols too), audio clips and drivers; UNUSED = nothing on the timeline reaches it (delete_unused_items removes those). ' +
      'Filter by query (part of the name), kind (svg, image, audio, data, symbol) or unusedOnly; sort order (default) | name | kind | uses.',
    inputSchema: obj({ query: str, kind: { type: 'string', enum: ['svg', 'image', 'audio', 'data', 'symbol'] }, unusedOnly: bool, sort: { type: 'string', enum: ['order', 'name', 'kind', 'uses'] } }),
    run(session, a) {
      const rows = listLibrary(session.project, { query: a.query as string | undefined, kind: a.kind as never, unusedOnly: a.unusedOnly as boolean | undefined, sort: a.sort as never });
      if (rows.length === 0) return { content: [text('No library items match.')] };
      return {
        content: [text(rows.map((r) => `${r.id} ${JSON.stringify(r.name)} ${r.kind} uses=${r.uses}${r.unused ? ' UNUSED' : ''}${r.folder ? ` in ${r.folder}` : ''}${r.smoothing === false ? ' sharp' : ''}`).join('\n'))],
      };
    },
  },
  {
    name: 'delete_unused_items',
    description:
      'Delete library items nothing on the timeline reaches (Animate\'s Select Unused + Delete): all of them, or only `ids` (each must be unused). ' +
      'An item only an unused symbol uses counts as unused. dryRun: true only lists them. Undoable.',
    inputSchema: obj({ ids: { type: 'array', items: str }, dryRun: bool }),
    run(session, a) {
      const r = deleteUnusedItems(session.project, a.ids as string[] | undefined);
      if (r.deleted.length === 0) return { content: [text('Every library item is in use.')] };
      const list = r.deleted.map((d) => `${d.id} ${JSON.stringify(d.name)}`).join(', ');
      if (a.dryRun === true) return { content: [text(`Would delete ${r.deleted.length}: ${list}`)] };
      session.project = r.project;
      return edited(session, `Deleted ${r.deleted.length} unused item(s): ${list}.`);
    },
  },
  {
    name: 'duplicate_symbol',
    description: 'Copy a library symbol as a new one ("<name> copy" unless name is given, same folder). The copy has its own shapes and text; nested symbols, bitmaps and SVGs stay shared. Returns the new id.',
    inputSchema: obj({ symbolId: str, name: str, id: str }, ['symbolId']),
    run(session, a) {
      const r = duplicateSymbolCore(session.project, a.symbolId as string, { name: a.name as string | undefined, id: a.id as string | undefined });
      session.project = r.project;
      const name = session.project.assets.find((x) => x.id === r.id)!.name;
      return edited(session, `Duplicated symbol ${a.symbolId as string} as "${name}" (${r.id}).`);
    },
  },
  {
    name: 'new_symbol',
    description: 'Add a new empty symbol to the library (name defaults to "Symbol", "Symbol 2" …; optional folderId, button: true for a button symbol). Fill it with edit_symbol, place it with place_instance.',
    inputSchema: obj({ name: str, id: str, folderId: str, button: bool }),
    run(session, a) {
      const r = newSymbolCore(session.project, { name: a.name as string | undefined, id: a.id as string | undefined, folderId: a.folderId as string | undefined, button: a.button as boolean | undefined });
      session.project = r.project;
      return edited(session, `New empty symbol "${session.project.assets.find((x) => x.id === r.id)!.name}" (${r.id}).`);
    },
  },
  {
    name: 'set_bitmap',
    description:
      'Change a library bitmap: smoothing false draws enlarged pixels sharp (pixel art), true smooths (default); ' +
      'path (a local PNG/JPEG/GIF/WebP) or dataUrl replaces its pixels in place, so every use updates (pixel pivots keep their place).',
    inputSchema: obj({ imageId: str, smoothing: bool, path: str, dataUrl: str }, ['imageId']),
    run(session, a) {
      const id = a.imageId as string;
      if (a.path !== undefined && a.dataUrl !== undefined) return { isError: true, content: [text('set_bitmap: give `path` or `dataUrl`, not both')] };
      let project = session.project;
      const done: string[] = [];
      if (a.path !== undefined || a.dataUrl !== undefined) {
        let src: string | Uint8Array;
        if (a.path !== undefined) {
          try {
            src = new Uint8Array(readFileSync(checkRead(session.sandbox, a.path as string, 'set_bitmap')));
          } catch (e) {
            if (/is outside the folders/.test((e as Error).message)) return { isError: true, content: [text((e as Error).message)] };
            return { isError: true, content: [text(`set_bitmap: could not read "${a.path as string}"`)] };
          }
        } else src = a.dataUrl as string;
        project = replaceBitmapCore(project, id, src);
        const img = project.assets.find((x) => x.id === id) as { width: number; height: number };
        done.push(`replaced (${img.width}×${img.height})`);
      }
      if (a.smoothing !== undefined) {
        project = setBitmapSmoothingCore(project, id, a.smoothing as boolean);
        done.push(a.smoothing ? 'smoothing on' : 'smoothing off (sharp pixels)');
      }
      if (done.length === 0) return { isError: true, content: [text('set_bitmap: give smoothing, path or dataUrl')] };
      session.project = project;
      return edited(session, `Bitmap ${id}: ${done.join(', ')}.`);
    },
  },
  {
    name: 'swap_bitmap',
    description: 'Point bitmap objects (in the current scene or symbol) at another library bitmap, keeping their transform and pivot (Animate\'s Swap Bitmap).',
    inputSchema: obj({ ids: { type: 'array', items: str }, imageId: str }, ['ids', 'imageId']),
    run(session, a) {
      session.project = scoped(session, (p) => ({ project: swapBitmapCore(p, a.ids as string[], a.imageId as string) })).project;
      return edited(session, `Swapped ${(a.ids as string[]).join(', ')} to bitmap ${a.imageId as string}.`);
    },
  },
  {
    name: 'import_library_items',
    description:
      'Copy library items from another .savig (path) into this document, with everything they need (a symbol\'s shapes, bitmaps, nested symbols, data tables; sounds with their audio). ' +
      'Without ids, lists that file\'s library instead. Identical assets already here are reused; clashing ids and names get new ones. folderId files the items. Undoable.',
    inputSchema: obj({ path: str, ids: { type: 'array', items: str }, folderId: str }, ['path']),
    run(session, a) {
      let source;
      try {
        source = loadSavig(new Uint8Array(readFileSync(checkRead(session.sandbox, a.path as string, 'import_library_items'))));
      } catch (e) {
        const m = (e as Error).message;
        return { isError: true, content: [text(/is outside the folders/.test(m) ? m : `import_library_items: could not open "${a.path as string}" as a .savig (${m})`)] };
      }
      const ids = a.ids as string[] | undefined;
      if (!ids || ids.length === 0) {
        const rows = listLibrary(source.project, { sort: 'name' });
        return { content: [text(rows.length ? rows.map((r) => `${r.id} ${JSON.stringify(r.name)} ${r.kind}${r.folder ? ` in ${r.folder}` : ''}`).join('\n') : 'That file\'s library is empty.')] };
      }
      const r = importLibraryFrom(session.project, source.project, ids, a.folderId !== undefined ? { folderId: a.folderId as string } : {});
      const copied = [...r.idMap].filter(([from]) => !r.reused.includes(from));
      if (copied.length === 0) return { content: [text('Already in this library: nothing copied.')] };
      session.project = r.project;
      const bytes: AssetBinaries = { ...(session.binaries ?? {}) };
      for (const [from, to] of copied) if (source.binaries[from]) bytes[to] = source.binaries[from];
      session.binaries = bytes;
      return edited(session, `Imported ${ids.map((id) => `${id} as ${r.idMap.get(id)}`).join(', ')} (${copied.length} asset(s) copied, ${r.reused.length} reused).`);
    },
  },
  {
    name: 'convert_to_frames',
    description:
      'Convert a tween to frame-by-frame (Animate\'s Convert to Frame-by-Frame Animation): replace an animated object with a frames layer of static drawings, ' +
      'one every `every` frames (1 = every frame, default; 2 = on twos), each frozen exactly as the tween drew it on that frame (transform, shape, colours, filters, a symbol\'s inner frame). ' +
      'The layer takes the object\'s place and name; the first key starts at 0 and the last pose holds to the end. Not for groups, bones, masks, skinned drawings or still objects. Returns the layer id.',
    inputSchema: obj({ objectId: str, every: num }, ['objectId']),
    run(session, a) {
      let info = { layerId: '', keyCount: 0 };
      session.project = scoped(session, (p) => {
        const r = convertToFramesCore(p, a.objectId as string, { every: a.every as number | undefined });
        info = { layerId: r.layerId, keyCount: r.keyCount };
        return { project: r.project };
      }).project;
      return edited(session, `Converted "${a.objectId as string}" to frames layer ${info.layerId} (${info.keyCount} keys).`);
    },
  },
  {
    name: 'save_ease',
    description:
      'Save a named ease in the document (the editor\'s ease picker lists it): `easing` is { type: "cubicBezier", p1, p2, p3, p4 } (x in 0..1, y in -0.5..1.5) or a preset name to copy. ' +
      'Any tool\'s `easing` then accepts the name. Same name replaces. Presets: Sine/Quad/Cubic/Quart/Quint/Expo/Circ/Back + In/Out/In Out ("backOut", "Cubic In Out").',
    inputSchema: obj({ name: str, easing: {} }, ['name', 'easing']),
    run(session, a) {
      session.project = saveEaseCore(session.project, a.name as string, a.easing as never);
      return edited(session, `Saved ease "${(a.name as string).trim()}".`);
    },
  },
  {
    name: 'delete_ease',
    description: 'Remove a saved ease by id or name. Keys that used it keep their curve.',
    inputSchema: obj({ ease: str }, ['ease']),
    run(session, a) {
      session.project = deleteEaseCore(session.project, a.ease as string);
      return edited(session, `Deleted saved ease "${a.ease as string}".`);
    },
  },
  {
    name: 'list_eases',
    description: 'List the document\'s saved eases (with their curves) and the built-in ease preset names usable as any `easing`.',
    inputSchema: obj({}),
    run(session) {
      const r = listEases(session.project);
      const saved = r.saved.length ? r.saved.map((e) => `${e.id} "${e.name}" cubic-bezier(${e.easing.p1}, ${e.easing.p2}, ${e.easing.p3}, ${e.easing.p4})`).join('\n') : 'No saved eases.';
      return { content: [text(`${saved}\nPresets: linear, easeIn, easeOut, easeInOut, ${r.presets.join(', ')}`)] };
    },
  },
  {
    name: 'create_library_folder',
    description:
      'Add a folder to the asset library (the editor\'s Library panel), optionally inside `parentId`. ' +
      'Folders only organize library items (imported SVGs, images, sounds and symbols) for a person working in the editor; nothing is rendered or exported. Returns the folder id.',
    inputSchema: obj({ name: str, parentId: str, id: str }, ['name']),
    run(session, a) {
      const r = createLibraryFolder(session.project, { name: a.name as string, parentId: a.parentId as string | undefined, id: a.id as string | undefined });
      session.project = r.project;
      return edited(session, `Library folder "${r.id}" created.`);
    },
  },
  {
    name: 'move_to_library_folder',
    description:
      'File library items (asset ids of SVGs, images, sounds or symbols) and/or folders into the library folder `folderId`; omit folderId or pass null to move them to the library root.',
    inputSchema: obj({ ids: { type: 'array', items: str }, folderId: { type: ['string', 'null'] } }, ['ids']),
    run(session, a) {
      if (!Array.isArray(a.ids)) return { isError: true, content: [text('move_to_library_folder: ids must be an array of asset or folder ids')] };
      const folderId = (a.folderId as string | null | undefined) ?? null;
      session.project = moveToLibraryFolder(session.project, a.ids as string[], folderId);
      return edited(session, `${(a.ids as unknown[]).length} item(s) moved to ${folderId === null ? 'the library root' : `folder "${folderId}"`}.`);
    },
  },
  {
    name: 'edit_library_folder',
    description: 'Rename a library folder (`name`) or delete it (`delete: true`; its items and sub-folders move up to its parent, nothing is lost).',
    inputSchema: obj({ folderId: str, name: str, delete: bool }, ['folderId']),
    run(session, a) {
      const folderId = a.folderId as string;
      if (a.delete === true) {
        session.project = deleteLibraryFolder(session.project, folderId);
        return edited(session, `Library folder "${folderId}" deleted.`);
      }
      if (typeof a.name !== 'string') return { isError: true, content: [text('edit_library_folder: give `name` to rename or `delete: true`')] };
      session.project = renameLibraryFolder(session.project, folderId, a.name);
      return edited(session, `Library folder "${folderId}" renamed.`);
    },
  },
  {
    name: 'add_swatch',
    description:
      'Add a color to the project palette (the editor\'s Swatches panel). `color` is a hex color like "#2266cc"; `name` defaults to the color. ' +
      '`global: true` makes it a GLOBAL color: fills/strokes painted from it with apply_swatch stay linked, and edit_swatch recolors them all at once. Returns the swatch id.',
    inputSchema: obj({ color: str, name: str, global: bool, id: str }, ['color']),
    run(session, a) {
      const r = addSwatch(session.project, { color: a.color as string, name: a.name as string | undefined, global: a.global as boolean | undefined, id: a.id as string | undefined });
      session.project = r.project;
      return edited(session, `Swatch "${r.id}" added.`);
    },
  },
  {
    name: 'apply_swatch',
    description:
      'Paint the `fill` (default) or `stroke` of shapes/text (root-scene object ids) with a swatch. A global swatch links them, so a later edit_swatch color change recolors them too; ' +
      'recoloring an object any other way unlinks it. A swatch replaces a static gradient on that paint.',
    inputSchema: obj({ swatchId: str, objectIds: { type: 'array', items: str }, paint: { type: 'string', enum: ['fill', 'stroke'] } }, ['swatchId', 'objectIds']),
    run(session, a) {
      if (!Array.isArray(a.objectIds)) return { isError: true, content: [text('apply_swatch: objectIds must be an array of object ids')] };
      const paint = (a.paint as 'fill' | 'stroke' | undefined) ?? 'fill';
      session.project = applySwatch(session.project, a.swatchId as string, paint, a.objectIds as string[]);
      return edited(session, `Swatch "${a.swatchId as string}" painted on the ${paint} of ${(a.objectIds as unknown[]).length} object(s).`);
    },
  },
  {
    name: 'edit_swatch',
    description:
      'Change a swatch: `name`, `color` (recoloring a GLOBAL swatch recolors every fill/stroke still linked to it), `global` (false unlinks everything), or `delete: true` (colors stay, links go).',
    inputSchema: obj({ swatchId: str, name: str, color: str, global: bool, delete: bool }, ['swatchId']),
    run(session, a) {
      const id = a.swatchId as string;
      session.project = editSwatch(session.project, id, {
        name: a.name as string | undefined, color: a.color as string | undefined, global: a.global as boolean | undefined, delete: a.delete === true,
      });
      return edited(session, a.delete === true ? `Swatch "${id}" deleted.` : `Swatch "${id}" updated.`);
    },
  },
  {
    name: 'spray',
    description:
      'Spray Brush: scatter copies of a symbol (`symbolId`) or plain dots along a stroke `points` [{x,y}…] in the root scene, as one group (default id spray1, spray2…). ' +
      'One burst of `density` copies (default 5) lands at the first point, then another for every `radius` (default 40px) of travel; each copy sits randomly inside the radius with a random scale in ' +
      '[scaleMin, scaleMax] (default 0.6–1.2) and rotation within ±rotation/2 degrees (default 360; 0 keeps them upright). Dots use `dotSize` (default 8) and `color` (hex, default #336699). ' +
      '`seed` picks the pattern (same input + seed = same result). At most 400 copies per call. Returns the group id and copy count.',
    inputSchema: obj({
      points: { type: 'array', items: obj({ x: num, y: num }, ['x', 'y']) }, symbolId: str, radius: num, density: num,
      scaleMin: num, scaleMax: num, rotation: num, seed: num, dotSize: num, color: str, id: str, name: str,
    }, ['points']),
    run(session, a) {
      if (!Array.isArray(a.points)) return { isError: true, content: [text('spray: points must be an array of { x, y }')] };
      const r = spray(session.project, {
        points: a.points as { x: number; y: number }[], symbolId: a.symbolId as string | undefined,
        radius: a.radius as number | undefined, density: a.density as number | undefined,
        scaleMin: a.scaleMin as number | undefined, scaleMax: a.scaleMax as number | undefined,
        rotation: a.rotation as number | undefined, seed: a.seed as number | undefined,
        dotSize: a.dotSize as number | undefined, color: a.color as string | undefined,
        id: a.id as string | undefined, name: a.name as string | undefined,
      });
      session.project = r.project;
      return edited(session, `Sprayed ${r.count} ${a.symbolId ? 'copies' : 'dots'} into group "${r.id}".`);
    },
  },
  {
    name: 'lip_sync',
    description:
      'Audio lip sync: key a mouth symbol instance (root scene) so it shows a mouth pose per frame from a voice. Default mode "loudness": quiet = the rest pose, louder = wider poses. ' +
      'Mode "vowels" picks a mouth SHAPE per frame from the sound\'s formants (no speech recognition): label the poses\' frame keys A, E, O, U, M (or MBP), FV and rest (aliases like Ah, Ee, Oh, W-Oo work); unlabeled poses are taken in the order rest, M, A, E, O, U, FV. With `levels`, vowel mode also needs `vowels` (one of MBP, AI, E, O, U, FV per frame). ' +
      'The poses are the keys of the symbol\'s frame-by-frame layer, rest (closed) first. Give `path` (a WAV file; `inPoint`/`outPoint` seconds trim it) or `levels` (loudness 0..1 per frame). ' +
      '`startTime` is when the voice starts on the timeline (default 0); `sensitivity` 0..1 (default 0.5) opens on quieter sound; `minHold` frames (default 2). It replaces the instance\'s time-remap track.',
    inputSchema: obj({
      instanceId: str, path: str, levels: { type: 'array', items: num }, startTime: num, inPoint: num, outPoint: num, sensitivity: num, minHold: num,
      mode: { type: 'string', enum: ['loudness', 'vowels'] }, vowels: { type: 'array', items: str },
    }, ['instanceId']),
    run(session, a) {
      let levels = a.levels as number[] | undefined;
      let vowels = a.vowels as VoicedViseme[] | undefined;
      const vowelMode = a.mode === 'vowels' || (a.mode === undefined && Array.isArray(vowels));
      if (typeof a.path === 'string') {
        const bytes = new Uint8Array(readFileSync(checkRead(session.sandbox, a.path, 'lip_sync')));
        const fps = session.project.meta.fps;
        const from = (a.inPoint as number | undefined) ?? 0;
        levels = wavLevels(bytes, fps, from, a.outPoint as number | undefined);
        if (vowelMode) vowels = wavVowels(bytes, fps, from, a.outPoint as number | undefined);
      }
      if (!Array.isArray(levels)) return { isError: true, content: [text('lip_sync: give `path` (a WAV file) or `levels` (per-frame loudness)')] };
      if (vowelMode && !Array.isArray(vowels)) return { isError: true, content: [text('lip_sync: mode "vowels" with `levels` also needs `vowels` (one shape per frame), or give `path`')] };
      const r = lipSync(session.project, a.instanceId as string, {
        levels, startTime: a.startTime as number | undefined, sensitivity: a.sensitivity as number | undefined, minHold: a.minHold as number | undefined,
        vowels: vowelMode ? vowels : undefined,
      });
      session.project = r.project;
      const shapes = r.shapes ? ` Mouth shapes with their own pose: ${r.shapes.matched.join(', ')}${r.shapes.labeled ? ' (from frame labels)' : ' (default order; label the poses to choose)'}.` : '';
      return edited(session, `Lip synced "${a.instanceId as string}" over ${levels.length} frames using ${r.poses} poses.${shapes}`);
    },
  },
  {
    name: 'add_image',
    description:
      'Add a bitmap image (PNG, JPEG, GIF or WebP) with its top-left at (x,y). Give `path` (a local image file) or `dataUrl` ' +
      '(data:image/...;base64,...). width/height set the displayed size (default: natural size; one of them keeps the aspect ratio). ' +
      '`guide: true` makes it an editor-only reference (for tracing) that no export draws. It animates, masks and filters like any object.' + KEY_TARGET_DOC,
    inputSchema: obj({ path: str, dataUrl: str, x: num, y: num, width: num, height: num, id: str, name: str, guide: bool, ...KEY_TARGET }, ['x', 'y']),
    run(session, a) {
      const path = a.path as string | undefined;
      const dataUrl = a.dataUrl as string | undefined;
      if ((path === undefined) === (dataUrl === undefined)) {
        return { isError: true, content: [text('add_image: give exactly one of `path` or `dataUrl`')] };
      }
      let src: string | Uint8Array;
      if (path !== undefined) {
        try {
          src = new Uint8Array(readFileSync(checkRead(session.sandbox, path, 'add_image')));
        } catch (e) {
          if (/is outside the folders/.test((e as Error).message)) return { isError: true, content: [text((e as Error).message)] };
          return { isError: true, content: [text(`add_image: could not read "${path}"`)] };
        }
      } else {
        src = dataUrl!;
      }
      const name = (a.name as string | undefined) ?? (path ? path.replace(/^.*[\\/]/, '').replace(/\.[^.]+$/, '') : undefined);
      const r = addInScene(session, a, (p) =>
        addImage(p, {
          src,
          x: a.x as number,
          y: a.y as number,
          width: a.width as number | undefined,
          height: a.height as number | undefined,
          id: a.id as string | undefined,
          name,
          guide: a.guide as boolean | undefined,
        }),
      );
      return edited(session, `Added image "${r.id}"${r.where}.`);
    },
  },
  {
    name: 'trace_bitmap',
    description:
      'Trace Bitmap: turn image object `id` (from add_image) into filled vector shapes, one per color, in its place. The result is a group ' +
      'with the SAME id (its transform, keys and masks carry over) holding one path per color. `colors` 2–64 (default 8; fewer = flatter, ' +
      'poster-like), `minArea` merges specks smaller than this many pixels (default 8), `curveFit` pixels | tight | normal | smooth ' +
      '(default normal), `corners` many | normal | few (default normal). Pictures over 1024 px are traced from a scaled copy.',
    inputSchema: obj(
      {
        id: str,
        colors: num,
        minArea: num,
        curveFit: { type: 'string', enum: ['pixels', 'tight', 'normal', 'smooth'] },
        corners: { type: 'string', enum: ['many', 'normal', 'few'] },
      },
      ['id'],
    ),
    run(session, a) {
      let n = 0;
      session.project = scoped(session, (p) => {
        const project = traceImageObject(p, a.id as string, {
          colors: a.colors as number | undefined,
          minArea: a.minArea as number | undefined,
          curveFit: a.curveFit as TraceCurveFit | undefined,
          corners: a.corners as TraceCorners | undefined,
        });
        n = project.objects.filter((o) => o.parentId === a.id).length;
        return { project };
      }).project;
      return edited(session, `Traced "${a.id}" into ${n} color shape${n === 1 ? '' : 's'} (group "${a.id}").`);
    },
  },
  {
    name: 'import_image_sequence',
    description:
      'Import numbered pictures as a frame-by-frame layer, one key per picture (like Flash "import sequence"). Give `folder` ' +
      '(every PNG/JPEG/GIF/WebP in it, in natural number order: frame2 before frame10), `paths` (local files, in play order) or ' +
      '`dataUrls`. `hold` = frames per picture (2 = on twos), `start` = first key time (s), x/y = top-left of every picture ' +
      '(default: the first picture centred on the artboard). The layer is a normal frame layer: onion skin, F5/F6/F7 and exports work.',
    inputSchema: obj({ folder: str, paths: { type: 'array', items: str }, dataUrls: { type: 'array', items: str }, hold: num, start: num, x: num, y: num, id: str, name: str }),
    run(session, a) {
      const given = [a.folder, a.paths, a.dataUrls].filter((v) => v !== undefined).length;
      if (given !== 1) return { isError: true, content: [text('import_image_sequence: give exactly one of `folder`, `paths` or `dataUrls`')] };
      let frames: Array<string | Uint8Array>;
      let name = a.name as string | undefined;
      try {
        if (a.folder !== undefined) {
          const dir = a.folder as string;
          const realDir = checkRead(session.sandbox, dir, 'import_image_sequence');
          const files = readdirSync(realDir).filter((f) => /\.(png|jpe?g|gif|webp)$/i.test(f)).sort(naturalCompare);
          if (files.length === 0) return { isError: true, content: [text(`import_image_sequence: no PNG/JPEG/GIF/WebP files in "${dir}"`)] };
          // Each file is checked too: a link inside the folder may point elsewhere.
          frames = files.map((f) => new Uint8Array(readFileSync(checkRead(session.sandbox, `${realDir.replace(/[\\/]$/, '')}/${f}`, 'import_image_sequence'))));
          name ??= dir.replace(/[\\/]$/, '').replace(/^.*[\\/]/, '');
        } else if (a.paths !== undefined) {
          frames = (a.paths as string[]).map((p) => new Uint8Array(readFileSync(checkRead(session.sandbox, p, 'import_image_sequence'))));
        } else {
          frames = a.dataUrls as string[];
        }
      } catch (err) {
        const m = (err as Error).message;
        if (/is outside the folders/.test(m)) return { isError: true, content: [text(m)] };
        return { isError: true, content: [text(`import_image_sequence: could not read the pictures (${m})`)] };
      }
      const r = addInScene(session, a, (p) =>
        addImageSequence(p, {
          frames, hold: a.hold as number | undefined, start: a.start as number | undefined, x: a.x as number | undefined,
          y: a.y as number | undefined, id: a.id as string | undefined, name,
        }),
      );
      return edited(session, `Imported ${frames.length} picture(s) as frame layer "${r.id}"${r.where}.`);
    },
  },
  {
    name: 'import_video',
    description:
      'Import a video as reference footage (like Animate\'s Import Video, for tracing or rotoscoping): it is decoded with ffmpeg ' +
      '(on PATH or SAVIG_FFMPEG_PATH) into JPEG pictures, one every `every` project frames (1 = every frame, default; 2 = on twos), ' +
      'placed as a frame-by-frame layer from `start` (s, default 0), the first picture centred unless x/y (top-left) are given. ' +
      '`guide` (default true) makes it a reference layer: drawn in the editor, never exported. `sound` (default true) adds the clip\'s ' +
      'sound as an audio clip at the same time. `from`/`length` (s) pick a stretch; `maxWidth` (default 1280) scales pictures down. ' +
      'At most 600 pictures per import. Returns the layer id.',
    inputSchema: obj({ path: str, every: num, start: num, from: num, length: num, maxWidth: num, guide: bool, sound: bool, x: num, y: num, id: str, name: str }, ['path']),
    run(session, a) {
      const file = a.path as string;
      let bytes: Uint8Array;
      try {
        bytes = new Uint8Array(readFileSync(checkRead(session.sandbox, file, 'import_video')));
      } catch (err) {
        const m = (err as Error).message;
        return { isError: true, content: [text(/is outside the folders/.test(m) ? m : `import_video: could not read "${file}" (${m})`)] };
      }
      const every = Math.max(1, Math.round((a.every as number | undefined) ?? 1));
      const fps = session.project.meta.fps;
      const wantSound = (a.sound as boolean | undefined) ?? true;
      let decoded;
      try {
        decoded = decodeVideo(file, bytes, {
          fps: fps / every,
          maxWidth: (a.maxWidth as number | undefined) ?? 1280,
          ...(a.from !== undefined ? { start: a.from as number } : {}),
          ...(a.length !== undefined ? { duration: a.length as number } : {}),
          audio: wantSound,
        });
      } catch (err) {
        return { isError: true, content: [text(`import_video: ${(err as Error).message.replace(/^savig\/core: /, '')}`)] };
      }
      const name = (a.name as string | undefined) ?? (file.replace(/^.*[\\/]/, '').replace(/\.[^.]+$/, '') || 'Video');
      const start = (a.start as number | undefined) ?? 0;
      const r = addInScene(session, a, (p) =>
        addVideoReference(p, {
          frames: decoded.frames, hold: every, start, x: a.x as number | undefined, y: a.y as number | undefined,
          id: a.id as string | undefined, name, guide: (a.guide as boolean | undefined) ?? true,
        }),
      );
      let sound = '';
      if (decoded.audio) {
        // Sound lives on the document's master timeline, whatever scene the pictures went to.
        const assetId = `${r.id}-audio`;
        const duration = decoded.audio.duration;
        session.project = {
          ...session.project,
          assets: [...session.project.assets, { id: assetId, kind: 'audio', name: `${name} sound`, mimeType: 'audio/wav', duration }],
          audioClips: [...session.project.audioClips, { id: `${r.id}-clip`, assetId, startTime: start, inPoint: 0, outPoint: duration, volume: 1 }],
        };
        session.binaries = { ...(session.binaries ?? {}), [assetId]: decoded.audio.bytes };
        sound = ` with ${Math.round(duration * 100) / 100}s of sound (asset "${assetId}")`;
      } else if (wantSound) {
        sound = ' (the clip has no sound)';
      }
      const guide = ((a.guide as boolean | undefined) ?? true) ? ' as a reference (guide) layer' : '';
      return edited(session, `Imported ${decoded.frames.length} video picture(s) as frame layer "${r.id}"${guide}${sound}${r.where}.`);
    },
  },
  {
    name: 'set_guide',
    description: 'Make objects guides (`guide` true, the default): shown in the editor, left out of every export — or ordinary again (false). On a group, the whole subtree.',
    inputSchema: obj({ ids: { type: 'array', items: str }, guide: bool }, ['ids']),
    run(session, a) {
      const on = (a.guide as boolean | undefined) ?? true;
      session.project = scoped(session, (p) => ({ project: setGuide(p, a.ids as string[], on) })).project;
      return edited(session, `${on ? 'Marked' : 'Cleared'} ${(a.ids as string[]).length} guide object(s).`);
    },
  },
  {
    name: 'paint_bucket',
    description:
      'Fill the area under (x,y) with `color` (#rgb/#rrggbb), like a paint bucket. Inside a shape nothing is drawn over, that shape is recoloured; ' +
      'inside an area closed by lines or shapes drawn on top (line art, outlines over a background), a new filled shape is added just above ' +
      'what lies beneath, so it shows under the lines. A point on a line, an open area or a locked shape is an error. `time` (default 0) is when ' +
      'the shapes are sampled; `keyAt` keys a recolour at that time instead of changing the static fill. `id` names a new fill shape.',
    inputSchema: obj({ x: num, y: num, color: str, time: num, keyAt: num, id: str }, ['x', 'y', 'color']),
    run(session, a) {
      let res: { kind: string; id: string } | undefined;
      session.project = scoped(session, (p) => {
        const r = paintBucket(p, {
          x: a.x as number,
          y: a.y as number,
          color: a.color as string,
          time: a.time as number | undefined,
          keyAt: a.keyAt as number | undefined,
          id: a.id as string | undefined,
        });
        res = r;
        return { project: r.project };
      }).project;
      return edited(session, res!.kind === 'fill' ? `Filled the area with new shape "${res!.id}".` : `Recoloured "${res!.id}".`);
    },
  },
  {
    name: 'erase',
    description:
      'Erase vector ink along `points` ([{x,y}], one point = a round dab) with a round eraser of diameter `size`. Filled shapes lose the swept area ' +
      '(their stroke traces the new edges); lines are turned into filled outlines and cut, so erasing across a line splits it. Rects and ellipses become ' +
      'paths; a shape erased away completely is deleted. Locked shapes, shapes with shape keys and shapes with an animated size are left alone. ' +
      '`time` (default 0) is when the shapes are sampled. Errors when nothing changeable is touched.',
    inputSchema: obj({ points: { type: 'array', items: obj({ x: num, y: num }, ['x', 'y']) }, size: num, time: num }, ['points', 'size']),
    run(session, a) {
      let res: { erased: string[]; deleted: string[]; skipped: { id: string; reason: string }[] } | undefined;
      session.project = scoped(session, (p) => {
        const r = erase(p, { points: a.points as { x: number; y: number }[], size: a.size as number, time: a.time as number | undefined });
        res = r;
        return { project: r.project };
      }).project;
      const parts = [
        res!.erased.length ? `cut ${res!.erased.join(', ')}` : '',
        res!.deleted.length ? `deleted ${res!.deleted.join(', ')}` : '',
        res!.skipped.length ? `skipped ${res!.skipped.map((s) => `${s.id} (${s.reason})`).join(', ')}` : '',
      ].filter(Boolean);
      return edited(session, `Erased: ${parts.join('; ')}.`);
    },
  },
  {
    name: 'set_blend_mode',
    description:
      'Set how objects combine with what is drawn beneath them: `mode` is normal (clears it), multiply, screen, overlay, darken, lighten, ' +
      'color-dodge, color-burn, hard-light, soft-light, difference, exclusion, hue, saturation, color or luminosity (CSS mix-blend-mode). ' +
      'On a group, the whole group is composited first and blended as one. Static (not animatable).',
    inputSchema: obj({ ids: { type: 'array', items: str }, mode: str }, ['ids', 'mode']),
    run(session, a) {
      const mode = a.mode as string;
      session.project = scoped(session, (p) => ({ project: setBlendMode(p, a.ids as string[], mode as never) })).project;
      return edited(session, `Blend mode ${mode} on ${(a.ids as string[]).join(', ')}.`);
    },
  },
  {
    name: 'set_depth',
    description:
      'Camera depth and attach to camera (parallax): `depth` puts objects, groups or frame layers that many px behind (+) or in ' +
      'front of (-) the camera\'s focal plane, so camera pans and zooms parallax them (1000 = pans at half speed, -500 = double, ' +
      'range -900..100000; null clears it). `attach: true` keeps them fixed on the artboard while the camera moves (HUD, captions); ' +
      'false detaches. Everything inside a group follows its depth unless it sets its own. Static. Works in the main timeline or a ' +
      'scene (not inside a symbol) and needs a camera (set_camera / camera keys) to show: at the camera\'s rest pose nothing moves.',
    inputSchema: obj({ ids: { type: 'array', items: str }, depth: { type: ['number', 'null'] }, attach: { type: 'boolean' } }, ['ids']),
    run(session, a) {
      if (session.editingSymbolId) throw new Error('set_depth works in the main timeline or a scene, not inside a symbol (exit_symbol first)');
      const ids = a.ids as string[];
      const input = {
        ...(a.depth !== undefined ? { depth: a.depth as number | null } : {}),
        ...(a.attach !== undefined ? { attachToCamera: a.attach as boolean } : {}),
      };
      session.project = scoped(session, (p) => ({ project: setDepth(p, ids, input) })).project;
      const what = [
        a.depth === null ? 'depth cleared' : a.depth !== undefined ? `depth ${a.depth}` : '',
        a.attach === true ? 'attached to camera' : a.attach === false ? 'detached from camera' : '',
      ].filter(Boolean).join(', ');
      return edited(session, `${what[0].toUpperCase()}${what.slice(1)} on ${ids.join(', ')}.`);
    },
  },
  {
    name: 'set_parent_layer',
    description:
      'Layer parenting: object `id` follows `parent`\'s move, turn and scale (and whatever group `parent` sits in) without being ' +
      'grouped with it, like a hand riding a forearm. Each keeps its own keys, opacity and stacking. `parent: null` stops following. ' +
      'By default it stays where it is on screen at `time` (default 0): its x / y / rotation / scale and their keys are re-expressed ' +
      'in the parent\'s space. `keepPlace: false` writes the link as-is, so its own values are read in the parent\'s space ' +
      '(use that when you author child coordinates relative to the parent). Top-level objects only (a grouped object follows its ' +
      'group; make the group follow instead); loops are refused. Works in the current scene or symbol.',
    inputSchema: obj({ id: str, parent: { type: ['string', 'null'] }, keepPlace: { type: 'boolean' }, time: num }, ['id', 'parent']),
    run(session, a) {
      const parent = a.parent === null ? null : (a.parent as string);
      session.project = scoped(session, (p) => ({
        project: setParentLayer(p, a.id as string, parent, {
          ...(a.keepPlace !== undefined ? { keepPlace: a.keepPlace as boolean } : {}),
          ...(a.time !== undefined ? { time: a.time as number } : {}),
        }),
      })).project;
      return edited(session, parent ? `"${a.id}" now follows "${parent}".` : `"${a.id}" follows nothing now.`);
    },
  },
  {
    name: 'set_skew',
    description:
      'Shear object `id` about its anchor (Flash Free Transform skew): `skewX` slants it horizontally, `skewY` vertically, in degrees ' +
      '(between -85 and 85; 0 removes it). Without `time` it sets the static skew; with `time` it keys skewX/skewY there (animatable, ' +
      'like rotation; set_keyframe with property skewX/skewY works too).',
    inputSchema: obj({ id: str, skewX: num, skewY: num, time: num, easing: str }, ['id']),
    run(session, a) {
      session.project = scoped(session, (p) => ({
        project: setSkew(p, a.id as string, {
          skewX: a.skewX as number | undefined,
          skewY: a.skewY as number | undefined,
          time: a.time as number | undefined,
          easing: resolveEasing(session.project, a.easing),
        }),
      })).project;
      const what = [a.skewX !== undefined ? `skewX ${a.skewX}°` : '', a.skewY !== undefined ? `skewY ${a.skewY}°` : ''].filter(Boolean).join(', ');
      return edited(session, `Skew on "${a.id}": ${what}${a.time !== undefined ? ` @ ${a.time}s` : ''}.`);
    },
  },
  {
    name: 'set_rotation_3d',
    description:
      'Turn object `id` in depth about its anchor (Animate 3D Rotation, orthographic): `rotationY` turns it like a door (60 = half as wide, ' +
      '180 = the mirror image, its back), `rotationX` tips the top away, in degrees (0 removes it). Without `time` it sets the static angle; ' +
      'with `time` it keys rotationX/rotationY there (not wrapped, so keys 0 then 360 give a full flip; set_keyframe works too).',
    inputSchema: obj({ id: str, rotationX: num, rotationY: num, time: num, easing: str }, ['id']),
    run(session, a) {
      session.project = scoped(session, (p) => ({
        project: setRotation3D(p, a.id as string, {
          rotationX: a.rotationX as number | undefined,
          rotationY: a.rotationY as number | undefined,
          time: a.time as number | undefined,
          easing: resolveEasing(session.project, a.easing),
        }),
      })).project;
      const what = [a.rotationX !== undefined ? `rotationX ${a.rotationX}°` : '', a.rotationY !== undefined ? `rotationY ${a.rotationY}°` : ''].filter(Boolean).join(', ');
      return edited(session, `3D rotation on "${a.id}": ${what}${a.time !== undefined ? ` @ ${a.time}s` : ''}.`);
    },
  },
  {
    name: 'bake_perspective',
    description:
      'Bake drawing `id`\'s static 3D rotation (set_rotation_3d) into its outline as true perspective: nearer parts grow, farther parts shrink, ' +
      'straight edges stay straight. The eye sits `distance` stage pixels in front of the anchor (default 1000; smaller = stronger). ' +
      'rotationX/rotationY are cleared and rect/ellipse/polygon/star become paths. Refuses keyed or wiggled 3D rotation.',
    inputSchema: obj({ id: str, distance: num, time: num }, ['id']),
    run(session, a) {
      session.project = scoped(session, (p) => ({
        project: bakePerspective(p, a.id as string, { distance: a.distance as number | undefined, time: a.time as number | undefined }),
      })).project;
      return edited(session, `Baked perspective into "${a.id}".`);
    },
  },
  {
    name: 'warp_shape',
    description:
      'Free Transform Distort or Envelope on drawing `id`, baked into its outline (rect/ellipse/polygon/star become paths). ' +
      '`kind: "distort"` pins the 4 corners of the drawing\'s box (top-left, top-right, bottom-right, bottom-left); ' +
      '`kind: "envelope"` bends it with a 3×3 mesh (row-major: top-left, top-middle, top-right, middle row, bottom row). ' +
      'Give `offsets` (one { dx, dy } per handle, null to leave one; e.g. envelope offsets[1] = { dy: -30 } bulges the top) ' +
      'or absolute `points` in the drawing\'s own coordinates. Refuses drawings with shape keys or an animated size.',
    inputSchema: obj(
      {
        id: str,
        kind: { type: 'string', enum: ['distort', 'envelope'] },
        offsets: { type: 'array', items: { anyOf: [{ type: 'object', properties: { dx: num, dy: num } }, { type: 'null' }] } },
        points: { type: 'array', items: { type: 'object', properties: { x: num, y: num }, required: ['x', 'y'] } },
        time: num,
      },
      ['id', 'kind'],
    ),
    run(session, a) {
      session.project = scoped(session, (p) => ({
        project: warpShape(p, a.id as string, {
          kind: a.kind as 'distort' | 'envelope',
          offsets: a.offsets as never,
          points: a.points as never,
          time: a.time as number | undefined,
        }),
      })).project;
      return edited(session, `${a.kind === 'distort' ? 'Distorted' : 'Enveloped'} "${a.id}".`);
    },
  },
  {
    name: 'cut_region',
    description:
      'Lasso cut (Flash lasso on a shape): the part of drawing `id` inside the closed loop `points` (scene coordinates, at least 3, ' +
      'e.g. a box or freehand outline) becomes a drawing of its own, drawn right above, with the same paint, transform and animation; ' +
      'the original keeps the rest. Rects/ellipses become paths; a stroke-only line is cut through its stroke. Optional `newId` names ' +
      'the new drawing. Refuses drawings with shape keys or an animated size, and loops that miss the drawing or hold all of it.',
    inputSchema: obj(
      {
        id: str,
        points: { type: 'array', items: { type: 'object', properties: { x: num, y: num }, required: ['x', 'y'] } },
        newId: str,
        time: num,
      },
      ['id', 'points'],
    ),
    run(session, a) {
      const r = scoped(session, (p) =>
        cutRegion(p, a.id as string, a.points as { x: number; y: number }[], { time: a.time as number | undefined, newId: a.newId as string | undefined }),
      );
      session.project = r.project;
      return edited(session, `Cut "${r.id}" out of "${a.id}".`);
    },
  },
  {
    name: 'set_width_profile',
    description:
      'Variable-width stroke (Flash Width tool) on drawing `id`: the stroke swells and tapers along its length. `preset` is one of ' +
      'uniform, taper-end, taper-start, taper-both, bulge, pinch; or give `profile`, stations [{ t, w }] where t is 0..1 along the path ' +
      'and w multiplies strokeWidth there (0..20), eased smoothly between stations. `preset: "uniform"` or an empty profile clears it. ' +
      'A rect or ellipse becomes a path. The profile follows morphs and recolours; dashes and trim do not apply to it. Every preview ' +
      'and export draws it.',
    inputSchema: obj(
      {
        id: str,
        preset: { type: 'string', enum: ['uniform', 'taper-end', 'taper-start', 'taper-both', 'bulge', 'pinch'] },
        profile: { type: 'array', items: { type: 'object', properties: { t: num, w: num }, required: ['t', 'w'] } },
        time: num,
      },
      ['id'],
    ),
    run(session, a) {
      if (a.preset === undefined && a.profile === undefined) throw new Error('set_width_profile needs `preset` or `profile`');
      const profile = (a.preset ?? a.profile) as Parameters<typeof setWidthProfile>[2];
      session.project = scoped(session, (p) => ({
        project: setWidthProfile(p, a.id as string, profile, { time: a.time as number | undefined }),
      })).project;
      return edited(session, `Width profile on "${a.id}": ${a.preset ?? `${(a.profile as unknown[]).length} stations`}.`);
    },
  },
  {
    name: 'set_stroke_brush',
    description:
      'Art / pattern brush on drawing `id`: its stroke draws library symbol `symbol` bent along the path instead of a line, in the ' +
      'symbol\'s own colours. `mode` "art" (default) stretches one copy over the whole path; "pattern" repeats copies end to end, ' +
      '`spacing` px apart (each stretched a little so whole copies fit). The symbol\'s left-to-right runs along the path, its middle ' +
      'on the path; `scale` (default 1) sizes it, `flip` mirrors it across the path. `symbol: null` goes back to the plain stroke. ' +
      'A rect or ellipse becomes a path. Morphing paths carry the brush; dashes, trim and width profiles do not apply. Every preview ' +
      'and export draws it except Lottie, which keeps the plain stroke and warns.',
    inputSchema: obj({ id: str, symbol: { type: ['string', 'null'] }, mode: { type: 'string', enum: ['art', 'pattern'] }, scale: num, spacing: num, flip: bool, time: num }, ['id', 'symbol']),
    run(session, a) {
      const brush: StrokeBrushInput | null = a.symbol === null ? null : {
        symbol: a.symbol as string,
        ...(a.mode !== undefined ? { mode: a.mode as StrokeBrushInput['mode'] } : {}),
        ...(a.scale !== undefined ? { scale: a.scale as number } : {}),
        ...(a.spacing !== undefined ? { spacing: a.spacing as number } : {}),
        ...(a.flip !== undefined ? { flip: a.flip as boolean } : {}),
      };
      session.project = scoped(session, (p) => ({ project: setStrokeBrush(p, a.id as string, brush, { time: a.time as number | undefined }) })).project;
      return edited(session, brush ? `Stroke of "${a.id}" draws "${brush.symbol}" (${brush.mode ?? 'art'}).` : `Stroke of "${a.id}" is plain again.`);
    },
  },
  {
    name: 'set_modifier',
    description:
      'Procedural motion on one property of object `id`, with no hand-placed keys. `property` is x, y, scaleX, scaleY, rotation, opacity, ' +
      'width, height, radiusX, radiusY, cornerRadius, sides, starPoints, innerRatio, primitiveRotation, textPathOffset, trimStart, trimEnd, ' +
      'trimOffset, motionProgress, a filter param as "filter:<filterId>.<param>" (e.g. "filter:f1.blur"), or one of fill, stroke, ' +
      'fillGradient, strokeGradient, shape (these five loop only: no wiggle). `wiggle: { amplitude, frequency, seed? }` adds smooth random ' +
      'motion (amplitude in the property\'s units, frequency in wiggles per second; null removes it). `loop` repeats the property\'s keys ' +
      'after the last one: "cycle" starts over, "pingpong" plays back and forth, "none" removes it (needs at least two keys). `clear: true` ' +
      'removes both. Every preview and export (SVG, HTML, CSS, Lottie, PNG, GIF, video) plays modifiers. For the camera use set_camera_modifier.',
    inputSchema: obj({ id: str, property: str, wiggle: { type: ['object', 'null'] }, loop: str, clear: bool }, ['id', 'property']),
    run(session, a) {
      session.project = scoped(session, (p) => ({
        project: setModifier(p, a.id as string, a.property as never, {
          wiggle: a.wiggle as never,
          loop: a.loop as never,
          clear: a.clear as boolean | undefined,
        }),
      })).project;
      return edited(session, `Modifier on "${a.id}" ${a.property} updated.`);
    },
  },
  {
    name: 'set_mask_style',
    description: 'Change how mask `maskId` masks: `invert` (true = hide what it covers, show the rest) and/or `luminance` (true = brightness reveals instead of area). Omitted options stay as they are.',
    inputSchema: obj({ maskId: str, invert: bool, luminance: bool }, ['maskId']),
    run(session, a) {
      session.project = scoped(session, (p) => ({
        project: setMaskStyle(p, a.maskId as string, { invert: a.invert as boolean | undefined, luminance: a.luminance as boolean | undefined }),
      })).project;
      return edited(session, `Mask "${a.maskId}" updated.`);
    },
  },
  {
    name: 'release_mask',
    description: 'Turn a mask back into an ordinary drawn object and unlink everything it masked.',
    inputSchema: obj({ maskId: str }, ['maskId']),
    run(session, a) {
      session.project = scoped(session, (p) => ({
        project: releaseMask(p, a.maskId as string),
      })).project;
      return edited(session, `Released mask "${a.maskId}".`);
    },
  },
  {
    name: 'reveal',
    description:
      'Macro: reveal objects with an animated mask in one call. style "wipe" (default) grows a rectangle from `from` (left/right/top/bottom, default left); ' +
      '"iris" grows a circle from the centre. The mask covers the targets\' combined bounds (or `bounds` {x,y,width,height}, required for text/svg/symbol targets). ' +
      'start (default 0) / duration (default 1) in seconds. `invert: true` makes it a wipe-OUT / iris-OUT (the growing shape hides the targets). Returns the mask id.',
    inputSchema: obj({
      targetIds: { type: 'array', items: str },
      style: { type: 'string', enum: ['wipe', 'iris'] },
      from: { type: 'string', enum: ['left', 'right', 'top', 'bottom'] },
      start: num,
      duration: num,
      easing: str,
      bounds: obj({ x: num, y: num, width: num, height: num }, ['x', 'y', 'width', 'height']),
      id: str,
      invert: bool,
    }, ['targetIds']),
    run(session, a) {
      const targetIds = a.targetIds as unknown;
      if (!Array.isArray(targetIds) || !targetIds.every((x) => typeof x === 'string')) {
        return { isError: true, content: [text('reveal: targetIds must be an array of object ids')] };
      }
      let maskId = '';
      session.project = scoped(session, (p) => {
        const r = reveal(p, {
          targetIds: targetIds as string[],
          style: a.style as 'wipe' | 'iris' | undefined,
          from: a.from as 'left' | 'right' | 'top' | 'bottom' | undefined,
          start: a.start as number | undefined,
          duration: a.duration as number | undefined,
          easing: resolveEasing(session.project, a.easing),
          bounds: a.bounds as { x: number; y: number; width: number; height: number } | undefined,
          id: a.id as string | undefined,
          invert: a.invert as boolean | undefined,
        });
        maskId = r.maskId;
        return { project: r.project };
      }).project;
      return edited(session, `Reveal mask "${maskId}" added over ${(targetIds as string[]).join(', ')}.`);
    },
  },
  {
    name: 'add_filter',
    description:
      'Add a Flash-style filter to an object (shape, text, group, frames layer or symbol instance). Filters stack in order, each feeding the next. ' +
      `${FILTER_HELP}. Omitted params take defaults. Returns the filter id (use it with set_filter / animate_filter / remove_filter).`,
    inputSchema: obj({
      objectId: str,
      kind: { type: 'string', enum: [...FILTER_KINDS] },
      params: { type: 'object', additionalProperties: num },
      color: str,
      shadowColor: str,
      ramp: RAMP_SCHEMA,
      enabled: { type: 'boolean' },
      id: str,
    }, ['objectId', 'kind']),
    run(session, a) {
      let filterId = '';
      session.project = scoped(session, (p) => {
        const r = addFilter(p, a.objectId as string, {
          kind: a.kind as 'blur',
          id: a.id as string | undefined,
          params: a.params as Record<string, number> | undefined,
          color: a.color as string | undefined,
          shadowColor: a.shadowColor as string | undefined,
          ramp: a.ramp as GradientStop[] | undefined,
          enabled: a.enabled as boolean | undefined,
        });
        filterId = r.filterId;
        return { project: r.project };
      }).project;
      return edited(session, `Added ${a.kind} filter "${filterId}" to "${a.objectId}".`);
    },
  },
  {
    name: 'set_filter',
    description: 'Change a filter\'s static params, color, bevel shadowColor, gradient ramp or enabled flag (a param with keyframes follows its track instead — use animate_filter).',
    inputSchema: obj({
      objectId: str,
      filterId: str,
      params: { type: 'object', additionalProperties: num },
      color: str,
      shadowColor: str,
      ramp: RAMP_SCHEMA,
      enabled: { type: 'boolean' },
    }, ['objectId', 'filterId']),
    run(session, a) {
      session.project = scoped(session, (p) => ({
        project: setFilter(p, a.objectId as string, a.filterId as string, {
          params: a.params as Record<string, number> | undefined,
          color: a.color as string | undefined,
          shadowColor: a.shadowColor as string | undefined,
          ramp: a.ramp as GradientStop[] | undefined,
          enabled: a.enabled as boolean | undefined,
        }),
      })).project;
      return edited(session, `Updated filter "${a.filterId}" on "${a.objectId}".`);
    },
  },
  {
    name: 'remove_filter',
    description: 'Remove a filter (and its keyframes) from an object.',
    inputSchema: obj({ objectId: str, filterId: str }, ['objectId', 'filterId']),
    run(session, a) {
      session.project = scoped(session, (p) => ({
        project: removeFilter(p, a.objectId as string, a.filterId as string),
      })).project;
      return edited(session, `Removed filter "${a.filterId}" from "${a.objectId}".`);
    },
  },
  {
    name: 'list_filter_presets',
    description: 'List the built-in filter presets (id, name, filter kinds) for apply_filter_preset.',
    inputSchema: obj({}),
    run() {
      return { content: [text(JSON.stringify(listFilterPresets(), null, 2))] };
    },
  },
  {
    name: 'apply_filter_preset',
    description:
      'Apply a filter preset to objects: a built-in by id or name (see list_filter_presets), or one from `pack` (a filter preset pack JSON, ' +
      'an array of presets or one preset, as export_filter_preset returns or the editor exports). mode "replace" (default) swaps each object\'s filters ' +
      '(dropping their filter keyframes); "append" adds after them.',
    inputSchema: obj({
      objectIds: { type: 'array', items: str },
      preset: str,
      pack: { type: ['object', 'array'] },
      mode: { type: 'string', enum: ['replace', 'append'] },
    }, ['objectIds']),
    run(session, a) {
      const own = a.pack !== undefined ? readFilterPresets(a.pack) : [];
      const ref = (a.preset as string | undefined) ?? (own.length === 1 ? own[0].id : undefined);
      if (!ref) throw new Error('apply_filter_preset: give `preset` (an id or name), or a `pack` holding exactly one preset');
      const ids = a.objectIds as string[];
      session.project = scoped(session, (p) => ({
        project: applyFilterPresetTo(p, ids, ref, { mode: a.mode as 'replace' | 'append' | undefined, presets: own }),
      })).project;
      return edited(session, `Filter preset "${ref}" applied to ${ids.join(', ')}.`);
    },
  },
  {
    name: 'export_filter_preset',
    description:
      'Save an object\'s filter stack as a named filter preset and return it as a filter preset pack (JSON). Animated params are frozen at `time` (default 0). ' +
      'Pass the pack to apply_filter_preset, or save it as a .json file the editor imports (Inspector > Filters > ⋯ > Import pack).',
    inputSchema: obj({ objectId: str, name: str, time: num }, ['objectId', 'name']),
    run(session, a) {
      let preset: ReturnType<typeof filterPresetOf> | undefined;
      scoped(session, (p) => {
        preset = filterPresetOf(p, a.objectId as string, a.name as string, { time: a.time as number | undefined });
        return { project: p };
      });
      return { content: [text(JSON.stringify(filterPresetPack([preset!], a.name as string), null, 2))] };
    },
  },
  {
    name: 'animate_filter',
    description: 'Keyframe one filter param over time (replaces that param\'s track): keyframes [{ t (seconds), value, easing? }]. E.g. a glow pulsing: param "strength", [{t:0,value:0},{t:0.5,value:3},{t:1,value:0}].',
    inputSchema: obj({
      objectId: str,
      filterId: str,
      param: str,
      keyframes: { type: 'array', items: obj({ t: num, value: num, easing: str }, ['t', 'value']) },
    }, ['objectId', 'filterId', 'param', 'keyframes']),
    run(session, a) {
      const kfs = a.keyframes as unknown;
      if (!Array.isArray(kfs)) return { isError: true, content: [text('animate_filter: keyframes must be an array')] };
      session.project = scoped(session, (p) => ({
        project: animateFilter(p, a.objectId as string, a.filterId as string, a.param as string, kfs as Array<{ t: number; value: number; easing?: Easing }>),
      })).project;
      return edited(session, `Animated ${a.param} of filter "${a.filterId}" on "${a.objectId}" (${(kfs as unknown[]).length} keyframes).`);
    },
  },
  {
    name: 'set_anchor',
    description:
      'Move an object\'s rotation/scale pivot. Default mode is the object\'s current one (vector shapes start ' +
      'in \'fraction\': x/y are 0..1 of the shape bbox — {x:0.5,y:0} = top-centre, e.g. a limb\'s joint; ' +
      '\'absolute\' = user units). Rotation keyframes then swing about this point.',
    inputSchema: obj({ objectId: str, x: num, y: num, mode: { type: 'string', enum: ['fraction', 'absolute'] } }, ['objectId', 'x', 'y']),
    run(session, a) {
      session.project = scoped(session, (p) => ({
        project: setAnchor(p, a.objectId as string, { x: a.x as number, y: a.y as number, mode: a.mode as AnchorMode | undefined }),
      })).project;
      return edited(session, `Anchor set on "${a.objectId}" (${a.x}, ${a.y}${a.mode ? `, ${a.mode}` : ''}).`);
    },
  },
  {
    name: 'set_keyframe',
    description: 'Upsert a keyframe on an object track (property: x/y/scaleX/scaleY/rotation/skewX/skewY/rotationX/rotationY/opacity/width/height/…; on a group, opacity fades everything in it). `easing`: linear/easeIn/easeOut/easeInOut, a saved ease or a preset name like "backOut". Primitive-property keyframes (sides/starPoints/innerRatio/primitiveRotation) on an object with a shape morph track are shadowed (morph wins) and only inflate duration.',
    inputSchema: obj({ objectId: str, property: str, time: num, value: num, easing: str }, ['objectId', 'property', 'time', 'value']),
    run(session, a) {
      session.project = scoped(session, (p) => ({
        project: setKeyframe(p, { objectId: a.objectId as string, property: a.property as AnimatableProperty, time: a.time as number, value: a.value as number, easing: resolveEasing(session.project, a.easing) }),
      })).project;
      return edited(session, `Keyframe set on "${a.objectId}" (${a.property} @ ${a.time}s = ${a.value}).`);
    },
  },
  {
    name: 'move_to',
    description: 'Animate an object moving to (x,y) — a macro that adds x/y keyframes over [start, start+duration].',
    inputSchema: obj({ objectId: str, x: num, y: num, start: num, duration: num, easing: str }, ['objectId']),
    run(session, a) {
      session.project = scoped(session, (p) => ({
        project: moveTo(
          p,
          a.objectId as string,
          { x: a.x as number | undefined, y: a.y as number | undefined },
          { start: a.start as number | undefined, duration: a.duration as number | undefined, easing: resolveEasing(session.project, a.easing) },
        ),
      })).project;
      return edited(session, `move_to applied to "${a.objectId}".`);
    },
  },
  {
    name: 'fade',
    description: 'Fade an object in or out (opacity macro).',
    inputSchema: obj({ objectId: str, direction: { type: 'string', enum: ['in', 'out'] }, start: num, duration: num }, ['objectId', 'direction']),
    run(session, a) {
      const fn = a.direction === 'out' ? fadeOut : fadeIn;
      session.project = scoped(session, (p) => ({
        project: fn(p, a.objectId as string, { start: a.start as number | undefined, duration: a.duration as number | undefined }),
      })).project;
      return edited(session, `fade ${a.direction} applied to "${a.objectId}".`);
    },
  },
  {
    name: 'list_motion_presets',
    description: 'List the built-in motion presets (one-click animations): id, name, category (entrance/emphasis/exit) and default duration. Apply one with apply_motion_preset.',
    inputSchema: obj({}),
    run(session) {
      const all = [...BUILTIN_MOTION_PRESETS, ...(session.project.motionPresets ?? [])];
      return { content: [text(all.map((p) => `- ${p.id}: ${p.name} (${p.category}, ${Number(p.duration.toFixed(3))}s)`).join('\n'))] };
    },
  },
  {
    name: 'save_motion_preset',
    description:
      "Save an object's transform animation (x, y, scale, rotation, opacity keys) as a reusable motion preset stored in the project, relative to its pose at its first key. " +
      'Apply it to other objects with apply_motion_preset. Optional id (default custom-<name>).',
    inputSchema: obj({ objectId: str, name: str, id: str }, ['objectId', 'name']),
    run(session, a) {
      let saved = '';
      session.project = scoped(session, (p) => {
        const next = saveMotionPreset(p, a.objectId as string, a.name as string, a.id as string | undefined);
        saved = next.motionPresets!.at(-1)!.id;
        return { project: next };
      }).project;
      return edited(session, `Saved motion preset "${saved}".`);
    },
  },
  {
    name: 'export_preset_pack',
    description:
      "Return the project's saved motion presets as a preset pack (JSON, the same format as the editor's Presets > Export pack). " +
      'Hand the JSON to import_preset_pack, or save it as a .json file the editor can import into a personal library.',
    inputSchema: obj({ name: str }),
    run(session, a) {
      const pack = exportPresetPack(session.project, a.name as string | undefined);
      return { content: [text(JSON.stringify(pack, null, 2))] };
    },
  },
  {
    name: 'import_preset_pack',
    description:
      'Add the motion presets in a preset pack (the parsed JSON object: { format: "savig-preset-pack", presets: [...] }, an array of presets, or one preset) ' +
      'to the project, so apply_motion_preset can use them. Exact duplicates are skipped; clashing ids are renamed.',
    inputSchema: obj({ pack: { type: ['object', 'array'] } }, ['pack']),
    run(session, a) {
      let added = 0;
      let skipped = 0;
      session.project = scoped(session, (p) => {
        const r = importPresetPack(p, a.pack);
        added = r.added;
        skipped = r.skipped;
        return { project: r.project };
      }).project;
      return edited(session, `Imported ${added} preset${added === 1 ? '' : 's'}${skipped ? ` (${skipped} already present)` : ''}.`);
    },
  },
  {
    name: 'apply_motion_preset',
    description:
      'Animate an object with a motion preset (see list_motion_presets), from `start` seconds (default 0), optionally stretched to `duration`. ' +
      'Values are relative to the object\'s pose at `start`: entrances end on it, exits start from it, emphasis starts and ends on it. Replaces that property\'s keys inside the preset window.',
    inputSchema: obj({ objectId: str, preset: str, start: num, duration: num }, ['objectId', 'preset']),
    run(session, a) {
      session.project = scoped(session, (p) => ({
        project: motionPreset(p, a.objectId as string, a.preset as string, { start: a.start as number | undefined, duration: a.duration as number | undefined }),
      })).project;
      return edited(session, `Motion preset "${a.preset}" applied to "${a.objectId}".`);
    },
  },
  {
    name: 'set_trim',
    description: 'Set or keyframe the trim-path window on a vector object (prop: start/end/offset, value 0..1 of path length). With `time`, upserts a keyframe; without, sets the base value. Trim reveals a stroke segment (draw-on); mutually exclusive with a dash pattern.',
    inputSchema: obj({ objectId: str, prop: { type: 'string', enum: ['start', 'end', 'offset'] }, value: num, time: num, easing: str }, ['objectId', 'prop', 'value']),
    run(session, a) {
      session.project = scoped(session, (p) => ({
        project:
          a.time !== undefined
            ? setTrimKeyframe(p, { objectId: a.objectId as string, prop: a.prop as TrimProperty, time: a.time as number, value: a.value as number, easing: resolveEasing(session.project, a.easing) })
            : setTrim(p, a.objectId as string, { [a.prop as TrimProperty]: a.value as number }),
      })).project;
      return edited(session, `Trim ${a.prop} set on "${a.objectId}".`);
    },
  },
  {
    name: 'set_repeat',
    description: 'Set the repeater on a plain leaf object: N transformed, time-staggered copies (copy k gets translate(k·dx, k·dy) rotate(k·rotate) scale(scale^k), plays k·stagger seconds late). Any provided field merges onto the existing repeat (or the {count:2,dx:0,dy:0,rotate:0,scale:1,stagger:0} defaults when absent). `count` <= 1 clears the repeat. Not valid on a group or symbol instance.',
    inputSchema: obj({ objectId: str, count: num, dx: num, dy: num, rotate: num, scale: num, stagger: num }, ['objectId']),
    run(session, a) {
      session.project = scoped(session, (p) => ({
        project: setRepeat(p, a.objectId as string, {
          ...(a.count !== undefined ? { count: a.count as number } : {}),
          ...(a.dx !== undefined ? { dx: a.dx as number } : {}),
          ...(a.dy !== undefined ? { dy: a.dy as number } : {}),
          ...(a.rotate !== undefined ? { rotate: a.rotate as number } : {}),
          ...(a.scale !== undefined ? { scale: a.scale as number } : {}),
          ...(a.stagger !== undefined ? { stagger: a.stagger as number } : {}),
        }),
      })).project;
      return edited(session, `Repeat set on "${a.objectId}".`);
    },
  },
  {
    name: 'outline_stroke',
    description: 'Convert a path\'s stroke into filled outline geometry (in-place style/shape swap: fill <- old stroke, stroke removed). Requires a plain path with a visible stroke, no shapeTrack (morph), no compoundRings, and not a live-boolean result/operand. Drops trim/dash/color/gradient animation on the target (no longer meaningful post-outline); keeps transform tracks/motionPath/repeat.',
    inputSchema: obj({ objectId: str }, ['objectId']),
    run(session, a) {
      session.project = scoped(session, (p) => ({
        project: outlineStrokePath(p, a.objectId as string),
      })).project;
      return edited(session, `Outlined stroke on "${a.objectId}".`);
    },
  },
  {
    name: 'smooth_shape',
    description:
      'Modify › Shape › Smooth or Straighten a vector path (and its compound rings). mode "smooth" (default) rounds corners and evens out wobbles, keeping a fill\'s area; ' +
      'strength (default 1, 0.1-10) is how hard, and calling it again smooths more. mode "straighten" turns curves into straight runs; with recognizeShapes (default true) ' +
      'a loop that is nearly an oval, triangle or rectangle snaps to that shape. Not for morphing, skinned, pin-warped or live-boolean paths.',
    inputSchema: obj({ objectId: str, mode: { type: 'string', enum: ['smooth', 'straighten'] }, strength: num, recognizeShapes: bool }, ['objectId']),
    run(session, a) {
      const id = a.objectId as string;
      const strength = (a.strength as number | undefined) ?? 1;
      const straighten = a.mode === 'straighten';
      session.project = scoped(session, (p) => ({
        project: straighten ? straightenShape(p, id, strength, a.recognizeShapes !== false) : smoothShape(p, id, strength),
      })).project;
      return edited(session, `${straighten ? 'Straightened' : 'Smoothed'} "${id}".`);
    },
  },
  {
    name: 'optimize_shape',
    description: 'Modify › Shape › Optimize Curves: re-fit a vector path with fewer nodes. amount 0-100 (default 50) trades accuracy for fewer curves; it never adds nodes.',
    inputSchema: obj({ objectId: str, amount: num }, ['objectId']),
    run(session, a) {
      const id = a.objectId as string;
      session.project = scoped(session, (p) => ({ project: optimizeShape(p, id, a.amount as number | undefined) })).project;
      return edited(session, `Optimized "${id}".`);
    },
  },
  {
    name: 'expand_fill',
    description:
      'Modify › Shape › Expand Fill: grow (distance > 0) or inset (distance < 0) a closed vector path\'s fill by `distance` Stage pixels (the object\'s scale is allowed for). ' +
      'The result may split into pieces or gain holes (compound rings). An inset that would remove the whole shape changes nothing.',
    inputSchema: obj({ objectId: str, distance: num }, ['objectId', 'distance']),
    run(session, a) {
      const id = a.objectId as string;
      session.project = scoped(session, (p) => ({ project: expandFill(p, id, a.distance as number) })).project;
      return edited(session, `${(a.distance as number) < 0 ? 'Inset' : 'Expanded'} the fill of "${id}".`);
    },
  },
  {
    name: 'soften_edges',
    description:
      'Modify › Shape › Soften Fill Edges: add `steps` (1-32, default 4) band objects just above a closed vector path, each a ring of its fill at falling opacity, ' +
      'reaching `distance` Stage pixels (default 4) out from the edge (direction "expand", default) or in from it ("inset", which also shrinks the solid core). ' +
      'The bands copy the shape\'s transform and animation, so they move with it. Returns the new band ids.',
    inputSchema: obj({ objectId: str, distance: num, steps: num, direction: { type: 'string', enum: ['expand', 'inset'] } }, ['objectId']),
    run(session, a) {
      const id = a.objectId as string;
      const r = scoped(session, (p) =>
        softenFillEdges(p, id, {
          distance: (a.distance as number | undefined) ?? 4,
          steps: (a.steps as number | undefined) ?? 4,
          direction: a.direction === 'inset' ? 'inset' : 'expand',
        }),
      );
      session.project = r.project;
      if (r.bandIds.length === 0) return edited(session, `Nothing to soften on "${id}" (open path, or an inset deeper than the shape).`);
      return edited(session, `Softened "${id}" with ${r.bandIds.length} band${r.bandIds.length === 1 ? '' : 's'}: ${r.bandIds.join(', ')}.`);
    },
  },
  {
    name: 'apply_stroke',
    description:
      'Ink Bottle: give a vector shape or text object a stroke colour and width (adds a stroke where it had none; clears a stroke gradient). ' +
      'An asset another object shares is copied first, so only this object changes. keyAt (seconds) writes the colour as a stroke-colour keyframe instead; ' +
      'an already animated stroke colour is always keyed (at keyAt, else 0).',
    inputSchema: obj({ objectId: str, color: str, width: num, keyAt: num }, ['objectId', 'color', 'width']),
    run(session, a) {
      const id = a.objectId as string;
      session.project = scoped(session, (p) => ({
        project: applyStroke(p, id, { color: a.color as string, width: a.width as number, ...(typeof a.keyAt === 'number' ? { keyAt: a.keyAt } : {}) }),
      })).project;
      return edited(session, `Stroked "${id}" with ${a.color as string} at ${a.width as number}px.`);
    },
  },
  {
    name: 'paste_motion',
    description:
      'Copy Motion / Paste Motion: copy one object\'s animation and paste it onto others, relative to each target\'s own pose, starting at `start` seconds (default 0). ' +
      'The clip spans the source\'s first to last transform or filter key; position and rotation keys are offsets, scale and opacity are factors, so the motion plays wherever the target sits. ' +
      'Keys of a pasted property inside the pasted window are replaced; keys outside it stay. `parts` (default all) picks position, scale, rotation, opacity, filters (replaces the ' +
      'target\'s filters and their keys), blend (the blend mode) and eases (without it pasted keys take the default ease). staticValues (Paste Properties) also copies values the source did not animate.',
    inputSchema: obj(
      {
        fromId: str,
        toIds: ids,
        start: num,
        parts: { type: 'array', items: { type: 'string', enum: ['position', 'scale', 'rotation', 'opacity', 'filters', 'blend', 'eases'] } },
        staticValues: bool,
      },
      ['fromId', 'toIds'],
    ),
    run(session, a) {
      const to = a.toIds as string[];
      session.project = scoped(session, (p) => ({
        project: transferMotion(p, a.fromId as string, to, {
          ...(typeof a.start === 'number' ? { start: a.start } : {}),
          ...(Array.isArray(a.parts) ? { parts: a.parts as MotionPart[] } : {}),
          ...(a.staticValues === true ? { staticValues: true } : {}),
        }),
      })).project;
      return edited(session, `Pasted the motion of "${a.fromId as string}" onto ${to.length} object${to.length === 1 ? '' : 's'}.`);
    },
  },
  {
    name: 'blend',
    description: 'Blend two vector paths (aId -> bId): creates `count` new intermediate path objects interpolating shape/style/opacity between them (Illustrator-style blend). aId/bId order is authoritative (blend direction follows the given ids, not stacking order). Requires both to be plain vector-path leaves — not a group, live-boolean result/operand, repeater, morphing (shapeTrack), or compound-ringed path.',
    inputSchema: obj({ aId: str, bId: str, count: num, easing: str }, ['aId', 'bId', 'count']),
    run(session, a) {
      const easing = a.easing as string | undefined;
      if (easing !== undefined && !EASING_NAMES.includes(easing as EasingName)) {
        return {
          isError: true,
          content: [text(`blend: invalid easing "${easing}" — must be one of ${EASING_NAMES.join(', ')}`)],
        };
      }
      // Sanitize the raw agent-supplied count (task 1 hardening): the MCP input schema has no
      // integer/range enforcement of its own, and blendPaths only guards `count >= 1` — a
      // fractional/absurd/non-finite value would otherwise reach it unclamped.
      const count = Math.floor(a.count as number);
      if (!Number.isFinite(count) || count < 1 || count > 100) {
        return {
          isError: true,
          content: [text(`blend: count must be an integer between 1 and 100 (got ${a.count})`)],
        };
      }
      const r = scoped(session, (p) =>
        blendPaths(p, a.aId as string, a.bId as string, count, { easing: easing as EasingName | undefined }),
      );
      session.project = r.project;
      return edited(session, `Blended "${a.aId}" -> "${a.bId}" into ${r.ids.length} object(s).`);
    },
  },
  {
    name: 'draw_on',
    description: 'Draw-on macro: reveal a stroke along its path (trim end 0→1 over [start, start+duration]).',
    inputSchema: obj({ objectId: str, start: num, duration: num, easing: str }, ['objectId']),
    run(session, a) {
      session.project = scoped(session, (p) => ({
        project: drawOn(p, a.objectId as string, { start: a.start as number | undefined, duration: a.duration as number | undefined, easing: resolveEasing(session.project, a.easing) }),
      })).project;
      return edited(session, `draw_on applied to "${a.objectId}".`);
    },
  },
  {
    name: 'set_camera',
    description: 'Set the static camera framing: x/y = the artboard point centred in frame, zoom = magnification, rotation = roll (deg). Default = full artboard.',
    inputSchema: obj({ x: num, y: num, zoom: num, rotation: num }),
    run(session, a) {
      session.project = scoped(session, (p) => ({
        project: setCamera(p, { x: a.x as number | undefined, y: a.y as number | undefined, zoom: a.zoom as number | undefined, rotation: a.rotation as number | undefined }),
      })).project;
      return edited(session, 'Camera framing set.');
    },
  },
  {
    name: 'set_text_animation',
    description:
      'Animate a text object letter by letter (or word by word). `preset` is typewriter, fadeUp, dropIn, wordsUp, scatter or fadeOut; ' +
      'other fields override it: `by` "char"|"word", `start` (s), `stagger` (s between units), `duration` (s per unit, 0 = snap), ' +
      '`easing` linear|easeIn|easeOut|easeInOut, `order` forward|reverse|center|random (+ `seed`), `direction` "in" (from -> rest) or ' +
      '"out" (rest -> from), `from: { opacity?, dx?, dy?, rotation? }`. Without a preset the fields merge into the current animation. ' +
      '`remove: true` removes it. The timeline grows to fit the animation. Every preview and export plays it (CSS export animates opacity only; Lottie leaves text out).',
    inputSchema: obj({
      id: str, preset: str, by: str, start: num, stagger: num, duration: num, easing: str, order: str, seed: num, direction: str,
      from: { type: 'object' }, remove: bool,
    }, ['id']),
    run(session, a) {
      const { id, remove, ...fields } = a as Record<string, unknown>;
      const input = remove ? null : (Object.fromEntries(Object.entries(fields).filter(([, v]) => v !== undefined)) as never);
      session.project = scoped(session, (p) => ({ project: setTextAnimation(p, id as string, input) })).project;
      return edited(session, remove ? `Text animation removed from "${id}".` : `Text animation on "${id}" set.`);
    },
  },
  {
    name: 'set_text_style',
    description:
      'Style a text object. Character style (fontSize, fontFamily, bold, italic, underline, fill, letterSpacing) applies to the whole text, or only to code points ' +
      '[start, end) when given (mixed styles in one block). Paragraph settings: `width` wraps lines (null = auto width, one line per "\\n"), `align` left|center|right|justify ' +
      '(justify needs a width), `lineHeight` (x font size), `paragraphSpacing` (px); null clears a setting. `content` replaces the text first (styles follow the edit). ' +
      'Line breaks are measured with real font metrics and saved in the file.',
    inputSchema: obj({
      id: str, content: str, start: num, end: num, fontSize: num, fontFamily: str, bold: bool, italic: bool, underline: bool, fill: str, letterSpacing: num,
      width: { type: ['number', 'null'] }, align: { type: ['string', 'null'], enum: ['left', 'center', 'right', 'justify', null] },
      lineHeight: { type: ['number', 'null'] }, paragraphSpacing: { type: ['number', 'null'] },
    }, ['id']),
    run(session, a) {
      const { id, ...fields } = a as Record<string, unknown>;
      const input = Object.fromEntries(Object.entries(fields).filter(([, v]) => v !== undefined)) as TextStyleInput;
      session.project = scoped(session, (p) => ({ project: setTextStyle(p, id as string, input) })).project;
      return edited(session, `Text "${id}" styled.`);
    },
  },
  {
    name: 'set_text_field',
    description:
      'Make a text object a field. `kind` "dynamic": every {name} in its text shows that SavigScript variable live (set it with a setVar action or script). ' +
      '`kind` "input": the viewer types into it in the exported player and preview, and what they type is stored in `variable` (optional `maxChars`, ' +
      '`restrict` = allowed characters as a regex class body, e.g. "0-9"). The text itself is the starting value. `kind` "static" (or remove: true) makes it plain text again.',
    inputSchema: obj({ id: str, kind: { type: 'string', enum: ['dynamic', 'input', 'static'] }, variable: str, maxChars: num, restrict: str, remove: bool }, ['id']),
    run(session, a) {
      const off = a.remove === true || a.kind === 'static' || a.kind === undefined;
      const field = off ? null : ({ kind: a.kind, variable: a.variable, maxChars: a.maxChars, restrict: a.restrict } as TextField);
      session.project = scoped(session, (p) => ({ project: setTextField(p, a.id as string, field) })).project;
      return edited(session, off ? `Text "${a.id}" is static text.` : `Text "${a.id}" is now a${a.kind === 'input' ? 'n input' : ' dynamic'} field.`);
    },
  },
  {
    name: 'set_camera_modifier',
    description:
      'Procedural camera motion on one `axis` (x, y, zoom, rotation): `wiggle: { amplitude, frequency, seed? }` is camera shake ' +
      '(amplitude in px, zoom factor or degrees; null removes it), `loop` repeats the axis keys after the last one ("cycle", ' +
      '"pingpong", "none"). `clear: true` removes both. Acts on the current scene\'s camera.',
    inputSchema: obj({ axis: str, wiggle: { type: ['object', 'null'] }, loop: str, clear: bool }, ['axis']),
    run(session, a) {
      session.project = scoped(session, (p) => ({
        project: setCameraModifier(p, a.axis as never, { wiggle: a.wiggle as never, loop: a.loop as never, clear: a.clear as boolean | undefined }),
      })).project;
      return edited(session, `Camera ${a.axis} modifier updated.`);
    },
  },
  {
    name: 'camera_move',
    description: 'Animate the camera over [start, start+duration]: pan to (x,y) and/or zoom to a magnification (Ken-Burns).',
    inputSchema: obj({ x: num, y: num, zoom: num, start: num, duration: num, easing: str }),
    run(session, a) {
      const t = { start: a.start as number | undefined, duration: a.duration as number | undefined, easing: resolveEasing(session.project, a.easing) };
      session.project = scoped(session, (p) => {
        let proj = p;
        if (a.x !== undefined || a.y !== undefined) proj = panTo(proj, { x: a.x as number | undefined, y: a.y as number | undefined }, t);
        if (a.zoom !== undefined) proj = zoomTo(proj, a.zoom as number, t);
        return { project: proj };
      }).project;
      return edited(session, 'Camera move applied.');
    },
  },
  {
    name: 'describe',
    description:
      'Return a compact text summary of the current project (meta, assets, objects, animated tracks). ' +
      '`outline: true` returns the document tree instead: every scene, object, group and what each symbol instance draws, one indented line each.',
    inputSchema: obj({ outline: bool }),
    run(session, a) {
      return { content: [text(a.outline === true ? documentOutlineText(session.project) : describeProject(session.project))] };
    },
  },
  {
    name: 'outline',
    description:
      'The document tree as JSON: scenes > objects front-first > group children and symbol contents. Each node has kind, name, detail, ' +
      'objectId, path (symbol ids to edit_symbol into, outermost first) and children. `maxNodes` caps it (default 5000).',
    inputSchema: obj({ maxNodes: num }),
    run(session, a) {
      const o = documentOutline(session.project, typeof a.maxNodes === 'number' ? a.maxNodes : undefined);
      return { content: [text(JSON.stringify(o))] };
    },
  },
  {
    name: 'find',
    description:
      'Search the document. `kind`: "text" (text content), "font" (font families, incl. styled runs), "color" (fills, strokes, gradient stops, styled-run fills, ' +
      'color keys; `find` is a hex color, `tolerance` 0-255 per channel) or "name" (objects incl. symbol contents, Library items, scenes). Options: matchCase, ' +
      'wholeWord, regex, sceneId (only that scene). Returns each hit\'s id, label, value, match count and where it is (sceneId, path, objectId, assetId); ' +
      'colors painted from a global swatch say so.',
    inputSchema: obj({ kind: { type: 'string', enum: ['text', 'font', 'color', 'name'] }, find: str, matchCase: bool, wholeWord: bool, regex: bool, tolerance: num, sceneId: str }, ['kind', 'find']),
    run(session, a) {
      const hits = findInDocument(session.project, findQueryOf(a));
      if (hits.length === 0) return { content: [text('No matches.')] };
      const lines = hits.map((h) => `${h.id}: ${h.label} = ${JSON.stringify(h.value.length > 80 ? `${h.value.slice(0, 79)}…` : h.value)}${h.matches > 1 ? ` (${h.matches} matches)` : ''}${h.objectId ? ` @${h.path?.length ? `${h.path.join('>')}>` : ''}${h.objectId}` : ''}${h.swatch !== undefined ? ` [swatch ${h.swatch}]` : ''}`);
      return { content: [text(`${hits.length} place${hits.length === 1 ? '' : 's'}:\n${lines.join('\n')}`)] };
    },
  },
  {
    name: 'find_replace',
    description:
      'Find and replace across the document (same query as `find`). `replace` is the new text (with regex, $1 / $<name> work) or, for colors, a hex color. ' +
      '`ids` limits it to those hit ids from `find`. Styled text keeps its styles; wrapped text re-measures its lines; names never become empty; ' +
      'colors painted from a global swatch are left alone (change the swatch instead). One undo step.',
    inputSchema: obj({ kind: { type: 'string', enum: ['text', 'font', 'color', 'name'] }, find: str, replace: str, matchCase: bool, wholeWord: bool, regex: bool, tolerance: num, sceneId: str, ids: { type: 'array', items: str } }, ['kind', 'find', 'replace']),
    run(session, a) {
      let summary = { replaced: 0, skipped: [] as { label: string }[] };
      session.project = scoped(session, (p) => {
        const r = replaceInDocument(p, findQueryOf(a), a.replace as string, a.ids as string[] | undefined);
        summary = r;
        return { project: r.project };
      }).project;
      const skipped = summary.skipped.length ? ` Left ${summary.skipped.length} swatch-linked color${summary.skipped.length === 1 ? '' : 's'} alone.` : '';
      return edited(session, `Replaced ${summary.replaced} place${summary.replaced === 1 ? '' : 's'}.${skipped}`);
    },
  },
  {
    name: 'validate',
    description: 'Check the current project for problems (dangling refs, non-finite values, off-artboard, keyframes past duration, symbol cycles).',
    inputSchema: obj({}),
    run(session) {
      return { content: [text(validationText(session.project))] };
    },
  },
  {
    name: 'render_frame',
    description:
      'Render the current project at a given time (seconds, default 0) to a PNG so you can see it. Optional output width (default 480). ' +
      PREVIEW_DOC,
    inputSchema: obj({ time: num, width: num, ...PREVIEW_ARGS }),
    run(session, a) {
      const t = (a.time as number | undefined) ?? 0;
      const { project, note } = previewOf(session, a);
      const png = renderFramePng(project, t, { width: (a.width as number | undefined) ?? 480, region: a.region as Region | undefined });
      return { content: [text(`Frame at ${t}s${note}`), pngImage(png)] };
    },
  },
  {
    name: 'render_contact_sheet',
    description:
      'Render several moments of the animation as ONE labeled PNG grid (each cell shows its time and frame number): the quickest way to check timing, poses and spacing. ' +
      `count evenly spaced moments from the first frame to the last (default 9, max ${CONTACT_SHEET_MAX}) or exact \`times\` in seconds; columns (default near square); cellWidth px (default 200). ` +
      PREVIEW_DOC,
    inputSchema: obj({ count: num, times: { type: 'array', items: num }, columns: num, cellWidth: num, ...PREVIEW_ARGS }),
    run(session, a) {
      const { project, note } = previewOf(session, a);
      try {
        const sheet = renderContactSheet(project, {
          count: a.count as number | undefined,
          times: a.times as number[] | undefined,
          columns: a.columns as number | undefined,
          cellWidth: a.cellWidth as number | undefined,
          region: a.region as Region | undefined,
        });
        return {
          content: [
            text(`Contact sheet: ${sheet.times.length} frames (${sheet.columns}×${sheet.rows}) at ${sheet.times.map((t) => `${t}s`).join(', ')}${note}`),
            pngImage(sheet.png),
          ],
        };
      } catch (err) {
        return { isError: true, content: [text(`render_contact_sheet: ${(err as Error).message}`)] };
      }
    },
  },
  {
    name: 'render_gif',
    description: 'Render the animation as a looping animated GIF so you can watch it play. Optional fps and width (default 360). ' + PREVIEW_DOC,
    inputSchema: obj({ fps: num, width: num, ...PREVIEW_ARGS }),
    run(session, a) {
      const { project, note } = previewOf(session, a);
      const gif = renderGif(project, { fps: a.fps as number | undefined, width: (a.width as number | undefined) ?? 360, region: a.region as Region | undefined });
      return { content: [text(`Animated GIF of the current short${note}`), { type: 'image', data: toBase64(gif), mimeType: 'image/gif' }] };
    },
  },
  {
    name: 'render_sprite_sheet',
    description:
      'Render the animation as a sprite sheet for game engines: one PNG grid of frames plus its atlas JSON ' +
      '(TexturePacker JSON-hash frames that Phaser and PixiJS load, an animations list, and an Aseprite-style frame tag). ' +
      'fps (default the project fps, max 60), frameWidth in px (default 128; height keeps the artboard aspect), ' +
      'columns (default: as square as possible), padding between cells (default 0), background (default transparent). ' +
      'Sheets over 8192px a side or 600 frames are refused with the reason.',
    inputSchema: obj({ fps: num, frameWidth: num, columns: num, padding: num, background: { type: 'string' } }),
    run(session, a) {
      try {
        const sheet = renderSpriteSheet(session.project, {
          fps: (a.fps as number | undefined) ?? session.project.meta.fps,
          frameWidth: (a.frameWidth as number | undefined) ?? 128,
          columns: a.columns as number | undefined,
          padding: a.padding as number | undefined,
          background: a.background as string | undefined,
        });
        const { plan } = sheet;
        return {
          content: [
            text(`Sprite sheet: ${plan.frameCount} frames at ${plan.fps} fps, ${plan.columns}×${plan.rows} cells of ${plan.frameWidth}×${plan.frameHeight}px, ${plan.width}×${plan.height}px`),
            pngImage(sheet.png),
            text(JSON.stringify(sheet.atlas, null, 2)),
          ],
        };
      } catch (err) {
        return { isError: true, content: [text(`render_sprite_sheet: ${(err as Error).message}`)] };
      }
    },
  },
  {
    name: 'render_texture_atlas',
    description:
      "Pack library symbols into a texture atlas for game engines: every frame of each symbol's own timeline, trimmed to its drawn pixels, " +
      'identical frames stored once, in one PNG plus a TexturePacker JSON-hash atlas (Phaser, PixiJS) with one animation per symbol and a pivot at the symbol origin. ' +
      'symbols: ids or names (default every symbol). fps (default the project fps, max 60), scale px per unit (default 1), padding (default 2), ' +
      'maxSize (default 4096, max 8192), powerOfTwo, trim (default true), dedupe (default true). ' +
      'With path, the zip (<name>.png + <name>.json) is saved there. Returns the PNG and the atlas JSON.',
    inputSchema: obj({ symbols: ids, fps: num, scale: num, padding: num, maxSize: num, powerOfTwo: bool, trim: bool, dedupe: bool, path: str }),
    run(session, a) {
      try {
        const path = typeof a.path === 'string' && a.path ? a.path : undefined;
        const target = path ? checkWrite(session.sandbox, path, 'render_texture_atlas') : undefined;
        const atlas = renderTextureAtlas(session.project, {
          symbols: Array.isArray(a.symbols) ? (a.symbols as unknown[]).filter((x): x is string => typeof x === 'string') : undefined,
          fps: a.fps as number | undefined,
          scale: a.scale as number | undefined,
          padding: a.padding as number | undefined,
          maxSize: a.maxSize as number | undefined,
          powerOfTwo: a.powerOfTwo === true,
          trim: a.trim !== false,
          dedupe: a.dedupe !== false,
        });
        if (target) {
          mkdirSync(dirname(target), { recursive: true });
          writeFileSync(target, atlas.zip());
        }
        const n = atlas.plan.clips.length;
        const summary =
          `Texture atlas: ${n} symbol${n === 1 ? '' : 's'} (${atlas.plan.clips.map((c) => c.name).join(', ')}), ${atlas.frameCount} frames at ${atlas.plan.fps} fps ` +
          `(${atlas.uniqueCount} distinct), ${atlas.width}×${atlas.height}px${path ? `, saved to ${path}` : ''}` +
          atlas.warnings.map((w) => `\nWarning: ${w}`).join('');
        return { content: [text(summary), pngImage(atlas.png), text(JSON.stringify(atlas.atlas, null, 2))] };
      } catch (err) {
        return { isError: true, content: [text(`render_texture_atlas: ${(err as Error).message.replace(/^savig\/core: /, '')}`)] };
      }
    },
  },
  ...(['apng', 'webp'] as const).map((format) => ({
    name: `render_${format}`,
    description:
      `Render the animation as a lossless ${format === 'apng' ? 'animated PNG (APNG)' : 'animated WebP'} with full alpha (transparent by default), ` +
      'returned as an image and, with path, saved there. fps (default the project fps, max 60), width in px (default 360 inline / the artboard width with path; max 3840), ' +
      'loop (default true; false plays once), background (default transparent). Identical frames merge and later frames store only what changed.',
    inputSchema: obj({ fps: num, width: num, loop: bool, background: str, path: str }),
    run(session: Session, a: Record<string, unknown>): ToolResult {
      try {
        const path = typeof a.path === 'string' && a.path ? a.path : undefined;
        const target = path ? checkWrite(session.sandbox, path, `render_${format}`) : undefined;
        const r = renderAnimatedImage(session.project, format, {
          fps: a.fps as number | undefined,
          width: (a.width as number | undefined) ?? (path ? undefined : 360),
          loop: a.loop as boolean | undefined,
          background: a.background as string | undefined,
        });
        if (target) {
          mkdirSync(dirname(target), { recursive: true });
          writeFileSync(target, r.bytes);
        }
        const summary = `${format === 'apng' ? 'APNG' : 'Animated WebP'}: ${r.frameCount} frames at ${r.fps} fps, ${r.width}×${r.height}px, ${r.bytes.length} bytes${path ? `, saved to ${path}` : ''}`;
        return { content: [text(summary), { type: 'image', data: toBase64(r.bytes), mimeType: format === 'apng' ? 'image/png' : 'image/webp' }] };
      } catch (err) {
        return { isError: true, content: [text(`render_${format}: ${(err as Error).message.replace(/^savig\/core: /, '')}`)] };
      }
    },
  })),
  {
    name: 'render_video',
    description:
      'Save the animation as a video file at `path` with the system ffmpeg (SAVIG_FFMPEG_PATH or on PATH), using the editor\'s encoder settings. ' +
      'format mp4 (H.264), webm (VP9) or mov (QuickTime ProRes). transparent: true keeps the alpha channel (webm VP9 alpha, mov ProRes 4444; ' +
      'mp4 cannot). fps (default the project fps, max 60), width (default the artboard width, max 3840), background for opaque video ' +
      '(default white). Silent: the sound mix needs the editor. At most 3600 frames.',
    inputSchema: obj({ path: str, format: { type: 'string', enum: ['mp4', 'webm', 'mov'] }, transparent: bool, fps: num, width: num, background: str }, ['path', 'format']),
    run(session, a) {
      try {
        const target = checkWrite(session.sandbox, a.path as string, 'render_video');
        const r = renderVideo(session.project, {
          format: a.format as VideoFormatName,
          ...(a.transparent !== undefined ? { transparent: a.transparent as boolean } : {}),
          ...(a.fps !== undefined ? { fps: a.fps as number } : {}),
          ...(a.width !== undefined ? { width: a.width as number } : {}),
          ...(a.background !== undefined ? { background: a.background as string } : {}),
        });
        mkdirSync(dirname(target), { recursive: true });
        writeFileSync(target, r.bytes);
        return { content: [text(`${String(a.format).toUpperCase()} (${r.codec}${a.transparent ? ', with alpha' : ''}): ${r.frameCount} frames at ${r.fps} fps, ${r.width}×${r.height}px, ${r.bytes.length} bytes, saved to ${a.path as string}`)] };
      } catch (err) {
        return { isError: true, content: [text(`render_video: ${(err as Error).message.replace(/^savig\/core: /, '')}`)] };
      }
    },
  },
  {
    name: 'render_frames',
    description:
      'Save the animation as a frame sequence, one image per frame named <name>_0001.png and so on (the editor\'s naming). ' +
      'path: a folder to create (frames inside it; existing files are not overwritten) or a .zip. format png (default) or svg; ' +
      'fps (default the project fps, max 120), width (PNG, default the artboard width), from / to (1-based frame range, default all), ' +
      'background (PNG, default transparent). At most 3600 frames.',
    inputSchema: obj({ path: str, format: { type: 'string', enum: ['png', 'svg'] }, fps: num, width: num, from: num, to: num, background: str }, ['path']),
    run(session, a) {
      try {
        const path = a.path as string;
        const target = checkWrite(session.sandbox, path, 'render_frames');
        const r = renderFrameSequence(session.project, {
          format: (a.format as 'png' | 'svg' | undefined) ?? 'png',
          fps: a.fps as number | undefined,
          width: a.width as number | undefined,
          from: a.from as number | undefined,
          to: a.to as number | undefined,
          background: a.background as string | undefined,
        });
        if (/\.zip$/i.test(path)) {
          mkdirSync(dirname(target), { recursive: true });
          writeFileSync(target, r.zip());
        } else {
          mkdirSync(target, { recursive: true });
          for (const f of r.files) writeFileSync(joinPath(target, f.name), f.bytes, { flag: 'wx' });
        }
        const { plan } = r;
        return { content: [text(`Saved ${r.files.length} ${plan.format.toUpperCase()} frames (${r.files[0].name} … ${r.files[r.files.length - 1].name}) at ${plan.fps} fps${plan.format === 'png' ? `, ${plan.width}×${plan.height}px` : ''} to ${path}`)] };
      } catch (err) {
        const e = err as NodeJS.ErrnoException;
        const m = e.code === 'EEXIST' ? 'a frame file already exists there; pick a new folder' : e.message.replace(/^savig\/core: /, '');
        return { isError: true, content: [text(`render_frames: ${m}`)] };
      }
    },
  },
  {
    name: 'add_captions',
    description:
      'Captions: add a caption track from SRT or WebVTT, given as `text` or read from `path` (.srt / .vtt). Times are on the movie\'s master timeline. ' +
      'The default track (default: true, else the first) shows in the editor and the published player (with a CC toggle) and is burned into MP4 / WebM video. ' +
      'Markup in cues is reduced to plain text. label names the track (e.g. "English"), lang is a language tag (e.g. "en").',
    inputSchema: obj({ text: str, path: str, label: str, lang: str, default: bool, id: str }),
    run(session, a) {
      if ((a.path === undefined) === (a.text === undefined)) return { isError: true, content: [text('add_captions: give exactly one of `path` or `text`')] };
      let source = a.text as string | undefined;
      if (a.path !== undefined) {
        const path = resolvePath(a.path as string);
        try {
          source = readFileSync(checkRead(session.sandbox, path, 'add_captions'), 'utf8');
        } catch (e) {
          if (/is outside the folders/.test((e as Error).message)) return { isError: true, content: [text((e as Error).message)] };
          return { isError: true, content: [text(`add_captions: cannot read ${path}: ${(e as Error).message}`)] };
        }
      }
      const fileName = typeof a.path === 'string' ? a.path.replace(/^.*[\\/]/, '').replace(/\.(srt|vtt)$/i, '') : undefined;
      const r = addCaptions(session.project, source!, {
        ...(typeof a.label === 'string' ? { label: a.label } : fileName ? { label: fileName } : {}),
        ...(typeof a.lang === 'string' ? { lang: a.lang } : {}),
        ...(a.default === true ? { default: true } : {}),
        ...(typeof a.id === 'string' ? { id: a.id } : {}),
      });
      session.project = r.project;
      const track = r.project.captions!.find((t) => t.id === r.trackId)!;
      return edited(session, `Added caption track "${track.label}" (${r.trackId}) with ${track.cues.length} cue(s).`);
    },
  },
  {
    name: 'remove_captions',
    description: 'Remove one caption track by trackId, or every caption track when trackId is left out.',
    inputSchema: obj({ trackId: str }),
    run(session, a) {
      session.project = removeCaptions(session.project, a.trackId as string | undefined);
      return edited(session, a.trackId ? `Removed caption track "${a.trackId as string}".` : 'Removed all captions.');
    },
  },
  {
    name: 'set_accessibility',
    description:
      'Accessibility for the published HTML page on top-level objects (root or scene timeline): name (what a screen reader announces), description (read after it), ' +
      'tabIndex (keyboard order, 1 = first; buttons without one follow the drawing order), hidden (decoration a screen reader skips; not for clickable objects). ' +
      'Buttons and objects with click behaviors are focusable and Enter or Space presses them. A value sets, null clears, absent keeps. validate warns about unnamed buttons.',
    inputSchema: obj(
      { ids, name: { type: ['string', 'null'] }, description: { type: ['string', 'null'] }, tabIndex: { type: ['number', 'null'] }, hidden: { type: ['boolean', 'null'] } },
      ['ids'],
    ),
    run(session, a) {
      const list = a.ids as string[];
      const patch: AccessibilityPatch = {};
      for (const k of ['name', 'description', 'tabIndex', 'hidden'] as const) if (k in a) (patch as Record<string, unknown>)[k] = a[k];
      session.project = scoped(session, (p) => ({ project: setAccessibility(p, list, patch) })).project;
      return edited(session, `Set accessibility on ${list.length} object${list.length === 1 ? '' : 's'}.`);
    },
  },
  {
    name: 'set_publish_settings',
    description:
      'HTML publish settings, stored in the document and used by export_html and the editor\'s Export HTML: ' +
      'scale "fit" (default) | "fill" (cover, crops) | "stretch" | "none" (artboard pixel size), align "center" | "top-left" (with scale none), ' +
      'background (CSS color of the page), autoplay (false = waits for a click or tap, showing posterTime seconds), loop (overrides the document), ' +
      'preloader (a "Loading…" line until the player starts), title (page title), separateFiles (savig-project.json beside index.html; needs a web server), ' +
      'description (what the animation shows, for screen readers), reducedMotion "pause" (visitors who ask for reduced motion get a paused poster frame and click to play) | "play". ' +
      'A value sets, null clears, absent keeps; replace: true starts from none. No settings = the plain page.',
    inputSchema: obj({
      scale: { type: ['string', 'null'], enum: ['fit', 'fill', 'stretch', 'none', null] },
      align: { type: ['string', 'null'], enum: ['center', 'top-left', null] },
      background: { type: ['string', 'null'] },
      autoplay: { type: ['boolean', 'null'] },
      posterTime: { type: ['number', 'null'] },
      loop: { type: ['boolean', 'null'] },
      preloader: { type: ['boolean', 'null'] },
      title: { type: ['string', 'null'] },
      separateFiles: { type: ['boolean', 'null'] },
      description: { type: ['string', 'null'] },
      reducedMotion: { type: ['string', 'null'], enum: ['play', 'pause', null] },
      replace: bool,
    }),
    run(session, a) {
      const { replace, ...patch } = a;
      try {
        session.project = setPublishSettings(session.project, patch as never, { replace: replace === true });
      } catch (err) {
        return { isError: true, content: [text(`set_publish_settings: ${(err as Error).message.replace(/^savig\/core: /, '')}`)] };
      }
      const now = publishSettingsOf(session.project);
      return edited(session, Object.keys(now).length ? `HTML publish settings: ${JSON.stringify(now)}.` : 'HTML publish settings cleared (plain page).');
    },
  },
  {
    name: 'export_html',
    description:
      'Save the interactive HTML bundle (a zip with index.html and the savig-runtime.js player, plus savig-project.json with separateFiles) ' +
      'to path, using the document\'s publish settings (set_publish_settings). ".zip" is added when missing.',
    inputSchema: obj({ path: str }, ['path']),
    run(session, a) {
      try {
        const given = a.path as string;
        const path = /\.zip$/i.test(given) ? given : `${given}.zip`;
        const target = checkWrite(session.sandbox, path, 'export_html');
        const bytes = exportProject(session.project, session.binaries ?? {});
        mkdirSync(dirname(target), { recursive: true });
        writeFileSync(target, bytes);
        const s = publishSettingsOf(session.project);
        return { content: [text(`Saved the HTML bundle (${bytes.length} bytes) to ${path}${Object.keys(s).length ? ` with publish settings ${JSON.stringify(s)}` : ''}.`)] };
      } catch (err) {
        return { isError: true, content: [text(`export_html: ${(err as Error).message}`)] };
      }
    },
  },
  {
    name: 'export_svg',
    description:
      'Return the self-contained SVG document for the current project (the deliverable). ' +
      'format: "smil" (default) — SMIL-animated, plays anywhere including <img>; ' +
      '"css" — animated by CSS @keyframes only (no SMIL, no script: survives sanitizers that strip SMIL, and the host page can pause it with CSS; ' +
      'gradient geometry, filter parameters and textPath offsets hold, and Safari shows path morphs at their first frame); ' +
      '"static" — the frame-0 snapshot. (animated:false = "static".)',
    inputSchema: obj({ format: { type: 'string', enum: ['smil', 'css', 'static'] }, animated: bool }),
    run(session, a) {
      const format = (a.format as string | undefined) ?? ((a.animated as boolean | undefined) === false ? 'static' : 'smil');
      if (format !== 'smil' && format !== 'css' && format !== 'static') {
        return { isError: true, content: [text(`export_svg: format must be "smil", "css" or "static" (got "${format}")`)] };
      }
      const markup =
        format === 'css' ? renderCssSvgNode(session.project) : format === 'smil' ? renderAnimatedSvgNode(session.project) : renderProjectDocument(session.project);
      return { content: [text(markup)] };
    },
  },
  {
    name: 'export_lottie',
    description:
      'Return the current project as Lottie (bodymovin) JSON for lottie-web, iOS and Android players. ' +
      'Every scene, camera, mask (as a track matte), image, gradient, trim and dash is carried; the motion is sampled once per frame. ' +
      'Filters, text, SVG assets and outer masks of nested masks are not carried: they are listed after the JSON as warnings.',
    inputSchema: obj({}),
    run(session) {
      const { animation, warnings } = exportLottie(session.project);
      const content = [text(JSON.stringify(animation))];
      if (warnings.length) content.push(text(`Warnings:\n${warnings.map((w) => `- ${w}`).join('\n')}`));
      return { content };
    },
  },
  {
    name: 'list_templates',
    description: 'List the built-in example shorts (id, title, description) — good starting points to load and adapt.',
    inputSchema: obj({}),
    run() {
      return { content: [text(templates.map((t) => `- ${t.id}: ${t.title} — ${t.description}`).join('\n'))] };
    },
  },
  {
    name: 'load_template',
    description: 'Replace the working project with a built-in example short (see list_templates).',
    inputSchema: obj({ id: str }, ['id']),
    run(session, a) {
      const t = getTemplate(a.id as string);
      if (!t) return { content: [text(`Unknown template: ${a.id}. Use list_templates.`)], isError: true };
      session.project = t.build();
      detachFile(session);
      session.currentSceneId = session.project.scenes?.[0]?.id;
      delete session.editingSymbolId;
      return edited(session, `Loaded template "${t.id}" (${t.title}).`);
    },
  },
  {
    name: 'get_dsl',
    description: 'Return the current project as a ShortDoc (declarative JSON) for inspection or re-editing.',
    inputSchema: obj({}),
    run(session) {
      return { content: [text(JSON.stringify(decompileProject(session.project), null, 2))] };
    },
  },
  {
    name: 'add_scene',
    description: 'Add a new empty scene (shot) to the sequence and make it the current target for subsequent object edits. Auto-converts a single-scene short to multi-scene. Optional name, duration (s), afterIndex.',
    inputSchema: obj({ name: str, duration: num, afterIndex: num }),
    run(session, a) {
      const r = addScene(session.project, { name: a.name as string | undefined, duration: a.duration as number | undefined, afterIndex: a.afterIndex as number | undefined });
      session.project = r.project;
      session.currentSceneId = r.sceneId;
      delete session.editingSymbolId;
      return edited(session, `Added scene "${r.sceneId}" (now current).`);
    },
  },
  {
    name: 'remove_scene',
    description: 'Remove a scene by id. Reverts to a single-scene short when one scene remains.',
    inputSchema: obj({ sceneId: str }, ['sceneId']),
    run(session, a) {
      session.project = removeScene(session.project, a.sceneId as string);
      if (!session.project.scenes || !session.project.scenes.some((s) => s.id === session.currentSceneId)) {
        session.currentSceneId = session.project.scenes?.[0]?.id;
        delete session.editingSymbolId;
      }
      return edited(session, `Removed scene "${a.sceneId as string}".`);
    },
  },
  {
    name: 'reorder_scene',
    description: 'Move a scene to a new index in the play order.',
    inputSchema: obj({ sceneId: str, toIndex: num }, ['sceneId', 'toIndex']),
    run(session, a) {
      session.project = reorderScene(session.project, a.sceneId as string, a.toIndex as number);
      return edited(session, `Reordered scene "${a.sceneId as string}" to index ${a.toIndex as number}.`);
    },
  },
  {
    name: 'set_scene_duration',
    description: 'Set a scene\'s on-screen duration in seconds.',
    inputSchema: obj({ sceneId: str, duration: num }, ['sceneId', 'duration']),
    run(session, a) {
      session.project = setSceneDuration(session.project, a.sceneId as string, a.duration as number);
      return edited(session, `Set scene "${a.sceneId as string}" duration to ${a.duration as number}s.`);
    },
  },
  {
    name: 'set_scene_transition',
    description: 'Set the transition INTO a scene from the previous one: cut (default), crossfade (needs duration), or dip (needs duration + color). Transition playback renders in a later slice; this sets the data.',
    inputSchema: obj({ sceneId: str, kind: { type: 'string', enum: ['cut', 'crossfade', 'dip'] }, duration: num, color: str }, ['sceneId', 'kind']),
    run(session, a) {
      const kind = a.kind as 'cut' | 'crossfade' | 'dip';
      if (kind !== 'cut' && typeof a.duration !== 'number') {
        throw new Error(`savig/mcp: set_scene_transition kind "${kind}" requires a numeric duration`);
      }
      if (kind === 'dip' && typeof a.color !== 'string') {
        throw new Error(`savig/mcp: set_scene_transition kind "dip" requires a color string`);
      }
      let transition: Transition;
      if (kind === 'cut') transition = { kind: 'cut' };
      else if (kind === 'crossfade') transition = { kind: 'crossfade', duration: a.duration as number };
      else transition = { kind: 'dip', duration: a.duration as number, color: a.color as string };
      session.project = setSceneTransition(session.project, a.sceneId as string, transition);
      return edited(session, `Set scene "${a.sceneId as string}" transition to ${kind}.`);
    },
  },
  {
    name: 'select_scene',
    description: 'Make a scene the current target for subsequent object edits (does not change the project).',
    inputSchema: obj({ sceneId: str }, ['sceneId']),
    run(session, a) {
      const id = a.sceneId as string;
      if (!session.project.scenes?.some((s) => s.id === id)) throw new Error(`savig/mcp: no scene with id "${id}"`);
      session.currentSceneId = id;
      delete session.editingSymbolId;
      return edited(session, `Selected scene "${id}".`);
    },
  },
  {
    name: 'list_scenes',
    description: 'List the scenes (id, name, duration, object count) in play order, marking the current target scene. Use the ids with select_scene / remove_scene / reorder_scene.',
    inputSchema: obj({}),
    run(session) {
      const scenes = session.project.scenes;
      if (!scenes) return { content: [text('Single-scene short (no scene sequence). Use add_scene to start sequencing.')] };
      const lines = scenes.map((s, i) => `${i}. ${s.id === session.currentSceneId ? '→ ' : '  '}"${s.name}" [${s.id}] — ${s.duration}s, ${s.objects.length} objs${s.transitionIn && s.transitionIn.kind !== 'cut' ? `, ${s.transitionIn.kind}-in` : ''}`);
      return { content: [text(`Scenes (${scenes.length}):\n${lines.join('\n')}`)] };
    },
  },
  {
    name: 'add_audio_track',
    description:
      'Add a mixer lane (multitrack audio) — PROJECT-level (the master timeline), not scene-scoped. ' +
      'gain: 0..1 linear (default 1). pan: -1..1, 0 = centre (default: no pan). ' +
      'filter_kind: lowpass/highpass with filter_frequency 10..24000 Hz (default 1000 when a kind is given without one).',
    inputSchema: obj({ name: str, gain: num, pan: num, filter_kind: { type: 'string', enum: ['lowpass', 'highpass'] }, filter_frequency: num }),
    run(session, a) {
      const filter = a.filter_kind !== undefined
        ? { kind: a.filter_kind as 'lowpass' | 'highpass', frequency: (a.filter_frequency as number | undefined) ?? 1000 }
        : undefined;
      const r = addAudioTrack(session.project, {
        name: a.name as string | undefined,
        gain: a.gain as number | undefined,
        pan: a.pan as number | undefined,
        filter,
      });
      session.project = r.project;
      return edited(session, `Audio track "${r.id}" added.`);
    },
  },
  {
    name: 'set_audio_track',
    description:
      'Update a mixer lane. gain: 0..1 linear. pan: -1..1, 0 clears back to centre. muted/solo: booleans. ' +
      'filter_kind: \'none\' clears the filter, otherwise lowpass/highpass with filter_frequency 10..24000 Hz (default 1000 when omitted).',
    inputSchema: obj({ trackId: str, name: str, gain: num, muted: bool, solo: bool, pan: num, filter_kind: { type: 'string', enum: ['none', 'lowpass', 'highpass'] }, filter_frequency: num }, ['trackId']),
    run(session, a) {
      const trackId = a.trackId as string;
      if (!(session.project.audioTracks ?? []).some((t) => t.id === trackId)) {
        throw new Error(`savig/mcp: no audio track with id "${trackId}"`);
      }
      if (a.pan !== undefined || a.filter_kind !== undefined) {
        const filter =
          a.filter_kind === undefined
            ? undefined
            : a.filter_kind === 'none'
              ? null
              : { kind: a.filter_kind as 'lowpass' | 'highpass', frequency: (a.filter_frequency as number | undefined) ?? 1000 };
        session.project = setTrackEffect(session.project, trackId, { pan: a.pan as number | undefined, filter });
      }
      if (a.name !== undefined || a.gain !== undefined || a.muted !== undefined || a.solo !== undefined) {
        session.project = {
          ...session.project,
          audioTracks: (session.project.audioTracks ?? []).map((t) =>
            t.id === trackId
              ? {
                  ...t,
                  ...(a.name !== undefined ? { name: a.name as string } : {}),
                  ...(a.gain !== undefined ? { gain: a.gain as number } : {}),
                  ...(a.muted !== undefined ? { muted: a.muted as boolean } : {}),
                  ...(a.solo !== undefined ? { solo: a.solo as boolean } : {}),
                }
              : t,
          ),
        };
      }
      return edited(session, `Audio track "${trackId}" updated.`);
    },
  },
  {
    name: 'add_audio_clip',
    description:
      'Add an audio clip to the PROJECT-level master timeline (not scene-scoped). at/inPoint/outPoint are seconds ' +
      '(inPoint must be < outPoint, and within the asset\'s duration). trackId optional — absent or a dangling id ' +
      'plays on the implicit default lane. volume: 0..1 linear (default 1). fadeIn/fadeOut: seconds, clamped to the clip length at runtime. ' +
      SOUND_HELP,
    inputSchema: obj({ assetId: str, at: num, inPoint: num, outPoint: num, trackId: str, volume: num, fadeIn: num, fadeOut: num, ...SOUND_PROPS }, ['assetId', 'at', 'inPoint', 'outPoint']),
    run(session, a) {
      const r = addAudioClip(session.project, {
        assetId: a.assetId as string,
        trackId: a.trackId as string | undefined,
        at: a.at as number,
        inPoint: a.inPoint as number,
        outPoint: a.outPoint as number,
        volume: a.volume as number | undefined,
        fadeIn: a.fadeIn as number | undefined,
        fadeOut: a.fadeOut as number | undefined,
        ...soundArgs(a),
      });
      session.project = r.project;
      return edited(session, `Audio clip "${r.id}" added.`);
    },
  },
  {
    name: 'set_audio_clip',
    description:
      'Update an existing audio clip. at/inPoint/outPoint are seconds. trackId \'\' (empty string) clears back to the ' +
      'default lane. fadeIn/fadeOut: seconds, a value of 0 clears the fade (clamped to the clip length at runtime). volume: 0..1 linear. ' +
      SOUND_HELP + ' sync/repeat/loop also work on a sound inside a symbol (see add_symbol_sound).',
    inputSchema: obj({ clipId: str, at: num, inPoint: num, outPoint: num, trackId: str, fadeIn: num, fadeOut: num, volume: num, ...SOUND_PROPS }, ['clipId']),
    run(session, a) {
      const clipId = a.clipId as string;
      const sound = soundArgs(a);
      if (!session.project.audioClips.some((c) => c.id === clipId)) {
        const onlySound = ['at', 'inPoint', 'outPoint', 'trackId', 'fadeIn', 'fadeOut', 'volume'].every((k) => a[k] === undefined);
        if (onlySound && Object.keys(sound).length) {
          session.project = setClipSound(session.project, clipId, sound); // a symbol's sound
          return edited(session, `Sound "${clipId}" updated.`);
        }
        throw new Error(`savig/mcp: no audio clip with id "${clipId}"`);
      }
      if (Object.keys(sound).length) session.project = setClipSound(session.project, clipId, sound);
      session.project = {
        ...session.project,
        audioClips: session.project.audioClips.map((c) => {
          if (c.id !== clipId) return c;
          const next = { ...c };
          if (a.at !== undefined) next.startTime = a.at as number;
          if (a.inPoint !== undefined) next.inPoint = a.inPoint as number;
          if (a.outPoint !== undefined) next.outPoint = a.outPoint as number;
          if (a.volume !== undefined) next.volume = a.volume as number;
          if (a.trackId !== undefined) {
            if (a.trackId === '') delete next.trackId;
            else next.trackId = a.trackId as string;
          }
          for (const key of ['fadeIn', 'fadeOut'] as const) {
            const v = a[key] as number | undefined;
            if (v === undefined) continue;
            if (v === 0) delete next[key];
            else next[key] = v;
          }
          return next;
        }),
      };
      return edited(session, `Audio clip "${clipId}" updated.`);
    },
  },
  {
    name: 'add_symbol_sound',
    description:
      'Put a sound on a symbol\'s own timeline (Animate: a sound on a frame inside a movie clip). Every instance plays it as its own clock reaches `at` ' +
      '(seconds on the symbol\'s timeline), on every loop of a looping instance; hidden and frozen instances stay silent. ' +
      'inPoint/outPoint trim the source (outPoint defaults to the asset\'s duration). ' + SOUND_HELP,
    inputSchema: obj({ symbolId: str, assetId: str, at: num, inPoint: num, outPoint: num, volume: num, trackId: str, ...SOUND_PROPS }, ['symbolId', 'assetId']),
    run(session, a) {
      const r = addSymbolSound(session.project, a.symbolId as string, {
        assetId: a.assetId as string,
        at: a.at as number | undefined,
        inPoint: a.inPoint as number | undefined,
        outPoint: a.outPoint as number | undefined,
        volume: a.volume as number | undefined,
        trackId: a.trackId as string | undefined,
        ...soundArgs(a),
      });
      session.project = r.project;
      return edited(session, `Sound "${r.id}" added to symbol "${a.symbolId}".`);
    },
  },
  {
    name: 'remove_symbol_sound',
    description: 'Remove a sound from a symbol\'s own timeline.',
    inputSchema: obj({ symbolId: str, clipId: str }, ['symbolId', 'clipId']),
    run(session, a) {
      session.project = removeSymbolSound(session.project, a.symbolId as string, a.clipId as string);
      return edited(session, `Sound "${a.clipId}" removed.`);
    },
  },
  {
    name: 'set_button_sound',
    description:
      'Give a button symbol a sound per state (Animate: a sound on the Over or Down frame): every instance plays it as it enters that state, ' +
      'in interactive players (editor preview, exported HTML). state: "over", "down" or "up". assetId: an audio asset; omit or "" to clear.',
    inputSchema: obj({ symbolId: str, state: str, assetId: str }, ['symbolId', 'state']),
    run(session, a) {
      const state = a.state as string;
      if (state !== 'over' && state !== 'down' && state !== 'up') {
        return { isError: true, content: [text('set_button_sound: state must be "over", "down" or "up"')] };
      }
      const assetId = (a.assetId as string | undefined) || null;
      session.project = setButtonSound(session.project, a.symbolId as string, state, assetId);
      return edited(session, `Button "${a.symbolId}" ${state} sound ${assetId ? 'set' : 'cleared'}.`);
    },
  },
  {
    name: 'remove_audio_track',
    description: 'Remove a mixer lane. Clips assigned to it fall back to the default lane (their trackId is cleared, not the clip deleted).',
    inputSchema: obj({ trackId: str }, ['trackId']),
    run(session, a) {
      const trackId = a.trackId as string;
      const remaining = (session.project.audioTracks ?? []).filter((t) => t.id !== trackId);
      session.project = {
        ...omitAudioTracks(session.project),
        ...(remaining.length ? { audioTracks: remaining } : {}), // absent stays absent
        audioClips: session.project.audioClips.map((c) => (c.trackId === trackId ? omitClipTrackId(c) : c)),
      };
      return edited(session, `Audio track "${trackId}" removed.`);
    },
  },
  {
    name: 'remove_audio_clip',
    description: 'Remove an audio clip from the master timeline.',
    inputSchema: obj({ clipId: str }, ['clipId']),
    run(session, a) {
      const clipId = a.clipId as string;
      session.project = { ...session.project, audioClips: session.project.audioClips.filter((c) => c.id !== clipId) };
      return edited(session, `Audio clip "${clipId}" removed.`);
    },
  },
  {
    name: 'add_behavior',
    description:
      'Attach a behavior (event → actions) to an object, or add a project-level global handler when objectId is omitted. ' +
      'Pointer events (click/pointerdown/pointerup/hoverEnter/hoverLeave/drop) go on an object; global events ' +
      '(keydown/keyup/sceneStart/sceneEnd/tick/timer) are project handlers — validate flags a mismatched placement. ' +
      'key is required for keydown/keyup (exact KeyboardEvent.key, e.g. "ArrowLeft") and timer (the timer name). sceneId (sceneStart/sceneEnd) ' +
      'restricts to one scene; absent = every scene. actions: an array of { kind, args?, if? } — kind one of ' +
      'play/pause/stop/seek/gotoScene/setVar/show/hide/setOpacity/setPosition/setText/playSound/stopSound/stopAllSounds/' +
      'clipPlay/clipStop/clipGoto/clipStep/startDrag/stopDrag/startTimer/stopTimer/openUrl/setRotation/setScale/setFill. ' +
      'playSound takes args.assetId (an audio asset) and an optional args.volume expression (0..1); stopSound takes ' +
      'args.assetId; stopAllSounds stops every sound scripts and buttons started. ' +
      'Movie clips (args.targetId = a top-level symbol instance): clipPlay / clipStop run or hold its own timeline (on real time, ' +
      'even while the main timeline is stopped); clipGoto jumps to args.frame (expression, 1-based) or args.label (a frame label ' +
      'inside the symbol; describe lists labels=[...]) and plays when args.play is "true", else stops; clipStep moves args.by frames (default 1). ' +
      'startDrag makes the object follow the pointer (args.lockCenter "true" centres it) until the next release or stopDrag, then fires its drop event. ' +
      'startTimer: args.name, args.seconds (expression), args.repeat "true"; the project\'s timer handlers with key = name run when it fires; stopTimer: args.name. ' +
      'openUrl: args.url (http(s) or mailto only), args.newWindow "true". setRotation args.value (degrees), setScale args.x / args.y (factors), ' +
      'setFill args.value (a colour expression such as \'#ff0000\') change the object\'s look about its centre. Object actions ' +
      '(show/hide/setOpacity/setPosition/setText/clip*/startDrag/setRotation/setScale/setFill) default to the behavior\'s own object; on a project handler they ' +
      'REQUIRE an explicit args.targetId. objectId is looked up across every scene, not just the one you\'re editing. ' +
      SCRIPT_CHEATSHEET,
    inputSchema: obj(
      { objectId: str, event: str, key: str, sceneId: str, actions: { type: 'array', items: { type: 'object' } } },
      ['event', 'actions'],
    ),
    run(session, a) {
      const objectId = (a.objectId as string | undefined) ?? null;
      const r = addBehavior(session.project, objectId, {
        event: a.event as Behavior['event'],
        ...(a.key !== undefined ? { key: a.key as string } : {}),
        ...(a.sceneId !== undefined ? { sceneId: a.sceneId as string } : {}),
        actions: a.actions as BehaviorAction[],
      });
      session.project = r.project;
      return edited(session, `Behavior "${r.id}" added${objectId ? ` to "${objectId}"` : ' as a project handler'}.`);
    },
  },
  {
    name: 'set_behavior',
    description:
      `Update an existing behavior's event/key/sceneId/actions (partial patch — omitted fields are unchanged). ` +
      'Pass the same objectId used to create it (absent = project handler). ' + SCRIPT_CHEATSHEET,
    inputSchema: obj(
      { objectId: str, behaviorId: str, event: str, key: str, sceneId: str, actions: { type: 'array', items: { type: 'object' } } },
      ['behaviorId'],
    ),
    run(session, a) {
      const objectId = (a.objectId as string | undefined) ?? null;
      const behaviorId = a.behaviorId as string;
      const patch: Partial<Omit<Behavior, 'id'>> = {
        ...(a.event !== undefined ? { event: a.event as Behavior['event'] } : {}),
        ...(a.key !== undefined ? { key: a.key as string } : {}),
        ...(a.sceneId !== undefined ? { sceneId: a.sceneId as string } : {}),
        ...(a.actions !== undefined ? { actions: a.actions as BehaviorAction[] } : {}),
      };
      session.project = updateBehavior(session.project, objectId, behaviorId, patch);
      return edited(session, `Behavior "${behaviorId}" updated.`);
    },
  },
  {
    name: 'remove_behavior',
    description:
      'Remove a behavior from an object, or a project-level handler when objectId is omitted. ' + SCRIPT_CHEATSHEET,
    inputSchema: obj({ objectId: str, behaviorId: str }, ['behaviorId']),
    run(session, a) {
      const objectId = (a.objectId as string | undefined) ?? null;
      const behaviorId = a.behaviorId as string;
      session.project = removeBehavior(session.project, objectId, behaviorId);
      return edited(session, `Behavior "${behaviorId}" removed.`);
    },
  },
  {
    name: 'list_code_snippets',
    description:
      'The Code Snippets catalog (ready-made behaviors, as in the editor\'s Code Snippets dialog): one line per snippet with its id, ' +
      'what it does, and whether it goes on an object (objectId) or is a project handler, and what targetId it needs. Add one with add_code_snippet.',
    inputSchema: obj({}),
    run() {
      return { content: [text(codeSnippetList())] };
    },
  },
  {
    name: 'add_code_snippet',
    description:
      'Add a Code Snippet by id (see list_code_snippets): object snippets go on objectId, global ones become project handlers; ' +
      'targetId names the object it acts on when the snippet needs one (a symbol instance for movie-clip snippets). ' +
      'Variables the snippet reads are declared when missing. One undo step.',
    inputSchema: obj({ snippetId: str, objectId: str, targetId: str }, ['snippetId']),
    run(session, a) {
      const r = addCodeSnippet(session.project, a.snippetId as string, {
        ...(typeof a.objectId === 'string' ? { objectId: a.objectId } : {}),
        ...(typeof a.targetId === 'string' ? { targetId: a.targetId } : {}),
      });
      session.project = r.project;
      return edited(session, `Snippet "${a.snippetId}" added (${r.ids.length} behavior${r.ids.length === 1 ? '' : 's'}: ${r.ids.join(', ')}).`);
    },
  },
  {
    name: 'set_variable',
    description:
      'Declare or update a project-level interaction variable (upsert by name). initial (number/string/boolean) is ' +
      'its DECLARED reset value only — reset() restores it, but a setVar action may store a different type at ' +
      'runtime (dynamically typed). ' + SCRIPT_CHEATSHEET,
    inputSchema: obj({ name: str, initial: {} }, ['name', 'initial']),
    run(session, a) {
      session.project = setVariable(session.project, a.name as string, a.initial as Value);
      return edited(session, `Variable "${a.name}" set.`);
    },
  },
  {
    name: 'remove_variable',
    description: 'Remove a declared project-level interaction variable. ' + SCRIPT_CHEATSHEET,
    inputSchema: obj({ name: str }, ['name']),
    run(session, a) {
      session.project = removeVariable(session.project, a.name as string);
      return edited(session, `Variable "${a.name}" removed.`);
    },
  },
];

function styleFrom(a: Record<string, unknown>): Partial<VectorStyle> | undefined {
  const style: Partial<VectorStyle> = {};
  if (typeof a.fill === 'string') style.fill = a.fill;
  if (typeof a.stroke === 'string') style.stroke = a.stroke;
  if (typeof a.strokeWidth === 'number') style.strokeWidth = a.strokeWidth;
  return Object.keys(style).length ? style : undefined;
}
