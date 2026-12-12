import type { Project } from '@savig/engine';
import { SavigLoadError, UnsupportedVersionError } from '../errors';
import { sanitizeAudioModel } from './sanitizeAudio';
import { sanitizeInteractionsModel } from './sanitizeInteractions';
import { sanitizeMasks } from './sanitizeMasks';
import { sanitizeFilters } from './sanitizeFilters';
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
import { sanitizeGuides } from './sanitizeGuides';
import { sanitizeNotes } from './sanitizeNotes';
import { sanitizeLibraryFolders } from './sanitizeLibraryFolders';
import { sanitizeSwatches } from './sanitizeSwatches';
import { sanitizeScale9 } from '@savig/engine';

export const CURRENT_VERSION = 12;

// Keyed by the version being upgraded FROM.
// v1 -> v2 introduced vector assets + geometry tracks.
// v2 -> v3 introduced path vector assets + stroke cap/join (both optional).
// v3 -> v4 introduced animatable path shape (shapeTrack on objects, optional);
// old files have none, so each upgrade only stamps the version.
// v4 -> v5 introduced multi-scene sequencing (Project.scenes, optional). Old files have no
// `scenes` key, which is already the valid single-scene representation, so this only stamps
// the version (absent scenes = byte-identical parity).
// v5 -> v6 introduced multitrack audio (Project.audioTracks, optional; AudioClip.trackId/
// fadeIn/fadeOut, optional). Old files have no `audioTracks` key and no new clip fields —
// already the valid single-implicit-track representation — so this only stamps the version.
// v6 -> v7 introduced M9 interactivity/scripting (Project.interactions, optional;
// SceneObject.behaviors, optional). Old files have neither key — already the valid
// zero-interactivity representation — so this only stamps the version.
// v7 -> v8 introduced frame-by-frame layers (SceneObject.frames / frameKeyId, optional). Old files
// have neither key — already the valid no-frame-layer representation — so this only stamps the
// version. The bump makes older builds refuse a v8 file rather than silently show every drawing.
// v8 -> v9 introduced mask layers (SceneObject.isMask / maskedBy, optional). Stamp-only, like v8;
// the bump makes older builds refuse a v9 file rather than draw masks as ordinary visible shapes.
// v9 -> v10 introduced filters (SceneObject.filters / filterTracks, optional). Stamp-only; the bump
// makes older builds refuse a v10 file rather than drop its effects silently.
// v10 -> v11 introduced bone skinning (SceneObject.skin, optional). Stamp-only; the bump makes
// older builds refuse a v11 file rather than draw skinned drawings rigid.
export const migrations: Record<number, (doc: Project) => Project> = {
  1: (doc) => ({ ...doc, meta: { ...doc.meta, version: 2 } }),
  2: (doc) => ({ ...doc, meta: { ...doc.meta, version: 3 } }),
  3: (doc) => ({ ...doc, meta: { ...doc.meta, version: 4 } }),
  4: (doc) => ({ ...doc, meta: { ...doc.meta, version: 5 } }),
  5: (doc) => ({ ...doc, meta: { ...doc.meta, version: 6 } }),
  6: (doc) => ({ ...doc, meta: { ...doc.meta, version: 7 } }),
  7: (doc) => ({ ...doc, meta: { ...doc.meta, version: 8 } }),
  8: (doc) => ({ ...doc, meta: { ...doc.meta, version: 9 } }),
  9: (doc) => ({ ...doc, meta: { ...doc.meta, version: 10 } }),
  10: (doc) => ({ ...doc, meta: { ...doc.meta, version: 11 } }),
  // v12 (bitmap import): image assets + guide objects. Old files have neither, so this only stamps
  // the version; the bump makes older builds refuse a file whose images they cannot draw.
  11: (doc) => ({ ...doc, meta: { ...doc.meta, version: 12 } }),
};

export function migrateProject(doc: unknown): Project {
  if (!isProjectShape(doc)) {
    throw new SavigLoadError('File does not contain a Savig project.');
  }
  let version = doc.meta.version;
  if (version > CURRENT_VERSION) {
    throw new UnsupportedVersionError(
      `Project version ${version} is newer than supported (${CURRENT_VERSION}). Update Savig to open it.`,
    );
  }
  let project = doc;
  while (version < CURRENT_VERSION) {
    const migrate = migrations[version];
    if (!migrate) throw new SavigLoadError(`No migration from version ${version}.`);
    project = migrate(project);
    version += 1;
  }
  // Single seam for both .savig loads and SVG round-trip loads (loadProjectOrSvg also routes
  // through here) — clamp/strip malformed mixer state, then malformed interactivity state, on
  // the final migrated doc, then malformed mask fields.
  return sanitizeNotes(sanitizeScale9(sanitizeSwatches(sanitizeLibraryFolders(sanitizeGuides(sanitizeWidthProfile(sanitizeSkew(sanitizeTextAnimators(sanitizeModifiers(sanitizeMotionPresets(sanitizeBlend(sanitizeImages(sanitizeSkins(sanitizeBones(sanitizeTweens(sanitizeFilters(sanitizeMasks(sanitizeInteractionsModel(sanitizeAudioModel(project)))))))))))))))))));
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
