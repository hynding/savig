// Dynamic and input text fields (roadmap 17 slice 3, spec 2026-12-15-rich-text-design). A field
// is a text asset whose shown text comes from SavigScript variables: a dynamic field fills `{name}`
// placeholders, an input field shows (and the viewer edits) one variable. Pure helpers shared by
// the static exports (initial values), the runtime and the editor's preview.
import { projectScenes } from './scenes';
import type { Project, SceneObject, TextAsset, TextField } from './types';
import type { Value } from './script/parse';

export const VARIABLE_NAME = /^[A-Za-z_][A-Za-z0-9_]*$/;
const PLACEHOLDER = /\{([A-Za-z_][A-Za-z0-9_]*)\}/g;
export const TEXT_FIELD_MAX_CHARS = 100000;

/** The variables a dynamic field's template names, in order (no repeats). */
export function textFieldPlaceholders(content: string): string[] {
  return [...new Set([...content.matchAll(PLACEHOLDER)].map((m) => m[1]))];
}

function show(v: Value | undefined): string {
  if (v === undefined) return '';
  if (typeof v === 'number') return Number.isInteger(v) ? String(v) : String(Math.round(v * 1e6) / 1e6);
  return String(v);
}

/** The text a field shows for these variable values. A static text shows its content. */
export function textFieldDisplay(a: TextAsset, vars: ReadonlyMap<string, Value> | undefined): string {
  const f = a.field;
  if (!f) return a.content;
  if (f.kind === 'dynamic') return a.content.replace(PLACEHOLDER, (_m, name: string) => show(vars?.get(name)));
  return f.variable && vars?.has(f.variable) ? show(vars.get(f.variable)) : a.content;
}

/** Every input field's variable with its initial text (its content), for a session's start. */
export function inputFieldInitials(project: Project): Map<string, string> {
  const out = new Map<string, string>();
  for (const a of project.assets) if (a.kind === 'text' && a.field?.kind === 'input' && a.field.variable && !out.has(a.field.variable)) out.set(a.field.variable, a.content);
  return out;
}

/** The variable values at the start: declared initials, then input fields' own text. */
export function initialTextFieldVars(project: Project): Map<string, Value> {
  const vars = new Map<string, Value>();
  for (const v of project.interactions?.variables ?? []) vars.set(v.name, v.initial);
  for (const [k, v] of inputFieldInitials(project)) if (!vars.has(k)) vars.set(k, v);
  return vars;
}

/** A copy of a field text showing `display` (its baked breaks no longer apply). */
export function withFieldDisplay(a: TextAsset, display: string): TextAsset {
  if (display === a.content) return a;
  const next: TextAsset = { ...a, content: display };
  delete next.breaks;
  delete next.styles; // styles are positions in the template, not in the shown text
  return next;
}

/** Text-field objects by id (scenes and symbols), with their assets. */
export function textFieldObjects(project: Project): Map<string, { object: SceneObject; asset: TextAsset }> {
  const assets = new Map(project.assets.map((a) => [a.id, a]));
  const out = new Map<string, { object: SceneObject; asset: TextAsset }>();
  const visit = (objects: SceneObject[]) => {
    for (const o of objects) {
      const a = assets.get(o.assetId);
      if (a && a.kind === 'text' && a.field) out.set(o.id, { object: o, asset: a });
    }
  };
  for (const s of projectScenes(project)) visit(s.objects);
  for (const a of project.assets) if (a.kind === 'symbol') visit(a.objects);
  return out;
}

/** True for a well-formed field (load sanitizer, validate). */
export function isTextField(v: unknown): v is TextField {
  if (!v || typeof v !== 'object') return false;
  const f = v as Record<string, unknown>;
  if (f.kind !== 'dynamic' && f.kind !== 'input') return false;
  if (f.variable !== undefined && (typeof f.variable !== 'string' || !VARIABLE_NAME.test(f.variable))) return false;
  if (f.kind === 'input' && f.variable === undefined) return false;
  if (f.maxChars !== undefined && (typeof f.maxChars !== 'number' || !Number.isInteger(f.maxChars) || f.maxChars < 1 || f.maxChars > TEXT_FIELD_MAX_CHARS)) return false;
  if (f.restrict !== undefined && (typeof f.restrict !== 'string' || f.restrict.length > 200 || !safeCharClass(f.restrict))) return false;
  return true;
}

/** A `restrict` that is a valid character-class body. */
export function safeCharClass(body: string): boolean {
  try {
    new RegExp(`[${body.replace(/[\]\\]/g, '\\$&')}]`);
    return true;
  } catch {
    return false;
  }
}

/** Keep only what an input field allows (restrict, then maxChars). */
export function filterFieldInput(f: TextField, text: string): string {
  let out = text;
  if (f.restrict) {
    const allowed = new RegExp(`[${f.restrict.replace(/[\]\\]/g, '\\$&')}]`);
    out = Array.from(out).filter((ch) => allowed.test(ch)).join('');
  }
  if (f.maxChars !== undefined) out = Array.from(out).slice(0, f.maxChars).join('');
  return out;
}
