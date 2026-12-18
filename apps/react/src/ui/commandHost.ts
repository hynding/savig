import type { CommandHost } from '@savig/ui-core';
import type { ShapeDialogKind } from '@savig/ui-core';
import { requestCloseTab, requestNewProject } from './confirmReplace';
import * as fileOps from './fileOps';
import { saveToCloudFlow } from './cloud/cloudActions';
import { useEditor } from './store/store';
import { breakApartWithOutlines } from './text/textOutline';

/** Overlay visibility callbacks the App provides (React-local view state). */
export interface OverlayApi {
  openPalette: () => void;
  openShortcuts: () => void;
  openAbout: () => void;
  openTemplates: () => void;
  openExportVideo: (opts?: { format?: 'gif' | 'sprites' | 'apng' | 'webp' | 'frames' | 'html' }) => void;
  openGettingStarted: () => void;
  openCloud: () => void;
  /** Modify › Shape options (roadmap 19). */
  openShapeDialog?: (kind: ShapeDialogKind) => void;
  /** Paste Properties (roadmap 19). */
  openPasteProperties?: () => void;
  /** Code Snippets (roadmap 20). */
  openCodeSnippets?: () => void;
  /** Deco Fill (roadmap 20). */
  openDecoFill?: () => void;
  openWorkspace?: () => void;
  /** Texture atlas export (roadmap 20). */
  openTextureAtlas?: () => void;
  closeOverlay: () => void;
}

/** The app's implementation of the neutral CommandHost interface: store action for New, browser
 *  file ops for Open/Save/Export, and overlay toggles for the palette/shortcuts sheet. */
export function makeCommandHost(overlay: OverlayApi): CommandHost {
  return {
    newProject: () => void requestNewProject(),
    openProject: () => void fileOps.openProject(),
    saveProject: () => void fileOps.saveProject(),
    saveProjectAs: () => void fileOps.saveProject({ saveAs: true }),
    exportProject: () => void fileOps.exportProject(),
    exportSvg: () => void fileOps.exportSvg(),
    exportAnimatedSvg: () => void fileOps.exportAnimatedSvg(),
    exportCssSvg: () => void fileOps.exportCssSvg(),
    exportLottie: () => void fileOps.exportLottie(),
    importLottie: () => void fileOps.importLottie(),
    importPhotoshop: () => void fileOps.importPhotoshop(),
    importCaptions: () => void fileOps.importCaptions(),
    closeDocumentTab: () => void requestCloseTab(),
    breakApart: () => void breakApartWithOutlines(),
    openPalette: overlay.openPalette,
    openShortcuts: overlay.openShortcuts,
    openAbout: overlay.openAbout,
    ...(overlay.openShapeDialog ? { openShapeDialog: overlay.openShapeDialog } : {}),
    ...(overlay.openPasteProperties ? { openPasteProperties: overlay.openPasteProperties } : {}),
    ...(overlay.openCodeSnippets ? { openCodeSnippets: overlay.openCodeSnippets } : {}),
    ...(overlay.openDecoFill ? { openDecoFill: overlay.openDecoFill } : {}),
    ...(overlay.openWorkspace ? { openWorkspace: overlay.openWorkspace } : {}),
    ...(overlay.openTextureAtlas ? { openTextureAtlas: overlay.openTextureAtlas } : {}),
    openTemplates: overlay.openTemplates,
    openExportVideo: overlay.openExportVideo,
    openGettingStarted: overlay.openGettingStarted,
    closeOverlay: overlay.closeOverlay,
    // Save runs the real flow directly (no dialog round-trip needed for the common case — a
    // conflict toasts pointing at the dialog); Open/Account are inherently dialog-driven (need
    // the projects list / sign-in controls) so they always surface the 'cloud' overlay
    // (CloudDialog.tsx) — reachable only once the app registers
    // `setCommandCapabilities({ cloudConfigured: true })`, i.e. once VITE_SUPABASE_URL /
    // VITE_SUPABASE_PUBLISHABLE_KEY are configured (cloud/env.ts). A signed-out Save ALSO opens
    // that overlay (spec §6: "they open the sign-in UI with a toast") in addition to
    // saveToCloudFlow's own toast, so the user lands on the sign-in panel instead of having to
    // find it themselves.
    saveToCloud: () => {
      if (!useEditor.getState().cloudUser) overlay.openCloud();
      void saveToCloudFlow();
    },
    openCloudProjects: overlay.openCloud,
    openCloudAccount: overlay.openCloud,
  };
}
