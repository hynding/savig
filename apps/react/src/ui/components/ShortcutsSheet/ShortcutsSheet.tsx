// Keyboard shortcuts (the ? overlay), editable since roadmap 17: change a command's shortcut by
// pressing the new keys, remove or reset it, reset everything, export/import as a JSON file, and
// rename or delete saved commands. Changes apply at once and persist per user.
import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { SAVED_COMMAND_PREFIX, type StoredChord } from '@savig/editor-state';
import {
  chordFromKeyEvent,
  defaultShortcutLabel,
  exportKeyBindings,
  formatChord,
  parseKeyBindings,
  shortcutConflicts,
  shortcutsSheetViewModel,
} from '@savig/ui-core';
import { useEditor } from '../../store/store';
import { isMac } from '../../platform';
import styles from './ShortcutsSheet.module.css';

interface Pending {
  id: string;
  chord: StoredChord;
  conflicts: string[];
}

export function ShortcutsSheet({ onClose }: { onClose: () => void }) {
  const keyBindings = useEditor((s) => s.keyBindings);
  const savedCommands = useEditor((s) => s.savedCommands);
  const [filter, setFilter] = useState('');
  const [showAll, setShowAll] = useState(false);
  const [recording, setRecording] = useState<string | null>(null);
  const [pending, setPending] = useState<Pending | null>(null);
  const [renaming, setRenaming] = useState<string | null>(null);
  const [draft, setDraft] = useState('');
  const [message, setMessage] = useState('');
  const fileRef = useRef<HTMLInputElement>(null);
  const groups = useMemo(
    () => shortcutsSheetViewModel(isMac, { keyBindings, savedCommands }, { all: showAll || filter !== '', filter }),
    [keyBindings, savedCommands, showAll, filter],
  );
  const dialogRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    dialogRef.current?.focus(); // mount-only focus (so keyboard Escape lands here); no per-render steal
  }, []);

  const s = () => useEditor.getState();
  const apply = (id: string, chord: StoredChord) => {
    s().setKeyBinding(id, chord);
    setPending(null);
    setRecording(null);
  };
  const onRecordKey = (id: string, e: KeyboardEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (e.key === 'Escape' && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey) {
      setRecording(null);
      return;
    }
    const chord = chordFromKeyEvent({ key: e.key, code: e.code, shiftKey: e.shiftKey, metaKey: e.metaKey, ctrlKey: e.ctrlKey, altKey: e.altKey });
    if (!chord) return;
    const conflicts = shortcutConflicts(s(), id, chord);
    if (conflicts.length) {
      setPending({ id, chord, conflicts });
      setRecording(null);
    } else apply(id, chord);
  };
  const doExport = () => {
    const blob = new Blob([exportKeyBindings(s())], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'savig-shortcuts.json';
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 0);
  };
  const doImport = async (file: File | undefined) => {
    if (!file) return;
    const parsed = parseKeyBindings(await file.text());
    if (!parsed) {
      setMessage('That file is not a Savig shortcuts file.');
      return;
    }
    s().setKeyBindings(parsed);
    setMessage(`Imported ${Object.keys(parsed).length} shortcut${Object.keys(parsed).length === 1 ? '' : 's'}.`);
  };

  return (
    <div
      className={styles.backdrop}
      onClick={onClose}
      onKeyDown={(e) => {
        if (e.key === 'Escape') onClose();
      }}
    >
      <div
        className={styles.sheet}
        role="dialog"
        aria-modal="true"
        aria-label="Keyboard shortcuts"
        tabIndex={-1}
        ref={dialogRef}
        onClick={(e) => e.stopPropagation()}
      >
        <div className={styles.header}>
          <h2 className={styles.h2}>Keyboard shortcuts</h2>
          <button className={styles.close} aria-label="Close" onClick={onClose}>×</button>
        </div>
        <div className={styles.toolbar}>
          <input type="search" aria-label="Filter shortcuts" placeholder="Filter commands or keys" value={filter} onChange={(e) => setFilter(e.target.value)} onKeyDown={(e) => e.key !== 'Escape' && e.stopPropagation()} />
          <label className={styles.check}>
            <input type="checkbox" checked={showAll} onChange={(e) => setShowAll(e.target.checked)} />
            All commands
          </label>
          <button type="button" onClick={doExport}>Export…</button>
          <button type="button" onClick={() => fileRef.current?.click()}>Import…</button>
          <input ref={fileRef} type="file" accept="application/json,.json" hidden aria-label="Import shortcuts file" onChange={(e) => void doImport(e.target.files?.[0])} />
          <button type="button" onClick={() => s().resetAllKeyBindings()} disabled={Object.keys(keyBindings).length === 0}>Reset all</button>
        </div>
        {message && <div className={styles.message} role="status">{message}</div>}
        {pending && (
          <div className={styles.conflict} role="alert">
            <span>
              <kbd className={styles.kbd}>{formatChord(pending.chord, isMac)}</kbd> is also used by {pending.conflicts.join(', ')}. The first one that applies wins.
            </span>
            <button type="button" onClick={() => apply(pending.id, pending.chord)}>Use anyway</button>
            <button type="button" onClick={() => setPending(null)}>Cancel</button>
          </div>
        )}
        <div className={styles.columns}>
          {groups.map((g) => (
            <section key={g.category} className={styles.group}>
              <h3 className={styles.cat}>{g.category === 'Commands' ? 'Saved commands' : g.category}</h3>
              {g.items.map((it) => {
                const saved = it.id.startsWith(SAVED_COMMAND_PREFIX) ? it.id.slice(SAVED_COMMAND_PREFIX.length) : null;
                return (
                  <div key={it.id} className={styles.row} data-testid={`shortcut-${it.id}`}>
                    {renaming === it.id && saved ? (
                      <input
                        className={styles.rename}
                        aria-label={`Rename ${it.title}`}
                        autoFocus
                        value={draft}
                        onChange={(e) => setDraft(e.target.value)}
                        onKeyDown={(e) => {
                          e.stopPropagation();
                          if (e.key === 'Enter') {
                            s().renameSavedCommand(saved, draft);
                            setRenaming(null);
                          } else if (e.key === 'Escape') setRenaming(null);
                        }}
                      />
                    ) : (
                      <span className={styles.name} title={it.changed ? `Default: ${defaultShortcutLabel(it.id, isMac)}` : undefined}>
                        {it.title}
                        {it.changed && <span className={styles.changed}> (changed)</span>}
                      </span>
                    )}
                    {recording === it.id ? (
                      <button type="button" className={styles.recording} autoFocus aria-label={`Press the new shortcut for ${it.title}`} onKeyDown={(e) => onRecordKey(it.id, e)} onBlur={() => setRecording(null)}>
                        Press keys…
                      </button>
                    ) : (
                      <button type="button" className={styles.kbdButton} aria-label={`Change shortcut for ${it.title}`} title="Change the shortcut" onClick={() => setRecording(it.id)}>
                        {it.shortcutLabel ? <kbd className={styles.kbd}>{it.shortcutLabel}</kbd> : <span className={styles.none}>Add</span>}
                      </button>
                    )}
                    {it.shortcutLabel && (
                      <button type="button" className={styles.icon} aria-label={`Remove shortcut for ${it.title}`} title="Remove the shortcut" onClick={() => s().setKeyBinding(it.id, null)}>⌫</button>
                    )}
                    {it.changed && !saved && (
                      <button type="button" className={styles.icon} aria-label={`Reset shortcut for ${it.title}`} title={`Reset to ${defaultShortcutLabel(it.id, isMac)}`} onClick={() => s().resetKeyBinding(it.id)}>↺</button>
                    )}
                    {saved && (
                      <>
                        <button type="button" className={styles.icon} aria-label={`Rename ${it.title} command`} title="Rename" onClick={() => { setDraft(it.title); setRenaming(it.id); }}>✎</button>
                        <button type="button" className={styles.icon} aria-label={`Delete ${it.title} command`} title="Delete this saved command" onClick={() => s().deleteSavedCommand(saved)}>🗑</button>
                      </>
                    )}
                  </div>
                );
              })}
            </section>
          ))}
          {groups.length === 0 && <p className={styles.none}>No commands match.</p>}
        </div>
      </div>
    </div>
  );
}
