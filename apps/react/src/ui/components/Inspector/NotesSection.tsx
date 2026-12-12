// Notes, tags and timeline markers (roadmap 15 slice 7): authoring metadata that people and agents
// read and search. Text commits on blur (or Enter for one-line fields), so typing is one undo step.
import { parseTagList } from '@savig/engine';
import type { InspectorDocNotesVM, InspectorNotesVM } from '@savig/ui-core';
import styles from './Inspector.module.css';

type Patch = { notes?: string | null; tags?: string[] | null };

const blurOnEnter = (e: React.KeyboardEvent<HTMLInputElement>) => {
  if (e.key === 'Enter') e.currentTarget.blur();
};

/** Notes textarea plus a comma-separated tags field for one object, scene or the document. */
export function NotesFields({ id, value, onCommit, label = 'Notes' }: { id: string; value: InspectorNotesVM; onCommit: (patch: Patch) => void; label?: string }) {
  const tagText = value.tags.join(', ');
  return (
    <>
      <div className={styles.group}>{label}</div>
      <div className={styles.notes} data-testid={`notes-${id}`}>
        <textarea
          key={`n:${id}:${value.notes}`}
          aria-label={`${label} text`}
          placeholder="Notes for people and agents (not exported)"
          defaultValue={value.notes}
          rows={value.notes ? Math.min(8, value.notes.split('\n').length + 1) : 2}
          onBlur={(e) => {
            if (e.currentTarget.value !== value.notes) onCommit({ notes: e.currentTarget.value });
          }}
        />
        <input
          key={`t:${id}:${tagText}`}
          aria-label={`${label} tags`}
          placeholder="Tags, comma separated"
          defaultValue={tagText}
          onKeyDown={blurOnEnter}
          onBlur={(e) => {
            const tags = parseTagList(e.currentTarget.value);
            if (tags.join(', ') !== tagText) onCommit({ tags });
            else e.currentTarget.value = tagText;
          }}
        />
      </div>
    </>
  );
}

export interface NotesIntents {
  setDocumentNotes(patch: Patch): void;
  setSceneNotes(sceneId: string, patch: Patch): void;
  addMarker(): void;
  updateMarker(id: string, patch: { time?: number; label?: string }): void;
  removeMarker(id: string): void;
}

/** Empty selection: the document's notes, the active scene's, and the timeline's markers. */
export function DocumentNotesSection({ vm, intents }: { vm: InspectorDocNotesVM; intents: NotesIntents }) {
  return (
    <div className={styles.panel} data-testid="inspector-document-notes">
      <NotesFields id="document" label="Notes" value={vm.document} onCommit={(p) => intents.setDocumentNotes(p)} />
      {vm.scene && <NotesFields id={`scene-${vm.scene.id}`} label={`${vm.scene.name} notes`} value={vm.scene} onCommit={(p) => intents.setSceneNotes(vm.scene!.id, p)} />}
      {vm.markers && (
        <>
          <div className={styles.group}>Markers</div>
          {vm.markers.map((m) => (
            <div key={m.id} className={styles.markerRow} data-testid="marker-row">
              <input
                key={`l:${m.label}`}
                aria-label="Marker label"
                defaultValue={m.label}
                onKeyDown={blurOnEnter}
                onBlur={(e) => {
                  const v = e.currentTarget.value.trim();
                  if (v && v !== m.label) intents.updateMarker(m.id, { label: v });
                  else e.currentTarget.value = m.label;
                }}
              />
              <input
                key={`t:${m.time}`}
                aria-label="Marker time"
                type="number"
                step={0.01}
                min={0}
                defaultValue={m.time}
                onKeyDown={blurOnEnter}
                onBlur={(e) => {
                  const v = Number(e.currentTarget.value);
                  if (Number.isFinite(v) && v !== m.time) intents.updateMarker(m.id, { time: v });
                  else e.currentTarget.value = String(m.time);
                }}
              />
              <button aria-label={`Remove marker ${m.label}`} title="Remove marker" onClick={() => intents.removeMarker(m.id)}>
                ✕
              </button>
            </div>
          ))}
          <div>
            <button onClick={() => intents.addMarker()} title="Name a moment on the timeline, at the current time">
              Add marker
            </button>
          </div>
        </>
      )}
    </div>
  );
}
