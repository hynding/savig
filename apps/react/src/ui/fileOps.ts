// File operations (open/save/export) shared by the FileToolbar buttons and the CommandHost. Every
// read and write goes through the PlatformHost, so the web picker and the desktop's native dialogs
// share this code.
import {
  exportLottie as buildLottie,
  exportProject as buildExportBundle,
  importSvg,
  describeVersionReport,
  loadProjectOrSvg,
  platformHost,
  saveSavig,
  upgradeBackupName,
} from '@savig/services';
import type { PickedFile } from '@savig/services';
import { renderProjectDocument } from '@savig/services/export/renderDocument';
import { renderAnimatedSvgDocument } from '@savig/services/export/animatedSvg';
import { renderCssSvgDocument } from '@savig/services/export/cssSvg';
import { FORMAT_VERSION, SAVIG_VERSION, createProject, createSceneObject } from '@savig/engine';
import type { Project } from '@savig/engine';
import type { DocumentFile } from '@savig/editor-state';
import { useEditor } from './store/store';
import { importLottieIntoDocument } from './components/AssetPanel/importLottieFile';
import { importPsdIntoDocument } from './components/AssetPanel/importPsdFile';
import { confirmDiscardChanges, confirmReplaceProject } from './confirmReplace';

/** Every non-project file the editor writes goes through here. */
export async function saveExport(bytes: Uint8Array, suggestedName: string, mimeType: string): Promise<void> {
  const host = platformHost();
  const saved = await host.saveFile({ bytes, suggestedName, mimeType, purpose: 'export' });
  // Desktop: the export went straight to a real file; offer to show it.
  const reveal = host.revealFile;
  if (saved?.path && reveal) {
    const path = saved.path;
    useEditor.getState().pushToast('info', `Exported ${saved.name}`, { label: reveal.label, run: () => reveal.reveal(path) });
  }
}

/** Save the document. Where the platform can write in place (desktop) and the document already
 *  has a file, Save writes straight to it; `saveAs` (or no file yet) always asks. Resolves true
 *  once the bytes are written, false when cancelled or failed. */
export async function saveProject(opts: { saveAs?: boolean } = {}): Promise<boolean> {
  const s = useEditor.getState();
  try {
    const project = s.history.present;
    const bytes = saveSavig({ project, binaries: s.binaries });
    const suggestedName = s.documentFile?.name ?? `${project.meta.name}.savig`;
    const path = opts.saveAs ? undefined : s.documentFile?.path;
    // Saving over a file that opening upgraded across a major keeps a copy of the old one once.
    const upgradedFrom = path ? s.documentFile?.upgradedFrom : undefined;
    const backupAs = upgradedFrom ? upgradeBackupName(suggestedName, upgradedFrom) : undefined;
    const saved = await platformHost().saveFile({
      bytes, suggestedName, mimeType: 'application/zip', purpose: 'document', ...(path ? { path } : {}), ...(backupAs ? { backupAs } : {}),
    });
    if (!saved) return false;
    useEditor.getState().markDocumentSaved(
      { name: saved.name, ...(saved.path ? { path: saved.path } : {}), format: FORMAT_VERSION, savedWith: SAVIG_VERSION },
      project,
    );
    if (saved.backupPath) {
      const name = saved.backupPath.split(/[\\/]/).pop() ?? saved.backupPath;
      useEditor.getState().pushToast('info', `Kept a copy of the format ${upgradedFrom} file as ${name}.`);
    }
    return true;
  } catch (err) {
    useEditor.getState().pushToast('error', `Save failed: ${(err as Error).message}`);
    return false;
  }
}

/** Open a .savig archive, an Animate .fla (roadmap 18), a Lottie animation (.json / .lottie, roadmap 16), an exported animated SVG with an embedded project (round-trip),
 *  or a plain SVG — wrapped as a new single-asset project (spec goal 3). The wrapped asset
 *  keeps any safe SMIL (sanitizer), so an animated SVG plays as a black box immediately.
 *  Where the platform has real documents (desktop), unsaved changes are offered a save first. */
export async function openProject(opts: { newTab?: boolean } = {}): Promise<void> {
  // Document tabs (roadmap 18): a file opens in its own tab unless told to replace this one.
  const newTab = opts.newTab ?? true;
  try {
    // A new tab replaces nothing, so there is nothing to offer to save.
    if (!newTab && !(await confirmDiscardChanges())) return;
    const picked = await platformHost().openFile({ accept: ['.savig', '.fla', '.psd', '.psb', '.svg', '.json', '.lottie'] });
    if (!picked) return;
    loadPickedFile(picked, newTab);
  } catch (err) {
    useEditor.getState().pushToast('error', (err as Error).message);
  }
}

/** Open a file handed to the app another way: dropped on the Stage, double-clicked in the OS,
 *  or picked from Open Recent. `ask` offers to save unsaved changes first. */
export async function openFileAsDocument(picked: PickedFile, opts: { ask?: boolean; replace?: boolean } = {}): Promise<boolean> {
  try {
    // Document tabs (roadmap 18): the file opens in its own tab, so nothing needs asking; `replace`
    // keeps the old behavior (ask, then replace this document).
    if (opts.replace && opts.ask && !(await confirmReplaceProject('Opening this file replaces your current project. Continue?'))) return false;
    loadPickedFile(picked, !opts.replace);
    return true;
  } catch (err) {
    useEditor.getState().pushToast('error', (err as Error).message);
    return false;
  }
}

/** A .savig dropped on the Stage. The drop gives no path, so the next Save asks where. */
export async function openDroppedProject(file: File): Promise<boolean> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  return openFileAsDocument({ name: file.name, bytes });
}

function loadPickedFile(picked: PickedFile, newTab = false): void {
  const opened = loadProjectOrSvg(picked.bytes);
  // Document tabs (roadmap 18): the same document, placed in a new tab instead of this one.
  const place = (project: Project, binaries: Record<string, Uint8Array>, file?: DocumentFile) =>
    newTab ? useEditor.getState().openDocumentTab(project, binaries, file) : useEditor.getState().setProject(project, binaries, file);
  if (opened.kind === 'project') {
    // An animated SVG with an embedded project opens as a new, unsaved document; a .savig is
    // the document itself.
    const report = opened.file.versionReport;
    const upgradedMajor = report && report.status === 'upgraded' && report.fileFormat.split('.')[0] !== report.format.split('.')[0];
    const file = /\.savig$/i.test(picked.name)
      ? {
          name: picked.name,
          ...(picked.path ? { path: picked.path } : {}),
          ...(report ? { format: report.fileFormat } : {}),
          ...(report?.savedWith ? { savedWith: report.savedWith } : {}),
          ...(upgradedMajor ? { upgradedFrom: report.fileFormat } : {}),
        }
      : undefined;
    place(opened.file.project, opened.file.binaries, file);
    const notice = report ? describeVersionReport(report) : null;
    if (notice) useEditor.getState().pushToast('info', notice);
    return;
  }
  if (opened.kind === 'animate') {
    // An Animate document opens as a new, unsaved document named after its file; what it
    // couldn't carry over is listed once.
    const { project, warnings } = opened.result;
    project.meta.name = picked.name.replace(/\.(fla|xfl)$/i, '') || project.meta.name;
    place(project, {});
    const s = useEditor.getState();
    s.pushToast('info', `Imported the Animate document "${project.meta.name}".`);
    warnings.forEach((w) => s.pushToast('info', w));
    return;
  }
  if (opened.kind === 'photoshop') {
    // A Photoshop document opens as a new, unsaved document named after its file.
    const { project, warnings } = opened.result;
    project.meta.name = picked.name.replace(/^.*[\\/]/, '').replace(/\.(psd|psb)$/i, '') || project.meta.name;
    place(project, {});
    const s = useEditor.getState();
    s.pushToast('info', `Imported the Photoshop document "${project.meta.name}".`);
    warnings.forEach((w) => s.pushToast('info', w));
    return;
  }
  if (opened.kind === 'lottie') {
    // A Lottie opens as a new, unsaved document; what it couldn't carry over is listed once.
    const { project, warnings } = opened.result;
    place(project, {});
    const s = useEditor.getState();
    s.pushToast('info', `Imported the Lottie animation "${project.meta.name}".`);
    warnings.forEach((w) => s.pushToast('info', w));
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
  place(project, {});
  const s = useEditor.getState();
  warnings.forEach((w) => s.pushToast('info', w));
}

/** File › Import Photoshop…: pick a .psd / .psb and add it to the open document as a symbol. */
export async function importPhotoshop(): Promise<void> {
  try {
    const picked = await platformHost().openFile({ accept: ['.psd', '.psb'] });
    if (!picked) return;
    importPsdIntoDocument(picked.name, picked.bytes);
  } catch (err) {
    useEditor.getState().pushToast('error', (err as Error).message);
  }
}

/** File › Import Lottie…: pick a .json / .lottie and add it to the open document as a symbol. */
export async function importLottie(): Promise<void> {
  try {
    const picked = await platformHost().openFile({ accept: ['.json', '.lottie'] });
    if (!picked) return;
    importLottieIntoDocument(picked.name, picked.bytes);
  } catch (err) {
    useEditor.getState().pushToast('error', (err as Error).message);
  }
}

/** Captions (roadmap 19): an .srt or .vtt file becomes a caption track named after it. */
export async function importCaptions(): Promise<void> {
  try {
    const picked = await platformHost().openFile({ accept: ['.srt', '.vtt'] });
    if (!picked) return;
    const text = new TextDecoder().decode(picked.bytes);
    useEditor.getState().importCaptions(text, { label: picked.name.replace(/\.(srt|vtt)$/i, '') });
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
