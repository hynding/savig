// Find and Replace (roadmap 17 slice 5): a panel over the Stage's top-right corner, opened with
// Mod+F (Edit > Find and replace). Searches text, fonts, colors or names in this scene or all
// scenes; Enter / F3 goes to the next hit (switching scene and entering symbols as needed),
// Replace changes the current hit, Replace All is one undo step. Swatch-linked colors are listed
// but never replaced.
import { useEffect, useMemo, useRef, type KeyboardEvent } from 'react';
import { store } from '@savig/editor-state';
import { FIND_KINDS, type FindKind } from '@savig/engine';
import { findIntents, findViewModel } from '@savig/ui-core';
import { useEditorVM } from '../../store/store';
import styles from './FindPanel.module.css';

const KIND_LABEL: Record<FindKind, string> = { text: 'Text', font: 'Font', color: 'Color', name: 'Name' };

export function FindPanel() {
  const vm = useEditorVM(findViewModel);
  const intents = useMemo(() => findIntents(store), []);
  const findRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!vm.open) return;
    findRef.current?.focus();
    findRef.current?.select();
  }, [vm.open, vm.focusRequest]);

  if (!vm.open) return null;
  const q = vm.query;
  const onKeyDown = (e: KeyboardEvent) => {
    e.stopPropagation();
    if (e.key === 'Escape') {
      e.preventDefault();
      intents.close();
    } else if (e.key === 'Enter' && (e.target as HTMLElement).tagName === 'INPUT') {
      e.preventDefault();
      if ((e.target as HTMLElement).dataset.role === 'replace') {
        if (e.metaKey || e.ctrlKey) intents.replaceAll();
        else intents.replace();
      } else if (e.shiftKey) intents.previous();
      else intents.next();
    } else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'f') {
      e.preventDefault();
      findRef.current?.select();
    } else if (e.key === 'F3') {
      e.preventDefault();
      if (e.shiftKey) intents.previous();
      else intents.next();
    }
  };
  const status = vm.error
    ? vm.error
    : q.find === ''
      ? ''
      : vm.hitCount === 0
        ? 'No matches'
        : `${vm.position ? `${vm.position} of ` : ''}${vm.hitCount} ${vm.hitCount === 1 ? 'place' : 'places'}${vm.matchCount !== vm.hitCount ? `, ${vm.matchCount} matches` : ''}`;

  return (
    <div className={styles.panel} role="dialog" aria-label="Find and replace" data-testid="find-panel" onKeyDown={onKeyDown}>
      <div className={styles.row}>
        <select aria-label="Find in" value={q.kind} onChange={(e) => intents.setQuery({ kind: e.target.value as FindKind })}>
          {FIND_KINDS.map((k) => (
            <option key={k} value={k}>{KIND_LABEL[k]}</option>
          ))}
        </select>
        <input
          ref={findRef}
          className={styles.field}
          aria-label="Find"
          placeholder={vm.placeholder}
          value={q.find}
          spellCheck={false}
          onChange={(e) => intents.setQuery({ find: e.target.value })}
        />
        {q.kind === 'color' && (
          <input type="color" aria-label="Pick color to find" className={styles.swatch} value={/^#[0-9a-f]{6}$/i.test(q.find) ? q.find : '#000000'} onChange={(e) => intents.setQuery({ find: e.target.value })} />
        )}
        <button type="button" aria-label="Previous match" title="Previous (Shift+F3)" onClick={intents.previous} disabled={vm.hitCount === 0}>↑</button>
        <button type="button" aria-label="Next match" title="Next (Enter, F3)" onClick={intents.next} disabled={vm.hitCount === 0}>↓</button>
        <button type="button" aria-label="Close find" title="Close (Esc)" onClick={intents.close}>✕</button>
      </div>
      <div className={styles.row}>
        <input
          className={styles.field}
          aria-label="Replace with"
          data-role="replace"
          placeholder={q.kind === 'color' ? 'Replace with color' : 'Replace with'}
          value={vm.replacement}
          spellCheck={false}
          onChange={(e) => intents.setReplacement(e.target.value)}
        />
        {q.kind === 'color' && (
          <input type="color" aria-label="Pick replacement color" className={styles.swatch} value={/^#[0-9a-f]{6}$/i.test(vm.replacement) ? vm.replacement : '#000000'} onChange={(e) => intents.setReplacement(e.target.value)} />
        )}
        <button type="button" onClick={intents.replace} disabled={!vm.canReplace}>Replace</button>
        <button type="button" onClick={intents.replaceAll} disabled={!vm.canReplace}>Replace All</button>
      </div>
      <div className={`${styles.row} ${styles.options}`}>
        {q.kind === 'color' ? (
          <label title="How far each red/green/blue channel may differ (0-255)">
            Tolerance
            <input type="number" aria-label="Color tolerance" min={0} max={255} value={q.tolerance} onChange={(e) => intents.setQuery({ tolerance: Math.max(0, Math.min(255, Number(e.target.value) || 0)) })} />
          </label>
        ) : (
          <>
            <label><input type="checkbox" aria-label="Match case" checked={q.matchCase} onChange={(e) => intents.setQuery({ matchCase: e.target.checked })} />Aa</label>
            <label><input type="checkbox" aria-label="Whole word" checked={q.wholeWord} onChange={(e) => intents.setQuery({ wholeWord: e.target.checked })} />Word</label>
            <label><input type="checkbox" aria-label="Regular expression" checked={q.regex} onChange={(e) => intents.setQuery({ regex: e.target.checked })} />.*</label>
          </>
        )}
        <select aria-label="Search scope" value={q.scope} onChange={(e) => intents.setQuery({ scope: e.target.value as 'scene' | 'all' })}>
          <option value="all">{vm.multiScene ? 'All scenes' : 'Whole document'}</option>
          <option value="scene">{vm.multiScene ? 'This scene' : 'On stage only'}</option>
        </select>
      </div>
      <div className={vm.error ? styles.error : styles.status} data-testid="find-status" aria-live="polite">{status}</div>
      {vm.rows.length > 0 && (
        <ul className={styles.results} aria-label="Find results">
          {vm.rows.map((r) => (
            <li key={r.id}>
              <button
                type="button"
                className={`${styles.hit} ${r.current ? styles.current : ''} ${r.locked ? styles.locked : ''}`}
                aria-current={r.current ? 'true' : undefined}
                title={r.locked ? 'Painted from a global swatch: edit the swatch to recolor it' : r.navigable ? 'Go to it' : 'Not on the stage (only in the Library)'}
                onClick={() => intents.goTo(r.id)}
              >
                <span className={styles.label}>{r.label}</span>
                <span className={styles.detail}>{r.detail}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
