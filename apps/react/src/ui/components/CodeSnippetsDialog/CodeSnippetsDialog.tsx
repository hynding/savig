import { useMemo, useState } from 'react';
import { CODE_SNIPPETS, snippetBehaviors, type CodeSnippet } from '@savig/engine';
import { addCodeSnippet, snippetTargets } from '@savig/ui-core';
import { useEditor } from '../../store/store';
import styles from '../AboutDialog/AboutDialog.module.css';
import own from './CodeSnippetsDialog.module.css';

/** A behavior as one readable line per action, for the preview. */
function describe(snippet: CodeSnippet, target: string | undefined, owner: string | null): string {
  return snippetBehaviors(snippet, target, owner)
    .map((b) => {
      const head = `on ${b.event}${b.key ? ` "${b.key}"` : ''}:`;
      const lines = b.actions.map((a) => {
        const args = a.args ? Object.entries(a.args).map(([k, v]) => `${k}=${v}`).join(', ') : '';
        return `  ${a.kind}(${args})${a.if ? ` if ${a.if}` : ''}`;
      });
      return [head, ...lines].join('\n');
    })
    .join('\n');
}

/** Code Snippets (roadmap 20): pick a ready-made behavior, pick its target when it needs one, and
 *  add it to the selected object or as a project handler. */
export function CodeSnippetsDialog({ onClose }: { onClose: () => void }) {
  const selectedObjectId = useEditor((s) => s.selectedObjectId);
  const history = useEditor((s) => s.history);
  const targets = useMemo(() => snippetTargets({ history }), [history]);
  const [snippetId, setSnippetId] = useState(CODE_SNIPPETS[0].id);
  const snippet = CODE_SNIPPETS.find((s) => s.id === snippetId) ?? CODE_SNIPPETS[0];
  const choices = snippet.needsTarget === 'symbol' ? targets.filter((t) => t.symbol) : targets;
  const [targetId, setTargetId] = useState<string>('');
  const target = choices.some((t) => t.id === targetId) ? targetId : choices[0]?.id ?? '';
  const owner = snippet.scope === 'object' ? selectedObjectId : null;
  const ownerName = owner ? targets.find((t) => t.id === owner)?.name ?? owner : null;
  const blocked =
    snippet.scope === 'object' && !owner
      ? 'Select the object this goes on first.'
      : snippet.needsTarget && !target
        ? snippet.needsTarget === 'symbol' ? 'Needs a symbol instance on the Stage to control.' : 'Needs a target object.'
        : null;
  const categories = [...new Set(CODE_SNIPPETS.map((s) => s.category))];

  const add = () => {
    if (addCodeSnippet(useEditor.getState(), snippet, snippet.needsTarget ? target : undefined)) onClose();
  };

  return (
    <div
      className={styles.backdrop}
      onClick={onClose}
      onKeyDown={(e) => {
        if (e.key === 'Escape') onClose();
      }}
    >
      <form
        className={styles.sheet}
        role="dialog"
        aria-modal="true"
        aria-label="Code Snippets"
        onClick={(e) => e.stopPropagation()}
        onSubmit={(e) => {
          e.preventDefault();
          add();
        }}
      >
        <div className={styles.header}>
          <h2 className={styles.h2}>Code Snippets</h2>
          <button type="button" className={styles.close} aria-label="Close" onClick={onClose}>×</button>
        </div>
        <div className={`${styles.body} ${own.layout}`}>
          <ul className={own.list} role="listbox" aria-label="Snippets">
            {categories.map((cat) => (
              <li key={cat}>
                <div className={own.category}>{cat}</div>
                {CODE_SNIPPETS.filter((s) => s.category === cat).map((s) => (
                  <button
                    key={s.id}
                    type="button"
                    role="option"
                    aria-selected={s.id === snippet.id}
                    className={own.item}
                    onClick={() => setSnippetId(s.id)}
                  >
                    {s.title}
                  </button>
                ))}
              </li>
            ))}
          </ul>
          <div className={own.detail}>
            <strong>{snippet.title}</strong>
            <span>{snippet.description}</span>
            <span className={own.hint}>
              {snippet.scope === 'object'
                ? ownerName ? `Goes on: ${ownerName}` : 'Goes on the selected object.'
                : 'Goes in the project’s global handlers.'}
            </span>
            {snippet.needsTarget && (
              <label>
                Target{' '}
                <select aria-label="Snippet target" value={target} onChange={(e) => setTargetId(e.target.value)}>
                  {choices.map((t) => (
                    <option key={t.id} value={t.id}>{t.name}</option>
                  ))}
                </select>
              </label>
            )}
            <pre className={own.code} aria-label="Snippet behavior">{describe(snippet, target || '…', owner)}</pre>
            {blocked && <span role="status" className={own.hint}>{blocked}</span>}
            <div className={own.actions}>
              <button type="button" onClick={onClose}>Close snippets</button>
              <button type="submit" disabled={!!blocked}>Add snippet</button>
            </div>
          </div>
        </div>
      </form>
    </div>
  );
}
