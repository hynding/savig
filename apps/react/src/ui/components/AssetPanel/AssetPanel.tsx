import { useId, useMemo, useState } from 'react';
import { importAudio, importDataTable, importImage, importSvg, loadSavig, saveSavig, type LibraryDocument } from '@savig/services';
import { store } from '@savig/editor-state';
import { naturalCompare, type ImageAsset } from '@savig/engine';
import { assetPanelViewModel, assetPanelIntents, libraryView, type AssetPanelFolderVM, type AssetPanelLibraryRowVM, type AssetPanelSymbolRowVM, type LibraryViewOptions } from '@savig/ui-core';
import { useEditorVM } from '../../store/store';
import { readFileBytes, readFileText } from './readFile';
import { decodeAudioDuration } from '../../audio/decode';
import { SymbolThumbnail } from './SymbolThumbnail';
import { importLottieFile } from './importLottieFile';
import { importPsdFile } from './importPsdFile';
import { DataTableDialog } from '../DataTableDialog/DataTableDialog';
import { VideoImportDialog } from '../VideoImportDialog/VideoImportDialog';
import { LibraryPreview } from './LibraryPreview';
import { OtherLibrary } from './OtherLibrary';
import { addToMyLibrary, removeFromMyLibrary, useMyLibrary } from '../../hooks/useMyLibrary';
import { saveExport } from '../../fileOps';
import styles from './AssetPanel.module.css';

/** Drag payload for filing library items and folders (roadmap 11): the dragged id. */
const LIBRARY_MIME = 'application/x-savig-library';

export function AssetPanel() {
  const fullVm = useEditorVM(assetPanelViewModel);
  const intents = useMemo(() => assetPanelIntents(store), []);
  // Library view (roadmap 17): search, sort and unused-only are view state, never saved.
  const [view, setView] = useState<LibraryViewOptions>({ sort: 'order' });
  const vm = useMemo(() => libraryView(fullVm, view), [fullVm, view]);
  const filtering = !!view.query?.trim() || !!view.unusedOnly;
  // The item the preview pane shows: the last one hovered or focused.
  const [previewId, setPreviewId] = useState<string | null>(null);
  const previewOn = (id: string) => ({ onMouseEnter: () => setPreviewId(id), onFocus: () => setPreviewId(id) });
  const usesLabel = (n: number) => <span className={styles.uses} title={`${n} use${n === 1 ? '' : 's'}`} data-testid="library-uses">{n}</span>;
  const [editingId, setEditingId] = useState<string | null>(null);
  // Library folders (roadmap 11): which folders are collapsed (view state, not saved) and which
  // drop target is under a drag ('' = the library root).
  const [collapsed, setCollapsed] = useState<Set<string>>(() => new Set());
  const [dropTarget, setDropTarget] = useState<string | null>(null);
  const svgId = useId();
  const audioId = useId();
  const imageId = useId();
  const sequenceId = useId();
  const videoId = useId();
  const [videoFile, setVideoFile] = useState<File | null>(null);
  const lottieId = useId();
  const psdId = useId();
  const dataId = useId();
  const [viewing, setViewing] = useState<string | null>(null);
  // Other libraries (roadmap 17): an external .savig opened read-only, and My Library.
  const libraryFileId = useId();
  const [external, setExternal] = useState<{ name: string; doc: LibraryDocument } | null>(null);
  const [showMine, setShowMine] = useState(false);
  const mine = useMyLibrary();
  const onOpenLibrary = async (file: File | undefined) => {
    if (!file) return;
    try {
      const { project, binaries } = loadSavig(await readFileBytes(file));
      setExternal({ name: file.name.replace(/\.savig$/i, ''), doc: { project, binaries } });
    } catch (err) {
      intents.pushToast('error', `Couldn't open ${file.name} as a library: ${(err as Error).message}`);
    }
  };
  const importFrom = (doc: LibraryDocument) => (ids: string[]) => intents.importFromLibrary(doc, ids);
  const addAllToMine = (doc: LibraryDocument) => {
    const ids = doc.project.assets.filter((a) => ['svg', 'image', 'audio', 'data', 'symbol'].includes(a.kind)).map((a) => a.id);
    const n = ids.length ? addToMyLibrary(doc, ids) : 0;
    intents.pushToast('info', n ? `Added ${n} item${n === 1 ? '' : 's'} to My Library.` : 'My Library already has them.');
  };

  // Data tables (roadmap 16): CSV / TSV / JSON for drivers; they are read, never drawn.
  const onData = async (file: File | undefined) => {
    if (!file) return;
    try {
      intents.addDataTable(importDataTable(await readFileText(file), file.name));
    } catch (err) {
      intents.pushToast('error', (err as Error).message);
    }
  };

  const onSvg = async (file: File | undefined) => {
    if (!file) return;
    try {
      const { asset, warnings } = importSvg(await readFileText(file), file.name);
      intents.addAsset(asset);
      warnings.forEach((w) => intents.pushToast('info', w));
    } catch (err) {
      intents.pushToast('error', (err as Error).message);
    }
  };

  // Bitmap import (spec 2026-11-15-bitmap-import): the asset joins the library and one object is
  // placed at once (Flash's Import to Stage), selected and ready to move.
  const onImage = async (file: File | undefined) => {
    if (!file) return;
    try {
      const asset = importImage(file.name, await readFileBytes(file));
      intents.addAsset(asset);
      intents.addObject(asset.id);
    } catch (err) {
      intents.pushToast('error', (err as Error).message);
    }
  };

  // Image-sequence import (spec 2026-11-16-image-sequence): every picked picture, in natural
  // number order by file name, becomes one key of a new frame layer.
  const onSequence = async (list: FileList | null) => {
    const files = Array.from(list ?? []).sort((a, b) => naturalCompare(a.name, b.name));
    if (files.length === 0) return;
    const images: ImageAsset[] = [];
    for (const file of files) {
      try {
        images.push(importImage(file.name, await readFileBytes(file)));
      } catch (err) {
        intents.pushToast('error', (err as Error).message);
      }
    }
    if (images.length === 0) return;
    const stem = files[0].name.replace(/\.[^.]+$/, '').replace(/[\s_.-]*\d+$/, '');
    intents.importImageSequence(images, stem ? { name: stem } : undefined);
  };

  const onAudio = async (file: File | undefined) => {
    if (!file) return;
    try {
      const bytes = await readFileBytes(file);
      const { asset } = importAudio(file.name, bytes, file.type);
      const duration = await decodeAudioDuration(bytes);
      intents.addAsset(duration !== undefined ? { ...asset, duration } : asset, bytes);
    } catch (err) {
      intents.pushToast('error', (err as Error).message);
    }
  };

  const allowDrop = (e: React.DragEvent, target: string) => {
    if (!e.dataTransfer.types.includes(LIBRARY_MIME)) return;
    e.preventDefault();
    e.stopPropagation();
    e.dataTransfer.dropEffect = 'move';
    if (dropTarget !== target) setDropTarget(target);
  };
  const dropInto = (e: React.DragEvent, folderId: string | null) => {
    const id = e.dataTransfer.getData(LIBRARY_MIME);
    setDropTarget(null);
    if (!id) return;
    e.preventDefault();
    e.stopPropagation();
    intents.moveToLibraryFolder([id], folderId);
    if (folderId) setCollapsed((c) => (c.has(folderId) ? new Set([...c].filter((x) => x !== folderId)) : c)); // show what landed
  };
  const dragSource = (id: string) => ({
    draggable: true,
    onDragStart: (e: React.DragEvent) => {
      e.dataTransfer.setData(LIBRARY_MIME, id);
      e.dataTransfer.effectAllowed = 'copyMove';
    },
  });

  const renderAssetRow = (a: AssetPanelLibraryRowVM) => (
    // Every libraryAssets row is svg/audio/image/data, so rename/delete always apply.
    <div className={`${styles.symbolRow} ${a.unused ? styles.unused : ''}`} key={a.id} data-unused={a.unused || undefined}>
      {editingId === a.id ? (
        <input
          className={styles.renameInput}
          data-testid={`asset-rename-${a.id}`}
          defaultValue={a.name}
          autoFocus
          onBlur={(e) => { intents.renameAsset(a.id, e.currentTarget.value); setEditingId(null); }}
          onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); if (e.key === 'Escape') setEditingId(null); }}
        />
      ) : (
        <button
          className={styles.item}
          data-testid={`asset-${a.id}`}
          title={a.kind === 'data' ? 'Show the table' : undefined}
          onClick={() => (a.kind === 'audio' ? intents.addAudioClip(a.id) : a.kind === 'data' ? setViewing(a.id) : intents.addObject(a.id))}
          {...dragSource(a.id)}
          {...previewOn(a.id)}
        >
          {a.kind === 'audio' ? '♪ ' : a.kind === 'image' ? '🖼 ' : a.kind === 'data' ? '▦ ' : ''}{a.name}
        </button>
      )}
      {usesLabel(a.uses)}
      <button className={styles.rowBtn} aria-label={`Rename ${a.name}`} onClick={() => setEditingId(a.id)}>✎</button>
      <button className={styles.rowBtn} aria-label={`Delete ${a.name}`} onClick={() => intents.deleteAsset(a.id)}>×</button>
    </div>
  );

  const renderSymbolRow = (sym: AssetPanelSymbolRowVM) => (
    <div className={`${styles.symbolRow} ${sym.unused ? styles.unused : ''}`} key={sym.id} data-unused={sym.unused || undefined}>
      {editingId === sym.id ? (
        <input
          className={styles.renameInput}
          data-testid={`symbol-rename-${sym.id}`}
          defaultValue={sym.name}
          autoFocus
          onBlur={(e) => { intents.renameAsset(sym.id, e.currentTarget.value); setEditingId(null); }}
          onKeyDown={(e) => {
            if (e.key === 'Enter') e.currentTarget.blur();
            if (e.key === 'Escape') setEditingId(null);
          }}
        />
      ) : (
        <button
          className={styles.item}
          data-testid={`symbol-${sym.id}`}
          disabled={sym.cyclic}
          title={sym.cyclic ? 'Would create a containment cycle' : 'Place an instance'}
          onClick={() => intents.placeSymbolInstance(sym.id)}
          draggable
          onDragStart={(e) => {
            // Drop on the Stage to place an instance, or on a library folder to file it.
            e.dataTransfer.setData('application/x-savig-symbol', sym.id);
            e.dataTransfer.setData(LIBRARY_MIME, sym.id);
            e.dataTransfer.effectAllowed = 'copyMove';
          }}
          {...previewOn(sym.id)}
        >
          <SymbolThumbnail symbol={sym.symbol} assets={vm.assets} meta={vm.meta} />
          <span>{sym.name} ({sym.instanceCount})</span>
          {sym.symbol.button && (
            <span className={styles.badge} data-testid={`symbol-button-badge-${sym.id}`} title="Button symbol: reacts to hover and press">
              button
            </span>
          )}
        </button>
      )}
      <button className={styles.rowBtn} aria-label={`Duplicate ${sym.name}`} title="Duplicate symbol" onClick={() => intents.duplicateSymbol(sym.id)}>⧉</button>
      <button className={styles.rowBtn} aria-label={`Rename ${sym.name}`} onClick={() => setEditingId(sym.id)}>✎</button>
      <button className={styles.rowBtn} aria-label={`Delete ${sym.name}`} onClick={() => intents.deleteSymbol(sym.id)}>×</button>
    </div>
  );

  const renderFolder = (f: AssetPanelFolderVM, depth: number): React.ReactNode => {
    const open = filtering || !collapsed.has(f.id);
    return (
      <div key={f.id} className={styles.folder} data-testid={`folder-${f.id}`}>
        <div
          className={`${styles.symbolRow} ${dropTarget === f.id ? styles.dropTarget : ''}`}
          onDragOver={(e) => allowDrop(e, f.id)}
          onDrop={(e) => dropInto(e, f.id)}
        >
          {editingId === f.id ? (
            <input
              className={styles.renameInput}
              data-testid={`folder-rename-${f.id}`}
              aria-label="Folder name"
              defaultValue={f.name}
              autoFocus
              onBlur={(e) => { intents.renameLibraryFolder(f.id, e.currentTarget.value); setEditingId(null); }}
              onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); if (e.key === 'Escape') setEditingId(null); }}
            />
          ) : (
            <button
              type="button"
              className={`${styles.item} ${styles.folderItem}`}
              aria-expanded={open}
              data-testid={`folder-toggle-${f.id}`}
              onClick={() => setCollapsed((c) => {
                const next = new Set(c);
                if (next.has(f.id)) next.delete(f.id);
                else next.add(f.id);
                return next;
              })}
              onDoubleClick={() => setEditingId(f.id)}
              {...dragSource(f.id)}
            >
              {open ? '▾' : '▸'} 📁 {f.name} <span className={styles.count}>({f.itemCount})</span>
            </button>
          )}
          <button className={styles.rowBtn} aria-label={`New folder in ${f.name}`} title="New folder inside" onClick={() => intents.createLibraryFolder(undefined, f.id)}>+</button>
          <button className={styles.rowBtn} aria-label={`Rename ${f.name}`} onClick={() => setEditingId(f.id)}>✎</button>
          <button className={styles.rowBtn} aria-label={`Delete folder ${f.name}`} title="Delete the folder (its contents move up)" onClick={() => intents.deleteLibraryFolder(f.id)}>×</button>
        </div>
        {open && (
          <div className={styles.folderChildren} style={{ paddingLeft: depth >= 6 ? 0 : 12 }}>
            {f.folders.map((c) => renderFolder(c, depth + 1))}
            {f.assets.map(renderAssetRow)}
            {f.symbols.map(renderSymbolRow)}
          </div>
        )}
      </div>
    );
  };

  return (
    <div className={styles.panel}>
      <div className={styles.imports}>
        <label className={styles.fileBtn} htmlFor={svgId}>Import SVG</label>
        <input
          id={svgId}
          className={styles.hidden}
          type="file"
          accept=".svg,image/svg+xml"
          aria-label="Import SVG"
          onChange={(e) => void onSvg(e.target.files?.[0])}
        />
        <label className={styles.fileBtn} htmlFor={imageId}>Import Image</label>
        <input
          id={imageId}
          className={styles.hidden}
          type="file"
          accept="image/png,image/jpeg,image/gif,image/webp"
          aria-label="Import Image"
          onChange={(e) => { void onImage(e.target.files?.[0]); e.target.value = ''; }}
        />
        <label className={styles.fileBtn} htmlFor={sequenceId} title="Pick numbered pictures: each becomes one frame of a new frame layer">Import Sequence</label>
        <input
          id={sequenceId}
          className={styles.hidden}
          type="file"
          multiple
          accept="image/png,image/jpeg,image/gif,image/webp"
          aria-label="Import Sequence"
          onChange={(e) => { void onSequence(e.target.files); e.target.value = ''; }}
        />
        <label className={styles.fileBtn} htmlFor={videoId} title="Sample a video into a frame layer of pictures to trace over (a reference layer by default)">Import Video</label>
        <input
          id={videoId}
          className={styles.hidden}
          type="file"
          accept="video/*,.mp4,.m4v,.mov,.webm,.mkv,.avi,.ogv"
          aria-label="Import Video"
          onChange={(e) => { const f = e.target.files?.[0]; if (f) setVideoFile(f); e.target.value = ''; }}
        />
        <label className={styles.fileBtn} htmlFor={lottieId} title="A Lottie animation (.json or .lottie) joins the library as a symbol and is placed on the Stage">Import Lottie</label>
        <input
          id={lottieId}
          className={styles.hidden}
          type="file"
          accept=".json,.lottie,application/json"
          aria-label="Import Lottie"
          onChange={(e) => { const f = e.target.files?.[0]; if (f) void importLottieFile(f); e.target.value = ''; }}
        />
        <label className={styles.fileBtn} htmlFor={psdId} title="A Photoshop document (.psd or .psb): its layers join the library as a symbol and it is placed on the Stage">Import PSD</label>
        <input
          id={psdId}
          className={styles.hidden}
          type="file"
          accept=".psd,.psb,image/vnd.adobe.photoshop"
          aria-label="Import PSD"
          onChange={(e) => { const f = e.target.files?.[0]; if (f) void importPsdFile(f); e.target.value = ''; }}
        />
        <label className={styles.fileBtn} htmlFor={dataId} title="A data table (CSV, TSV or JSON) whose columns can drive properties">Import Data</label>
        <input
          id={dataId}
          className={styles.hidden}
          type="file"
          accept=".csv,.tsv,.json,.txt,text/csv"
          aria-label="Import Data"
          onChange={(e) => { void onData(e.target.files?.[0]); e.target.value = ''; }}
        />
        <label className={styles.fileBtn} htmlFor={audioId}>Import Audio</label>
        <input
          id={audioId}
          className={styles.hidden}
          type="file"
          accept="audio/*"
          aria-label="Import Audio"
          onChange={(e) => void onAudio(e.target.files?.[0])}
        />
      </div>
      <div className={styles.newRow}>
        <label className={styles.fileBtn} htmlFor={libraryFileId} title="Open another .savig's library to copy items from it">Open Library…</label>
        <input
          id={libraryFileId}
          className={styles.hidden}
          type="file"
          accept=".savig"
          aria-label="Choose a library file"
          onChange={(e) => { void onOpenLibrary(e.target.files?.[0]); e.target.value = ''; }}
        />
        <button type="button" aria-pressed={showMine} onClick={() => setShowMine((v) => !v)} title="Your personal library, shared by every document on this computer">
          My Library
        </button>
      </div>
      {external && (
        <OtherLibrary
          title={external.name}
          testId="external-library"
          doc={external.doc}
          onImport={importFrom(external.doc)}
          actions={
            <>
              <button type="button" className={styles.rowBtn} onClick={() => addAllToMine(external.doc)} title="Copy every item here into My Library">+ My Library</button>
              <button type="button" className={styles.rowBtn} aria-label={`Close ${external.name}`} onClick={() => setExternal(null)}>×</button>
            </>
          }
        />
      )}
      {showMine && mine && (
        <OtherLibrary
          title="My Library"
          testId="my-library"
          doc={mine}
          onImport={importFrom(mine)}
          onRemove={(id) => {
            try {
              removeFromMyLibrary([id]);
            } catch (err) {
              intents.pushToast('error', (err as Error).message);
            }
          }}
          actions={
            <button
              type="button"
              className={styles.rowBtn}
              title="Save My Library as a .savig to share or back up (open it with Open Library…)"
              onClick={() => void saveExport(saveSavig({ project: mine.project, binaries: mine.binaries }), 'My Library.savig', 'application/octet-stream')}
            >
              Export…
            </button>
          }
        />
      )}
      <div className={styles.libraryTools}>
        <input
          type="search"
          className={styles.search}
          aria-label="Search library"
          placeholder="Search library"
          value={view.query ?? ''}
          onChange={(e) => setView((v) => ({ ...v, query: e.target.value }))}
        />
        <select aria-label="Sort library" value={view.sort ?? 'order'} onChange={(e) => setView((v) => ({ ...v, sort: e.target.value as LibraryViewOptions['sort'] }))}>
          <option value="order">Library order</option>
          <option value="name">Name</option>
          <option value="kind">Kind</option>
          <option value="uses">Most used</option>
        </select>
        <label className={styles.unusedToggle} title="Show only items nothing on the timeline uses">
          <input type="checkbox" aria-label="Unused only" checked={!!view.unusedOnly} onChange={(e) => setView((v) => ({ ...v, unusedOnly: e.target.checked }))} />
          Unused ({fullVm.unusedCount})
        </label>
        <button
          type="button"
          disabled={fullVm.unusedCount === 0}
          title="Delete every item nothing on the timeline uses (undo brings them back)"
          onClick={() => intents.deleteUnusedItems()}
        >
          Delete Unused
        </button>
      </div>
      <div
        className={`${styles.list} ${dropTarget === '' ? styles.dropTarget : ''}`}
        data-testid="library-root"
        onDragOver={(e) => allowDrop(e, '')}
        onDragLeave={() => setDropTarget(null)}
        onDrop={(e) => dropInto(e, null)}
      >
        <div className={styles.newRow}>
          <button type="button" className={styles.newFolder} onClick={() => intents.createLibraryFolder()}>+ New Folder</button>
          <button type="button" className={styles.newFolder} title="A new empty symbol, opened for editing" onClick={() => intents.newSymbol()}>+ New Symbol</button>
        </div>
        {vm.folders.map((f) => renderFolder(f, 0))}
        {vm.libraryAssets.map(renderAssetRow)}
      </div>
      {vm.symbols.length > 0 && (
        <div className={styles.symbols} data-testid="symbols-section">
          <div className={styles.sectionTitle}>Symbols</div>
          {vm.symbols.map(renderSymbolRow)}
        </div>
      )}
      {filtering && vm.folders.length === 0 && vm.libraryAssets.length === 0 && vm.symbols.length === 0 && (
        <div className={styles.empty} role="status">No library items match.</div>
      )}
      {previewId && <LibraryPreview assetId={previewId} />}
      {videoFile && <VideoImportDialog file={videoFile} onClose={() => setVideoFile(null)} />}
      {viewing && <DataTableDialog assetId={viewing} onClose={() => setViewing(null)} />}
    </div>
  );
}
