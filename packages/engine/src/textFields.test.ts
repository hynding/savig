import { describe, expect, it } from 'vitest';
import { createProject, createSceneObject } from './project';
import { createSession } from './script/session';
import { filterFieldInput, initialTextFieldVars, isTextField, textFieldDisplay, textFieldObjects, textFieldPlaceholders, withFieldDisplay } from './textFields';
import type { Project, TextAsset } from './types';

const t = (over: Partial<TextAsset>): TextAsset => ({ id: 'a', kind: 'text', name: 'T', content: 'Score: {score}', fontSize: 10, fill: '#000', ...over });

function project(): Project {
  const p = createProject();
  p.assets = [
    t({ id: 'dyn', field: { kind: 'dynamic' } }),
    t({ id: 'inp', content: 'Ann', field: { kind: 'input', variable: 'name' } }),
  ];
  p.objects = [createSceneObject('dyn', { id: 'd', zOrder: 0 }), createSceneObject('inp', { id: 'i', zOrder: 1 })];
  p.interactions = { variables: [{ name: 'score', initial: 3 }], handlers: [] };
  return p;
}

describe('text fields', () => {
  it('fills placeholders and shows input variables', () => {
    const vars = new Map<string, string | number>([['score', 12.5], ['name', 'Bo']]);
    expect(textFieldDisplay(t({ field: { kind: 'dynamic' } }), vars)).toBe('Score: 12.5');
    expect(textFieldDisplay(t({ field: { kind: 'dynamic' } }), new Map())).toBe('Score: ');
    expect(textFieldDisplay(t({ content: 'x', field: { kind: 'input', variable: 'name' } }), vars)).toBe('Bo');
    expect(textFieldDisplay(t({ content: 'x', field: { kind: 'input', variable: 'nope' } }), vars)).toBe('x');
    expect(textFieldDisplay(t({}), vars)).toBe('Score: {score}');
    expect(textFieldPlaceholders('{a} {b} {a}')).toEqual(['a', 'b']);
  });
  it('starts sessions with declared initials and input fields’ own text, and setVar notifies', () => {
    const p = project();
    expect(initialTextFieldVars(p)).toEqual(new Map<string, unknown>([['score', 3], ['name', 'Ann']]));
    const s = createSession(p, { play() {}, pause() {}, seek() {}, now: () => 0, random: () => 0, warn() {} });
    expect(s.vars().get('name')).toBe('Ann');
    let n = 0;
    s.onChange(() => n++);
    s.setVar('name', 'Cy');
    s.setVar('name', 'Cy');
    expect(s.vars().get('name')).toBe('Cy');
    expect(n).toBe(1);
    expect([...textFieldObjects(p).keys()]).toEqual(['d', 'i']);
  });
  it('validates and filters input', () => {
    expect(isTextField({ kind: 'input', variable: 'a1', maxChars: 3, restrict: '0-9' })).toBe(true);
    expect(isTextField({ kind: 'input' })).toBe(false);
    expect(isTextField({ kind: 'dynamic', variable: '1bad' })).toBe(false);
    expect(isTextField({ kind: 'input', variable: 'a', maxChars: 0 })).toBe(false);
    expect(filterFieldInput({ kind: 'input', variable: 'a', maxChars: 3, restrict: '0-9' }, 'a1b234')).toBe('123');
    expect(filterFieldInput({ kind: 'input', variable: 'a', restrict: 'a-z]' }, 'ab]C')).toBe('ab]');
  });
  it('a shown copy drops baked breaks and template styles', () => {
    const a = t({ width: 50, breaks: [3], styles: [{ start: 0, end: 2, bold: true }], field: { kind: 'dynamic' } });
    const shown = withFieldDisplay(a, 'Score: 9');
    expect(shown.breaks).toBeUndefined();
    expect(shown.styles).toBeUndefined();
    expect(withFieldDisplay(a, a.content)).toBe(a);
  });
});
