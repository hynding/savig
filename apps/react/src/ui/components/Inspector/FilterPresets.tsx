// Filter presets (spec 2026-12-15-filter-presets): apply a built-in or saved filter stack to the
// selection (replace or add), save the selected object's stack, and manage / share My presets.
import { useRef, useState } from 'react';
import { filterPresetIntents, filterPresetsViewModel } from '@savig/ui-core';
import { saveExport } from '../../fileOps';
import { useEditor, useEditorVM } from '../../store/store';
import styles from './Inspector.module.css';

const readText = (file: Blob): Promise<string> =>
  new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result));
    r.onerror = () => reject(r.error);
    r.readAsText(file);
  });

export function FilterPresets({ allowSave = true }: { allowSave?: boolean }) {
  const vm = useEditorVM(filterPresetsViewModel);
  const intents = filterPresetIntents(useEditor.getState);
  const [mode, setMode] = useState<'replace' | 'append'>('replace');
  const [saving, setSaving] = useState<string | null>(null);
  const [managing, setManaging] = useState(false);
  const [renaming, setRenaming] = useState<{ id: string; name: string } | null>(null);
  const importRef = useRef<HTMLInputElement | null>(null);

  const apply = (id: string) => {
    if (!id) return;
    const n = intents.applyFilterPreset(id, mode);
    if (n > 1) intents.pushToast('info', `Applied the preset to ${n} objects.`);
  };
  const save = () => {
    if (saving === null) return;
    const id = intents.saveFilterPreset(saving);
    setSaving(null);
    if (id) intents.pushToast('info', 'Saved to My filter presets. It is available in every project in this browser.');
  };
  const exportPack = async () => {
    const bytes = new TextEncoder().encode(JSON.stringify(intents.filterPresetPack('My SaViG filter presets'), null, 2));
    await saveExport(bytes, 'savig-filter-presets.json', 'application/json');
  };
  const importPack = async (file: File) => {
    try {
      const { added, skipped } = intents.importFilterPresetPack(JSON.parse(await readText(file)));
      intents.pushToast('info', added ? `Added ${added} filter preset${added === 1 ? '' : 's'}${skipped ? ` (${skipped} already there)` : ''}.` : 'Those filter presets are already in My filter presets.');
    } catch (err) {
      intents.pushToast('error', err instanceof SyntaxError ? 'That file is not a filter preset pack (it is not valid JSON).' : (err as Error).message);
    }
  };

  return (
    <div className={styles.filterPresets} data-testid="filter-presets">
      <div className={styles.row}>
        <select aria-label="apply filter preset" value="" disabled={!vm.canApply} onChange={(e) => apply(e.target.value)}>
          <option value="">Apply preset…</option>
          <optgroup label="Built-in">
            {vm.builtins.map((p) => (
              <option key={p.id} value={p.id} title={p.summary}>{p.name}</option>
            ))}
          </optgroup>
          {vm.mine.length > 0 && (
            <optgroup label="My presets">
              {vm.mine.map((p) => (
                <option key={p.id} value={p.id} title={p.summary}>{p.name}</option>
              ))}
            </optgroup>
          )}
        </select>
        <select aria-label="filter preset mode" title="Replace the filters, or add after them" value={mode} onChange={(e) => setMode(e.target.value as 'replace' | 'append')}>
          <option value="replace">Replace</option>
          <option value="append">Add</option>
        </select>
        {allowSave && (
          <button type="button" disabled={!vm.canSave} title="Save these filters as a preset" onClick={() => setSaving('')}>Save preset…</button>
        )}
        <button type="button" aria-expanded={managing} title="Rename, delete, export or import filter presets" onClick={() => setManaging((m) => !m)}>⋯</button>
      </div>
      {saving !== null && (
        <div className={styles.row}>
          <input
            autoFocus
            aria-label="Filter preset name"
            placeholder="Preset name"
            value={saving}
            onChange={(e) => setSaving(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') save();
              if (e.key === 'Escape') setSaving(null);
            }}
          />
          <button type="button" onClick={save}>Save</button>
          <button type="button" onClick={() => setSaving(null)}>Cancel</button>
        </div>
      )}
      {managing && (
        <div className={styles.filterPresetManager} role="group" aria-label="My filter presets">
          {vm.mine.length === 0 && <div className={styles.row}>No saved filter presets yet.</div>}
          {vm.mine.map((p) => (
            <div key={p.id} className={styles.row}>
              {renaming?.id === p.id ? (
                <input
                  autoFocus
                  aria-label={`New name for ${p.name}`}
                  value={renaming.name}
                  onChange={(e) => setRenaming({ id: p.id, name: e.target.value })}
                  onBlur={() => {
                    intents.renameFilterPreset(p.id, renaming.name);
                    setRenaming(null);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
                    if (e.key === 'Escape') setRenaming(null);
                  }}
                />
              ) : (
                <span title={p.summary}>{p.name}</span>
              )}
              <button type="button" aria-label={`Rename filter preset ${p.name}`} title="Rename" onClick={() => setRenaming({ id: p.id, name: p.name })}>✎</button>
              <button type="button" aria-label={`Delete filter preset ${p.name}`} title="Delete" onClick={() => intents.deleteFilterPreset(p.id)}>✕</button>
            </div>
          ))}
          <div className={styles.row}>
            <button type="button" disabled={vm.mine.length === 0} onClick={() => void exportPack()}>Export pack…</button>
            <button type="button" onClick={() => importRef.current?.click()}>Import pack…</button>
            <input
              ref={importRef}
              type="file"
              accept=".json,application/json"
              aria-label="Import filter preset pack"
              hidden
              onChange={(e) => {
                const f = e.target.files?.[0];
                e.target.value = '';
                if (f) void importPack(f);
              }}
            />
          </div>
        </div>
      )}
    </div>
  );
}
