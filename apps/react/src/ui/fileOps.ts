// File operations (open/save/export) shared by the FileToolbar buttons and the CommandHost. Every
// read and write goes through the PlatformHost, so the web picker and the desktop's native dialogs
// share this code.
import {
  exportLottie as buildLottie,
  exportProject as buildExportBundle,
  importSvg,
  loadProjectOrSvg,
  platformHost,
  saveSavig,
} from '@savig/services';
import { renderProjectDocument } from '@savig/services/export/renderDocument';
import { renderAnimatedSvgDocument } from '@savig/services/export/animatedSvg';
import { renderCssSvgDocument } from '@savig/services/export/cssSvg';
import { createProject, createSceneObject } from '@savig/engine';
import { useEditor } from './store/store';

/** Every non-project file the editor writes goes through here. */
export async function saveExport(bytes: Uint8Array, suggestedName: string, mimeType: string): Promise<void> {
  await platformHost().saveFile({ bytes, suggestedName, mimeType, purpose: 'export' });
}

export async function saveProject(): Promise<void> {
  const s = useEditor.getState();
  try {
    const project = s.history.present;
    const bytes = saveSavig({ project, binaries: s.binaries });
    const suggestedName = s.documentFile?.name ?? `${project.meta.name}.savig`;
    const saved = await platformHost().saveFile({ bytes, suggestedName, mimeType: 'application/zip', purpose: 'document' });
    if (saved) useEditor.getState().markDocumentSaved({ name: saved.name, ...(saved.path ? { path: saved.path } : {}) }, project);
  } catch (err) {
    useEditor.getState().pushToast('error', `Save failed: ${(err as Error).message}`);
  }
}

/** Open a .savig archive, an exported animated SVG with an embedded project (round-trip),
 *  or a plain SVG — wrapped as a new single-asset project (spec goal 3). The wrapped asset
 *  keeps any safe SMIL (sanitizer), so an animated SVG plays as a black box immediately. */
export async function openProject(): Promise<void> {
  try {
    const picked = await platformHost().openFile({ accept: ['.savig', '.svg'] });
    if (!picked) return;
    const opened = loadProjectOrSvg(picked.bytes);
    if (opened.kind === 'project') {
      // An animated SVG with an embedded project opens as a new, unsaved document; a .savig is
      // the document itself.
      const file = /\.savig$/i.test(picked.name) ? { name: picked.name, ...(picked.path ? { path: picked.path } : {}) } : undefined;
      useEditor.getState().setProject(opened.file.project, opened.file.binaries, file);
      return;
    }
    const { asset, warnings } = importSvg(opened.source, picked.name);
    const project = createProject({
      name: picked.name.replace(/\.svg$/i, ''),
      width: Math.round(asset.width),
      height: Math.round(asset.height),
    });
    project.assets.push(asset);
    project.objects.push(createSceneObject(asset.id, { name: asset.name }));
    useEditor.getState().setProject(project, {});
    const s = useEditor.getState();
    warnings.forEach((w) => s.pushToast('info', w));
  } catch (err) {
    useEditor.getState().pushToast('error', (err as Error).message);
  }
}

export async function exportProject(): Promise<void> {
  const s = useEditor.getState();
  try {
    const bytes = buildExportBundle(s.history.present, s.binaries);
    await saveExport(bytes, `${s.history.present.meta.name}.zip`, 'application/zip');
  } catch (err) {
    useEditor.getState().pushToast('error', `Export failed: ${(err as Error).message}`);
  }
}

/** Export a static SVG snapshot (frame 0) of the whole project. renderProjectDocument routes
 *  multi-scene projects correctly (renderSvgDocument alone reads the empty root objects → blank).
 *  The markup needs the runtime to animate — for a fully animated artifact use the .zip bundle.
 *  Caveat: an imported SVG asset keeps its own internal SMIL (sanitizeSvgElement only removes
 *  unsafe animation targets, not animation itself), so such assets still animate inside this
 *  otherwise-static export. */
export async function exportSvg(): Promise<void> {
  const project = useEditor.getState().history.present;
  try {
    const markup = renderProjectDocument(project);
    const bytes = new TextEncoder().encode(markup);
    await saveExport(bytes, `${project.meta.name}.svg`, 'image/svg+xml');
  } catch (err) {
    useEditor.getState().pushToast('error', `SVG export failed: ${(err as Error).message}`);
  }
}

/** Export a single-file SMIL-animated SVG — plays anywhere, including <img>/READMEs.
 *  Audio (bundle-only) and script interactivity are inherently absent from this artifact. */
export async function exportAnimatedSvg(): Promise<void> {
  const { history, binaries } = useEditor.getState();
  const project = history.present;
  try {
    const markup = renderAnimatedSvgDocument(project, undefined, binaries);
    const bytes = new TextEncoder().encode(markup);
    await saveExport(bytes, `${project.meta.name}.svg`, 'image/svg+xml');
  } catch (err) {
    useEditor.getState().pushToast('error', `Animated SVG export failed: ${(err as Error).message}`);
  }
}

/** Export a single-file SVG animated by CSS @keyframes only (no SMIL, no script — spec
 *  2026-11-14-css-export): survives SMIL-stripping sanitizers; the host page can pause it. */
export async function exportCssSvg(): Promise<void> {
  const { history, binaries } = useEditor.getState();
  const project = history.present;
  try {
    const markup = renderCssSvgDocument(project, undefined, binaries);
    await saveExport(new TextEncoder().encode(markup), `${project.meta.name}.svg`, 'image/svg+xml');
  } catch (err) {
    useEditor.getState().pushToast('error', `CSS SVG export failed: ${(err as Error).message}`);
  }
}

/** Export Lottie JSON (spec 2026-11-15-lottie-export). What Lottie cannot carry (filters, text,
 *  nested masks…) is reported in one info toast; the export still downloads. */
export async function exportLottie(): Promise<void> {
  const project = useEditor.getState().history.present;
  try {
    const { animation, warnings } = buildLottie(project);
    await saveExport(new TextEncoder().encode(JSON.stringify(animation)), `${project.meta.name}.json`, 'application/json');
    if (warnings.length) {
      const more = warnings.length > 1 ? ` (+${warnings.length - 1} more)` : '';
      useEditor.getState().pushToast('info', `Lottie export: ${warnings[0]}${more}`);
    }
  } catch (err) {
    useEditor.getState().pushToast('error', `Lottie export failed: ${(err as Error).message}`);
  }
}
