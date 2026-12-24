import type { Project } from '@savig/engine';
import { SavigLoadError, UnsupportedVersionError } from '../errors';
import { sanitizeAudioModel } from './sanitizeAudio';
import { sanitizeInteractionsModel } from './sanitizeInteractions';
import { sanitizeMasks } from './sanitizeMasks';
import { sanitizeFilters } from './sanitizeFilters';
import { sanitizePublish } from './sanitizePublish';
import { sanitizeEases } from './sanitizeEases';
import { sanitizeBitmapFills } from './sanitizeBitmapFills';
import { sanitizeStrokeScale } from './sanitizeStrokeScale';
import { sanitizeA11y } from './sanitizeA11y';
import { sanitizeFollow } from './sanitizeFollow';
import { sanitizeCaptions } from './sanitizeCaptions';
import { sanitizePinWarp } from './sanitizePinWarp';
import { sanitizeTweens } from './sanitizeTweens';
import { sanitizeBones } from './sanitizeBones';
import { sanitizeSkins } from './sanitizeSkins';
import { sanitizeImages } from './sanitizeImages';
import { sanitizeBlend } from './sanitizeBlend';
import { sanitizeMotionPresets } from './sanitizeMotionPresets';
import { sanitizeModifiers } from './sanitizeModifiers';
import { sanitizeTextAnimators } from './sanitizeTextAnimator';
import { sanitizeSkew } from './sanitizeSkew';
import { sanitizeWidthProfile } from './sanitizeWidthProfile';
import { sanitizeStrokeBrush } from './sanitizeStrokeBrush';
import { sanitizeGuides } from './sanitizeGuides';
import { sanitizeNotes } from './sanitizeNotes';
import { sanitizeLibraryFolders } from './sanitizeLibraryFolders';
import { sanitizeSwatches } from './sanitizeSwatches';
import { sanitizeDrivers } from './sanitizeDrivers';
import { sanitizeCameraDepth } from './sanitizeCameraDepth';
import { sanitizeRichText } from './sanitizeRichText';
import { FORMAT_MAJOR, FORMAT_VERSION, SAVIG_VERSION, compareSemver, formatSemver, parseSemver, sanitizeScale9, type SemVer } from '@savig/engine';

/** The file format major: what `meta.version` holds after a load (see FORMAT_VERSION). */
export const CURRENT_VERSION = FORMAT_MAJOR;

/** One upgrade step. A file whose format is older than `to` runs `up`, in list order; the runner
 *  then sets `meta.version` to the major of `to`. Majors continue the old whole-number line, so a
 *  pre-semver file stamped `meta.version: N` reads as format `N.0.0`. A minor step may appear too
 *  (say `13.1.0`): files from an older minor of the same major run it, newer ones skip it. */
export interface FormatMigration {
  to: string;
  note: string;
  up: (doc: Project) => Project;
}

const stampOnly = (doc: Project): Project => doc;

// Every step up to 12 only stamped the version: each format added optional fields whose absence
// is already the valid old representation, and the bump made older builds refuse the file rather
// than misdraw it.
export const formatMigrations: readonly FormatMigration[] = [
  { to: '2.0.0', note: 'vector assets and geometry tracks', up: stampOnly },
  { to: '3.0.0', note: 'path vector assets, stroke cap and join', up: stampOnly },
  { to: '4.0.0', note: 'animatable path shape (shapeTrack)', up: stampOnly },
  { to: '5.0.0', note: 'multi-scene sequencing (scenes)', up: stampOnly },
  { to: '6.0.0', note: 'multitrack audio (audioTracks, clip fades)', up: stampOnly },
  { to: '7.0.0', note: 'interactivity and scripting (interactions, behaviors)', up: stampOnly },
  { to: '8.0.0', note: 'frame-by-frame layers (frames, frameKeyId)', up: stampOnly },
  { to: '9.0.0', note: 'mask layers (isMask, maskedBy)', up: stampOnly },
  { to: '10.0.0', note: 'filters (filters, filterTracks)', up: stampOnly },
  { to: '11.0.0', note: 'bone skinning (skin)', up: stampOnly },
  { to: '12.0.0', note: 'bitmap import (image assets, guide objects)', up: stampOnly },
  // 13.0.0 starts semver: files now carry meta.format and meta.savedWith. It is a major so builds
  // from before semver refuse these files: features added after format 12 (bones, swatches,
  // notes and more) never raised the old integer, and those builds dropped them on save.
  { to: '13.0.0', note: 'semver file format (meta.format, meta.savedWith)', up: stampOnly },
  // 13.1.0: data tables (DataAsset) and property drivers. Drivers bake into ordinary keys, so an
  // older 13.x build still draws the file; it only loses the recipe.
  { to: '13.1.0', note: 'data tables and property drivers (drivers bake to keys)', up: stampOnly },
  // 13.2.0: camera depth and attach to camera (depth, attachToCamera). An older 13.x build draws
  // the file at rest exactly; it only loses the parallax when the camera moves.
  { to: '13.2.0', note: 'camera depth and attach to camera', up: stampOnly },
  // 13.3.0: rich text (wrap width, paragraphs, alignment, spacing, per-character styles). An older
  // 13.x build draws such a text on one line in its block style.
  { to: '13.3.0', note: 'rich text: wrapping, paragraphs and per-character styles', up: stampOnly },
  // 13.4.0: bevel, gradient glow and gradient bevel filters (shadowColor, ramp). An older 13.x
  // build drops the filters it does not know and draws the object without them.
  { to: '13.4.0', note: 'bevel, gradient glow and gradient bevel filters', up: stampOnly },
  // 13.5.0: HTML publish settings (Project.publish). An older 13.x build ignores them and exports
  // the original bundle.
  { to: '13.5.0', note: 'HTML publish settings', up: stampOnly },
  // 13.6.0: bitmap smoothing (ImageAsset.smoothing: false). An older 13.x build smooths every bitmap.
  { to: '13.6.0', note: 'Bitmap smoothing', up: stampOnly },
  // 13.7.0: saved eases (Project.eases). An older 13.x build ignores them; keys already hold the curves.
  { to: '13.7.0', note: 'Saved eases', up: stampOnly },
  // 13.8.0: bitmap fills (VectorStyle.fillBitmap). An older 13.x build ignores them and paints the plain fill.
  { to: '13.8.0', note: 'Bitmap fills', up: stampOnly },
  // 13.9.0: Asset Warp pins (SceneObject.pinWarp). An older 13.x build ignores them and draws the drawing unbent.
  { to: '13.9.0', note: 'Asset Warp pins', up: stampOnly },
  // 13.10.0: the colorTransform filter (Animate's Advanced colour effect, roadmap 18 .fla import).
  // An older 13.x build skips the unknown filter kind and draws the object uncoloured.
  { to: '13.10.0', note: 'Colour transform filter', up: stampOnly },
  // 13.11.0: sound sync, repeats and loops (AudioClip.sync/repeat/loop) and sounds inside symbols
  // (SymbolAsset.audioClips). An older 13.x build plays each clip once, as a stream, and symbols silent.
  { to: '13.11.0', note: 'Sound sync, repeats and symbol sounds', up: stampOnly },
  // 13.12.0: stroke scale modes (VectorStyle.strokeScale). Older 13.x builds ignore it and scale
  // the stroke normally.
  { to: '13.12.0', note: 'Stroke scale modes and hairlines', up: stampOnly },
  // 13.13.0: accessibility for published HTML (SceneObject.a11y, publish.html.description and
  // reducedMotion). Older 13.x builds ignore them and publish as before.
  { to: '13.13.0', note: 'Accessible published HTML', up: stampOnly },
  // 13.14.0: caption tracks (Project.captions). Older 13.x builds ignore them.
  { to: '13.14.0', note: 'Captions', up: stampOnly },
  // 13.15.0: movie-clip actions in behaviors (clipPlay / clipStop / clipGoto / clipStep). Older
  // 13.x builds drop the actions they don't know.
  { to: '13.15.0', note: 'Movie-clip control', up: stampOnly },
  // 13.16.0: drag and drop in behaviors (startDrag / stopDrag actions, the drop event). Older
  // 13.x builds drop what they don't know.
  { to: '13.16.0', note: 'Drag and drop', up: stampOnly },
  // 13.17.0: timers, links and look actions (startTimer / stopTimer, the timer event, openUrl,
  // setRotation / setScale / setFill). Older 13.x builds drop what they don't know.
  { to: '13.17.0', note: 'Timers, links and looks', up: stampOnly },
  // 13.18.0: layer parenting (SceneObject.followId). Older 13.x builds drop the field and draw a
  // follower in its parent's space.
  { to: '13.18.0', note: 'Layer parenting', up: stampOnly },
  // 13.19.0: art and pattern brushes (VectorStyle.strokeBrush). Older 13.x builds drop the field
  // and draw the plain stroke.
  { to: '13.19.0', note: 'Art and pattern brushes', up: stampOnly },
];

/** What a load found and did, so every caller (editor, desktop, CLI, MCP) reports the same. */
export interface VersionReport {
  /** The file's format as read; a pre-semver file stamped `meta.version: 12` reads as 12.0.0. */
  fileFormat: string;
  /** The Savig version that saved the file, when the file records one. */
  savedWith?: string;
  /** This build's format (FORMAT_VERSION). */
  format: string;
  /** `current`: nothing to do. `upgraded`: migrations ran, and saving writes the new format.
   *  `newer-minor`: saved by a newer Savig of the same major; it opens, but saving here may drop
   *  fields this build does not know. A newer major never loads (UnsupportedVersionError). */
  status: 'current' | 'upgraded' | 'newer-minor';
  /** The `to` of each migration step that ran, in order. */
  steps: string[];
}

/** Read a raw document's format without changing it. Null when it isn't a Savig project. */
export function readFileFormat(doc: unknown): { fileFormat: SemVer; savedWith?: string } | null {
  if (!isProjectShape(doc)) return null;
  const { version } = doc.meta;
  if (!Number.isInteger(version) || version < 1) return null;
  const stamped = parseSemver(doc.meta.format);
  // meta.version is authoritative (builds before semver gate on it); meta.format refines it only
  // when the majors agree.
  const fileFormat = stamped && stamped.major === version ? stamped : { major: version, minor: 0, patch: 0 };
  const savedWith = parseSemver(doc.meta.savedWith) ? doc.meta.savedWith : undefined;
  return savedWith ? { fileFormat, savedWith } : { fileFormat };
}

/** Upgrade a raw document to this build's format and sanitize it, reporting what happened.
 *  Throws SavigLoadError for non-projects and UnsupportedVersionError for a newer major. The
 *  returned project carries no `format` / `savedWith`: those describe a file, and every save
 *  stamps them afresh (stampFormat). */
export function migrateProjectWithReport(doc: unknown): { project: Project; report: VersionReport } {
  if (!isProjectShape(doc)) {
    throw new SavigLoadError('File does not contain a Savig project.');
  }
  const read = readFileFormat(doc);
  if (!read) throw new SavigLoadError(`No migration from version ${String(doc.meta.version)}.`);
  const { fileFormat, savedWith } = read;
  const current = parseSemver(FORMAT_VERSION)!;
  if (fileFormat.major > current.major) {
    throw new UnsupportedVersionError(newerMessage(fileFormat, savedWith), formatSemver(fileFormat), savedWith);
  }
  let project = doc;
  const steps: string[] = [];
  for (const step of formatMigrations) {
    const to = parseSemver(step.to)!;
    if (compareSemver(to, fileFormat) <= 0) continue;
    project = step.up(project);
    project = { ...project, meta: { ...project.meta, version: to.major } };
    steps.push(step.to);
  }
  if (project.meta.version !== current.major) {
    throw new SavigLoadError(`No migration from version ${fileFormat.major}.`);
  }
  if ('format' in project.meta || 'savedWith' in project.meta) {
    const meta = { ...project.meta };
    delete meta.format;
    delete meta.savedWith;
    project = { ...project, meta };
  }
  const newerMinor = fileFormat.major === current.major && fileFormat.minor > current.minor;
  const report: VersionReport = {
    fileFormat: formatSemver(fileFormat),
    ...(savedWith ? { savedWith } : {}),
    format: FORMAT_VERSION,
    status: steps.length ? 'upgraded' : newerMinor ? 'newer-minor' : 'current',
    steps,
  };
  // Single seam for both .savig loads and SVG round-trip loads (loadProjectOrSvg also routes
  // through here): every sanitizer runs on the final migrated doc, in LOAD_SANITIZERS order.
  return { project: LOAD_SANITIZERS.reduce((doc, sanitize) => sanitize(doc), project), report };
}

/** Load-time sanitizers, applied in this order to every migrated document so malformed or hostile
 *  files load safely. Add a feature's sanitizer at the end. Keep this a list: written as one
 *  nested call (31 deep by roadmap 20) it made Rollup's tree-shaking exponential, and the
 *  production build took 40 minutes. */
const LOAD_SANITIZERS: readonly ((doc: Project) => Project)[] = [
  sanitizeAudioModel,
  sanitizeInteractionsModel,
  sanitizeMasks,
  sanitizeFilters,
  sanitizeTweens,
  sanitizeBones,
  sanitizeSkins,
  sanitizeImages,
  sanitizeBlend,
  sanitizeMotionPresets,
  sanitizeModifiers,
  sanitizeTextAnimators,
  sanitizeSkew,
  sanitizeWidthProfile,
  sanitizeGuides,
  sanitizeLibraryFolders,
  sanitizeSwatches,
  sanitizeScale9,
  sanitizeNotes,
  sanitizeDrivers,
  sanitizeCameraDepth,
  sanitizeRichText,
  sanitizePublish,
  sanitizeEases,
  sanitizeBitmapFills,
  sanitizePinWarp,
  sanitizeStrokeScale,
  sanitizeA11y,
  sanitizeCaptions,
  sanitizeFollow,
  sanitizeStrokeBrush,
];

export function migrateProject(doc: unknown): Project {
  return migrateProjectWithReport(doc).project;
}

/** Stamp this build's format and app version on a project about to be written to a file. */
export function stampFormat(project: Project): Project {
  return { ...project, meta: { ...project.meta, version: CURRENT_VERSION, format: FORMAT_VERSION, savedWith: SAVIG_VERSION } };
}

/** One line for people: what a load did, or null when there is nothing to say. */
export function describeVersionReport(report: VersionReport): string | null {
  const by = report.savedWith ? ` (saved by Savig ${report.savedWith})` : '';
  if (report.status === 'upgraded') {
    return `Upgraded from file format ${report.fileFormat}${by} to ${report.format}. Once saved, older versions of Savig can't open it.`;
  }
  if (report.status === 'newer-minor') {
    return `This file uses format ${report.fileFormat}${by}, newer than this Savig (${SAVIG_VERSION}). Saving it here may drop features this version doesn't know.`;
  }
  return null;
}

/** The one-time backup name for a file upgraded from `fileFormat`: `Film.savig` -> `Film.v12.savig`. */
export function upgradeBackupName(fileName: string, fileFormat: string): string {
  const major = fileFormat.split('.')[0];
  const base = fileName.replace(/\.savig$/i, '');
  return `${base}.v${major}.savig`;
}

function newerMessage(fileFormat: SemVer, savedWith: string | undefined): string {
  const what = savedWith
    ? `This file was saved by Savig ${savedWith} (file format ${formatSemver(fileFormat)}).`
    : `This file uses file format ${formatSemver(fileFormat)}.`;
  return `${what} This version of Savig (${SAVIG_VERSION}) opens format ${CURRENT_VERSION} and older. Update Savig to open it.`;
}

function isProjectShape(doc: unknown): doc is Project {
  return (
    typeof doc === 'object' &&
    doc !== null &&
    'meta' in doc &&
    typeof (doc as Project).meta?.version === 'number' &&
    Array.isArray((doc as Project).objects)
  );
}
