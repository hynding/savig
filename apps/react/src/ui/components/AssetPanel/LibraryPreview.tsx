// Library preview pane (roadmap 17, spec 2026-12-15-library-management): the last hovered or
// focused library item, with its size and uses, and the actions that belong to its kind (bitmap
// smoothing and Replace, symbol Edit and Duplicate).
import { useId, useMemo } from 'react';
import { importImage } from '@savig/services';
import { store } from '@savig/editor-state';
import { libraryUseCounts } from '@savig/engine';
import { assetPanelIntents } from '@savig/ui-core';
import { useEditor } from '../../store/store';
import { readFileBytes } from './readFile';
import { SymbolThumbnail } from './SymbolThumbnail';
import { svgDataUri } from './thumbnailSvg';
import { addToMyLibrary } from '../../hooks/useMyLibrary';
import styles from './AssetPanel.module.css';

const KIND_LABEL: Record<string, string> = { svg: 'SVG graphic', image: 'Bitmap', audio: 'Sound', data: 'Data table', symbol: 'Symbol' };

export function LibraryPreview({ assetId }: { assetId: string }) {
  const project = useEditor((s) => s.history.present);
  const intents = useMemo(() => assetPanelIntents(store), []);
  const replaceId = useId();
  const asset = project.assets.find((a) => a.id === assetId);
  const uses = useMemo(() => libraryUseCounts(project).get(assetId) ?? 0, [project, assetId]);
  if (!asset || !KIND_LABEL[asset.kind]) return null;

  const onReplace = async (file: File | undefined) => {
    if (!file || asset.kind !== 'image') return;
    try {
      const next = importImage(file.name, await readFileBytes(file));
      intents.replaceBitmap(asset.id, { dataUrl: next.dataUrl, mimeType: next.mimeType, width: next.width, height: next.height });
    } catch (err) {
      intents.pushToast('error', (err as Error).message);
    }
  };

  const size =
    asset.kind === 'image' || asset.kind === 'svg' ? `${Math.round(asset.width)} × ${Math.round(asset.height)}`
    : asset.kind === 'symbol' ? `${asset.objects.length} object${asset.objects.length === 1 ? '' : 's'}`
    : asset.kind === 'audio' ? (asset.duration !== undefined ? `${Math.round(asset.duration * 10) / 10} s` : '')
    : asset.kind === 'data' ? `${asset.rows.length} rows · ${asset.columns.length} columns`
    : '';

  return (
    <section className={styles.preview} aria-label="Library preview" data-testid="library-preview">
      {asset.kind === 'image' && (
        <img className={`${styles.previewArt} ${asset.smoothing === false ? styles.pixelated : ''}`} src={asset.dataUrl} alt="" />
      )}
      {asset.kind === 'svg' && <img className={styles.previewArt} src={svgDataUri(asset.normalizedContent)} alt="" />}
      {asset.kind === 'symbol' && <SymbolThumbnail symbol={asset} assets={project.assets} meta={project.meta} />}
      <strong>{asset.name}</strong>
      <span>
        {KIND_LABEL[asset.kind]}{size ? ` · ${size}` : ''} · {uses} use{uses === 1 ? '' : 's'}
      </span>
      {asset.kind === 'image' && (
        <div className={styles.previewRow}>
          <label title="Off draws enlarged pixels sharp (pixel art)">
            <input type="checkbox" aria-label="Smooth pixels" checked={asset.smoothing !== false} onChange={(e) => intents.setBitmapSmoothing(asset.id, e.target.checked)} /> Smooth
          </label>
          <label className={styles.fileBtn} htmlFor={replaceId} title="Swap in another picture: every use updates">Replace…</label>
          <input
            id={replaceId}
            className={styles.hidden}
            type="file"
            accept="image/png,image/jpeg,image/gif,image/webp"
            aria-label="Replace bitmap"
            onChange={(e) => { void onReplace(e.target.files?.[0]); e.target.value = ''; }}
          />
        </div>
      )}
      <div className={styles.previewRow}>
        <button
          type="button"
          title="Copy this item (and what it needs) into your personal library"
          onClick={() => {
            const s = store.getState();
            try {
              const n = addToMyLibrary({ project: s.history.present, binaries: s.binaries }, [asset.id]);
              intents.pushToast('info', n ? `Added "${asset.name}" to My Library.` : `My Library already has "${asset.name}".`);
            } catch (err) {
              intents.pushToast('error', (err as Error).message);
            }
          }}
        >
          Add to My Library
        </button>
      </div>
      {asset.kind === 'symbol' && (
        <div className={styles.previewRow}>
          <button type="button" onClick={() => store.getState().enterSymbol(asset.id)}>Edit</button>
          <button type="button" onClick={() => intents.duplicateSymbol(asset.id)}>Duplicate</button>
        </div>
      )}
    </section>
  );
}
