import { useEffect, useMemo, useRef, useState } from 'react';
import type { Project } from '@savig/engine';
import '@savig/theme/tokens.css';
import '@savig/theme/global.css';
import styles from './App.module.css';
import { useEditor } from './store/store';
import { selectEditProject } from './store/selectors';
import { applyFrame } from './playback/applyFrame';
import { usePlayback } from './playback/usePlayback';
import { useKeyboard } from './hooks/useKeyboard';
import { useDesktopMenu } from './hooks/useDesktopMenu';
import { useAutosave } from './hooks/useAutosave';
import { useDocumentTitle } from './hooks/useDocumentTitle';
import { usePresetLibrary } from './hooks/usePresetLibrary';
import { useFilterPresetLibrary } from './hooks/useFilterPresetLibrary';
import { useBrushLibrary } from './hooks/useBrushLibrary';
import { useUserCommands } from './hooks/useUserCommands';
import { setTextMeasurer, setTextCharMeasurer } from '@savig/interaction';
import { setTextRunMeasurer } from '@savig/engine';
import { domCharStarts } from './text/textOutline';
import { domTextMeasurer, domTextRunWidth } from './text/measureText';
import { FileToolbar } from './components/FileToolbar/FileToolbar';
import { DocumentTabs } from './components/DocumentTabs/DocumentTabs';
import { TransportControls } from './components/TransportControls/TransportControls';
import { ToolPalette } from './components/Toolbar/ToolPalette';
import { PrimitiveOptions } from './components/Toolbar/PrimitiveOptions';
import { ThemeToggle } from './components/ThemeToggle/ThemeToggle';
import { AssetPanel } from './components/AssetPanel/AssetPanel';
import { LayersPanel } from './components/LayersPanel/LayersPanel';
import { SwatchesPanel } from './components/SwatchesPanel/SwatchesPanel';
import { HistoryPanel } from './components/HistoryPanel/HistoryPanel';
import { Splitter } from './components/Workspace/Splitter';
import { WorkspaceDialog } from './components/Workspace/WorkspaceDialog';
import { TextureAtlasDialog } from './components/TextureAtlasDialog/TextureAtlasDialog';
import { useWorkspacePersistence } from './hooks/useWorkspacePersistence';
import { workspaceViewModel, type SidePanelId } from '@savig/editor-state';
import { FindPanel } from './components/FindPanel/FindPanel';
import { OutlinePanel } from './components/OutlinePanel/OutlinePanel';
import { Stage } from './components/Stage/Stage';
import { EditBreadcrumb } from './components/Stage/EditBreadcrumb';
import { Inspector } from './components/Inspector/Inspector';
import { Timeline } from './components/Timeline/Timeline';
import { SceneStrip } from './components/SceneStrip/SceneStrip';
import { ToastHost } from './components/Toast/Toast';
import { CommandPalette } from './components/CommandPalette/CommandPalette';
import { ShortcutsSheet } from './components/ShortcutsSheet/ShortcutsSheet';
import { AboutDialog } from './components/AboutDialog/AboutDialog';
import { TemplateGallery } from './components/TemplateGallery/TemplateGallery';
import { GettingStarted } from './components/GettingStarted/GettingStarted';
import { ExportVideoDialog, type ExportFormat } from './components/ExportVideoDialog/ExportVideoDialog';
import { CloudDialog } from './components/CloudDialog/CloudDialog';
import { ShapeDialog } from './components/ShapeDialog/ShapeDialog';
import { PastePropertiesDialog } from './components/PastePropertiesDialog/PastePropertiesDialog';
import { DecoFillDialog } from './components/DecoFillDialog/DecoFillDialog';
import { CodeSnippetsDialog } from './components/CodeSnippetsDialog/CodeSnippetsDialog';
import type { ShapeDialogKind } from '@savig/ui-core';
import { makeCommandHost } from './commandHost';
import { cloudConfig } from './cloud/env';
import { useCloudSession } from './cloud/useCloudSession';
import { setCommandCapabilities } from '@savig/ui-core';

type Overlay = 'palette' | 'shortcuts' | 'about' | 'templates' | 'exportVideo' | 'cloud' | 'shape:optimize' | 'shape:expand' | 'shape:soften' | 'pasteProperties' | 'codeSnippets' | 'decoFill' | 'workspace' | 'textureAtlas' | null;

// Env-derived and static for the session's lifetime (module scope, not per-render) — registers
// the capability the `file.saveToCloud` / `file.openFromCloud` / `account.signInOut` commands
// gate their `visible` predicate on (packages/ui-core/src/commands/registry.ts `cloudVisible`).
setCommandCapabilities({ cloudConfigured: cloudConfig() !== null });

const GS_DISMISSED_KEY = 'savig.gettingStarted.dismissed';

/** One side panel of the workspace (roadmap 20). */
function Panel({ id }: { id: SidePanelId }) {
  switch (id) {
    case 'library':
      return <AssetPanel />;
    case 'swatches':
      return <SwatchesPanel />;
    case 'layers':
      return <LayersPanel />;
    case 'outline':
      return <OutlinePanel />;
    case 'history':
      return <HistoryPanel />;
    case 'inspector':
      return <Inspector />;
  }
}

export function App() {
  const nodesRef = useRef<Map<string, SVGGraphicsElement>>(new Map());
  const getNodes = useMemo(() => () => nodesRef.current, []);
  const theme = useEditor((s) => s.theme);
  const previewMode = useEditor((s) => s.previewMode);
  // The motion editor graph needs more height than track rows (spec 2026-11-15-motion-editor).
  const graphOpen = useEditor((s) => s.graphEditorOpen);
  // Workspaces (roadmap 20): which panels show, in which column and order, and their sizes.
  const workspace = useEditor((s) => s.workspace);
  const ws = useMemo(() => workspaceViewModel(workspace), [workspace]);
  const [overlay, setOverlay] = useState<Overlay>(null);
  // Format the Export dialog opens on: 'Export GIF…' opens it on Animated GIF.
  const [exportFormat, setExportFormat] = useState<ExportFormat>('mp4');
  // First-run checklist: shown until dismissed (persisted). Re-openable via the palette command.
  const [showGettingStarted, setShowGettingStarted] = useState(() => {
    try {
      return !localStorage.getItem(GS_DISMISSED_KEY);
    } catch {
      return true;
    }
  });
  const dismissGettingStarted = () => {
    try {
      localStorage.setItem(GS_DISMISSED_KEY, '1');
    } catch {
      // ignore storage failures (private mode); it just re-appears next launch
    }
    setShowGettingStarted(false);
  };
  // Stable host: the setState setters are stable, so the keymap controller (built once) keeps a valid host.
  const host = useMemo(
    () =>
      makeCommandHost({
        openPalette: () => setOverlay('palette'),
        openShortcuts: () => setOverlay('shortcuts'),
        openAbout: () => setOverlay('about'),
        openShapeDialog: (kind) => setOverlay(`shape:${kind}`),
        openPasteProperties: () => setOverlay('pasteProperties'),
        openCodeSnippets: () => setOverlay('codeSnippets'),
        openDecoFill: () => setOverlay('decoFill'),
        openWorkspace: () => setOverlay('workspace'),
        openTextureAtlas: () => setOverlay('textureAtlas'),
        openTemplates: () => setOverlay('templates'),
        openExportVideo: (opts) => {
          setExportFormat(opts?.format ?? 'mp4');
          setOverlay('exportVideo');
        },
        openGettingStarted: () => setShowGettingStarted(true),
        openCloud: () => setOverlay('cloud'),
        closeOverlay: () => setOverlay(null),
      }),
    [],
  );

  usePlayback(getNodes);
  useKeyboard(host, overlay !== null || previewMode);
  useDesktopMenu(host, overlay !== null || previewMode); // suppress global shortcuts while an overlay OR interactive preview owns the keyboard
  useAutosave();
  useDocumentTitle();
  usePresetLibrary();
  useFilterPresetLibrary();
  useBrushLibrary();
  useWorkspacePersistence();
  useUserCommands();
  useCloudSession(); // mounts the live Supabase auth session -> store.cloudUser; no-op when unconfigured
  // Real glyph metrics for editor-chrome text bboxes (selection/marquee/snap/align): the
  // neutral interaction package consults this registry and falls back to its estimate when
  // unregistered or when the measurer reports null (e.g. jsdom without getBBox).
  useEffect(() => {
    setTextMeasurer(domTextMeasurer);
    setTextCharMeasurer(domCharStarts); // Break Apart's letter positions (roadmap 16)
    setTextRunMeasurer(domTextRunWidth); // rich text line breaks (roadmap 17)
    return () => {
      setTextMeasurer(null);
      setTextCharMeasurer(null);
      setTextRunMeasurer(null);
    };
  }, []);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
  }, [theme]);

  // Cross-app test contract (@portable e2e): a SYNCHRONOUS seek that paints a deterministic frame
  // into the live node map (no React re-render, so one page.evaluate can seek + read), plus a
  // fixture loader. The Svelte PoC exposes the identical hooks — and both paint through the same
  // computeFrame/applyFrameToNodes, so a seeked transform is byte-identical across the two apps.
  useEffect(() => {
    const w = window as unknown as {
      savigSeek: (t: number) => void;
      savigLoadProject: (p: Project) => void;
    };
    w.savigSeek = (t) => applyFrame(nodesRef.current, selectEditProject(useEditor.getState()), t);
    w.savigLoadProject = (p) => useEditor.getState().setProject(p);
    (w as unknown as { savigProbeFfmpeg: () => Promise<unknown> }).savigProbeFfmpeg = () =>
      import('./export/ffmpegClient').then((m) => m.probeFfmpeg());
  }, []);

  return (
    <div
      className={`${styles.app} ${graphOpen ? styles.graphOpen : ''}`}
      style={ws.isDefault ? undefined : { gridTemplateColumns: ws.columns, ...(ws.timelineRow ? { gridTemplateRows: `auto 1fr ${graphOpen && ws.timeline ? `max(${ws.timelineRow}, min(400px, 50vh))` : ws.timelineRow}` } : {}) }}
    >
      <section className={styles.toolbar} aria-label="Toolbar">
        <FileToolbar onOpenCloud={() => setOverlay('cloud')} />
        <TransportControls />
        <ToolPalette />
        <PrimitiveOptions />
        <span className={styles.spacer} />
        <button aria-label="New from template" title="New from template" onClick={() => setOverlay('templates')}>🎬</button>
        <button aria-label="Keyboard shortcuts" title="Keyboard shortcuts (?)" onClick={() => setOverlay('shortcuts')}>?</button>
        <ThemeToggle />
      </section>
      {ws.left.length > 0 && (
        <section className={styles.assets} aria-label={ws.left.includes('library') ? 'Assets' : 'Left panels'}>
          {ws.left.map((id) => <Panel key={id} id={id} />)}
        </section>
      )}
      <section className={styles.stage} aria-label="Stage">
        <DocumentTabs />
        <EditBreadcrumb />
        <Stage nodes={nodesRef.current} />
        <FindPanel />
        {showGettingStarted && <GettingStarted onDismiss={dismissGettingStarted} />}
        <ToastHost />
        {ws.left.length > 0 && <Splitter edge="left" />}
        {ws.right.length > 0 && <Splitter edge="right" />}
        {ws.timeline && <Splitter edge="bottom" />}
      </section>
      {ws.right.length > 0 && (
        <section className={styles.inspector} aria-label={ws.right.includes('inspector') ? 'Inspector' : 'Right panels'}>
          {ws.right.map((id) => <Panel key={id} id={id} />)}
        </section>
      )}
      {ws.timeline && (
        <section className={styles.timeline} aria-label="Timeline">
          <SceneStrip />
          <Timeline />
        </section>
      )}
      {overlay === 'palette' && <CommandPalette host={host} onClose={() => setOverlay(null)} />}
      {overlay === 'shortcuts' && <ShortcutsSheet onClose={() => setOverlay(null)} />}
      {overlay === 'about' && <AboutDialog onClose={() => setOverlay(null)} />}
      {overlay === 'templates' && <TemplateGallery onClose={() => setOverlay(null)} />}
      {overlay === 'exportVideo' && <ExportVideoDialog initialFormat={exportFormat} onClose={() => setOverlay(null)} />}
      {overlay === 'cloud' && <CloudDialog onClose={() => setOverlay(null)} />}
      {overlay === 'pasteProperties' && <PastePropertiesDialog onClose={() => setOverlay(null)} />}
      {overlay === 'codeSnippets' && <CodeSnippetsDialog onClose={() => setOverlay(null)} />}
      {overlay === 'decoFill' && <DecoFillDialog onClose={() => setOverlay(null)} />}
      {overlay === 'textureAtlas' && <TextureAtlasDialog onClose={() => setOverlay(null)} />}
      {overlay === 'workspace' && <WorkspaceDialog onClose={() => setOverlay(null)} />}
      {overlay?.startsWith('shape:') && <ShapeDialog kind={overlay.slice(6) as ShapeDialogKind} onClose={() => setOverlay(null)} />}
    </div>
  );
}
