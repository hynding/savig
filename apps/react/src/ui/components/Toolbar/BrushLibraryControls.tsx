// Brush library (roadmap 18, spec 2026-12-16-brush-library-design): pick a brush for the Brush
// tool, save the current options as one, delete your own, and share them as a pack.
import { useRef, useState } from 'react';
import type { PrimitiveOptionsVM, primitiveOptionsIntents } from '@savig/ui-core';
import { useEditor } from '../../store/store';
import { saveExport } from '../../fileOps';

type Intents = ReturnType<typeof primitiveOptionsIntents>;

const readText = (file: Blob): Promise<string> =>
  new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result));
    r.onerror = () => reject(r.error);
    r.readAsText(file);
  });

export function BrushLibraryControls({ vm, intents }: { vm: PrimitiveOptionsVM; intents: Intents }) {
  const [saving, setSaving] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement | null>(null);
  const toast = (kind: 'info' | 'error', msg: string) => useEditor.getState().pushToast(kind, msg);
  const current = vm.brushes.find((b) => b.id === vm.currentBrushId);
  const builtins = vm.brushes.filter((b) => b.builtin);
  const mine = vm.brushes.filter((b) => !b.builtin);
  const save = () => {
    if (saving === null || !saving.trim()) return;
    intents.saveBrush(saving);
    setSaving(null);
    toast('info', 'Saved to My brushes. It is available in every project in this browser.');
  };
  if (saving !== null) {
    return (
      <>
        <input
          autoFocus
          aria-label="Brush name"
          placeholder="Brush name"
          maxLength={60}
          value={saving}
          onChange={(e) => setSaving(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') save();
            if (e.key === 'Escape') setSaving(null);
          }}
        />
        <button type="button" aria-label="Save brush" disabled={!saving.trim()} onClick={save}>Save</button>
        <button type="button" aria-label="Cancel saving brush" onClick={() => setSaving(null)}>Cancel</button>
      </>
    );
  }
  return (
    <>
      <label>
        Brush
        <select aria-label="Brush preset" value={vm.currentBrushId} onChange={(e) => e.target.value && intents.pickBrush(e.target.value)}>
          <option value="">Custom</option>
          <optgroup label="Built-in">
            {builtins.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
          </optgroup>
          {mine.length > 0 && (
            <optgroup label="My brushes">
              {mine.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
            </optgroup>
          )}
        </select>
      </label>
      <button type="button" title="Save these options as a brush" onClick={() => setSaving(current && !current.builtin ? current.name : '')}>Save brush…</button>
      {current && !current.builtin && (
        <button type="button" title={`Delete ${current.name} from My brushes`} onClick={() => intents.deleteBrush(current.id)}>Delete brush</button>
      )}
      <button
        type="button"
        title="Export My brushes as a file to share"
        disabled={mine.length === 0}
        onClick={() => void saveExport(new TextEncoder().encode(intents.brushPackJson()), 'savig-brushes.json', 'application/json')}
      >
        Export brushes
      </button>
      <button type="button" title="Add brushes from a shared file" onClick={() => fileRef.current?.click()}>Import brushes</button>
      <input
        ref={fileRef}
        type="file"
        accept=".json,application/json"
        aria-label="Choose a brush file"
        hidden
        onChange={async (e) => {
          const file = e.target.files?.[0];
          e.target.value = '';
          if (!file) return;
          try {
            const { added, skipped } = intents.importBrushPack(await readText(file));
            toast('info', added ? `Added ${added} brush${added === 1 ? '' : 'es'}${skipped ? ` (${skipped} already there)` : ''}.` : 'Those brushes are already in My brushes.');
          } catch (err) {
            toast('error', (err as Error).message);
          }
        }}
      />
    </>
  );
}
