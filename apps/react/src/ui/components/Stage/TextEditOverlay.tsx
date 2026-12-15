// Rich text editing on the Stage (roadmap 17 slice 2, spec 2026-12-15-rich-text-design): while a
// text is open for typing, a <textarea> sits exactly over it (a foreignObject inside the object's
// own transform, so it pans, zooms, turns and scales with it). Typing commits on blur / Escape;
// the selection drives the Inspector's style controls (code points); Mod+B / I / U style the
// selected characters. The drawn text hides underneath while the field shows.
import { useEffect, useRef, useState } from 'react';
import { baseTextStyle, codePointOffset, measureTextRun, textAlignOf, textStyleAt, DEFAULT_LINE_HEIGHT, type LocalRect, type TextAsset } from '@savig/engine';
import { useEditor } from '../../store/store';

export function TextEditOverlay({ objectId, asset, bbox, transform }: { objectId: string; asset: TextAsset; bbox: LocalRect; transform: string }) {
  const [draft, setDraft] = useState(asset.content);
  const ref = useRef<HTMLTextAreaElement>(null);
  const draftRef = useRef(draft);
  draftRef.current = draft;
  const assetRef = useRef(asset);
  assetRef.current = asset;

  // The model changed underneath (undo, an Inspector edit): show it.
  useEffect(() => setDraft(asset.content), [asset.content]);

  const commit = () => {
    if (draftRef.current !== assetRef.current.content) useEditor.getState().setTextContent(draftRef.current);
  };

  useEffect(() => {
    // Focus after the press that opened the field has finished (its mousedown would take focus
    // back to the Stage).
    const focusTimer = setTimeout(() => {
      const el = ref.current;
      if (el && document.activeElement !== el) {
        el.focus();
        el.select();
      }
    }, 0);
    return () => {
      clearTimeout(focusTimer);
      // Unmounted while still holding typed text (the selection moved away): keep it.
      if (draftRef.current !== assetRef.current.content && useEditor.getState().selectedObjectId === objectId) commit();
    };
  }, [objectId]);

  const syncSelection = () => {
    const el = ref.current;
    if (!el) return;
    useEditor.getState().setTextEditSelection(codePointOffset(el.value, el.selectionStart), codePointOffset(el.value, el.selectionEnd));
  };

  const toggle = (k: 'bold' | 'italic' | 'underline') => {
    commit();
    syncSelection();
    const s = useEditor.getState();
    const a = s.history.present.assets.find((x) => x.id === asset.id);
    if (!a || a.kind !== 'text') return;
    const at = s.textEdit && s.textEdit.end > s.textEdit.start ? textStyleAt(a, s.textEdit.start) : textStyleAt(a, 0);
    s.applyTextStyle({ [k]: !at[k] });
  };

  const lines = draft.split('\n').length;
  const lh = asset.lineHeight ?? DEFAULT_LINE_HEIGHT;
  // Auto width grows with the longest typed line (block style, real fonts where measured).
  const base = baseTextStyle(asset);
  const longest = Math.max(...draft.split('\n').map((l) => measureTextRun(l, base) + base.letterSpacing * Array.from(l).length));
  const width = asset.width ?? Math.max(bbox.width, longest) + asset.fontSize * 2;
  const align = textAlignOf(asset);
  const x = asset.width !== undefined ? 0 : align === 'center' ? -width / 2 : align === 'right' ? -width : 0;
  const height = Math.max(bbox.height, lines * asset.fontSize * lh) + asset.fontSize * lh;

  return (
    <g transform={transform} data-testid="text-edit-overlay">
      <style>{`[data-savig-object="${objectId}"] text { visibility: hidden; }`}</style>
      <foreignObject x={x} y={0} width={width} height={height} style={{ overflow: 'visible' }}>
        <textarea
          ref={ref}
          aria-label="Type text"
          value={draft}
          spellCheck={false}
          wrap={asset.width !== undefined ? 'soft' : 'off'}
          onChange={(e) => {
            setDraft(e.target.value);
            syncSelection();
          }}
          onSelect={syncSelection}
          onBlur={commit}
          onPointerDown={(e) => e.stopPropagation()}
          onDoubleClick={(e) => e.stopPropagation()}
          onKeyDown={(e) => {
            e.stopPropagation(); // typing never reaches the editor's shortcuts
            const mod = e.metaKey || e.ctrlKey;
            if (e.key === 'Escape') {
              e.preventDefault();
              commit();
              useEditor.getState().endTextEdit();
            } else if (mod && !e.shiftKey && !e.altKey && ['b', 'i', 'u'].includes(e.key.toLowerCase())) {
              e.preventDefault();
              toggle(e.key.toLowerCase() === 'b' ? 'bold' : e.key.toLowerCase() === 'i' ? 'italic' : 'underline');
            }
          }}
          style={{
            boxSizing: 'border-box',
            width: '100%',
            height: '100%',
            margin: 0,
            padding: 0,
            resize: 'none',
            overflow: 'hidden',
            border: 'none',
            outline: '1px dashed var(--color-accent)',
            background: 'color-mix(in srgb, var(--color-panel) 35%, transparent)',
            color: asset.fill,
            caretColor: 'var(--color-accent)',
            font: `${asset.italic ? 'italic ' : ''}${asset.bold ? 'bold ' : ''}${asset.fontSize}px/${lh} ${asset.fontFamily ?? 'sans-serif'}`,
            letterSpacing: asset.letterSpacing ? `${asset.letterSpacing}px` : undefined,
            textDecoration: asset.underline ? 'underline' : undefined,
            textAlign: align === 'center' ? 'center' : align === 'right' ? 'right' : align === 'justify' ? 'justify' : 'left',
            whiteSpace: asset.width !== undefined ? 'pre-wrap' : 'pre',
          }}
        />
      </foreignObject>
    </g>
  );
}
