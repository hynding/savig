import { describe, expect, it } from 'vitest';
import { createProject, createSceneObject, textFieldObjects, type Project, type TextAsset } from '@savig/engine';
import { renderSvgDocument } from '@savig/services/export/renderDocument';
import { applyTextFields, clearTextFields } from './frame';

function project(): Project {
  const p = createProject();
  const base = { kind: 'text' as const, name: 'T', fontSize: 10, fill: '#000' };
  p.assets = [
    { ...base, id: 'dyn', content: 'Hi {name}!', field: { kind: 'dynamic' } } as TextAsset,
    { ...base, id: 'inp', name: 'Your name', content: 'Ann', field: { kind: 'input', variable: 'name', maxChars: 4 } } as TextAsset,
  ];
  p.objects = [createSceneObject('dyn', { id: 'd', zOrder: 0 }), createSceneObject('inp', { id: 'i', zOrder: 1 })];
  return p;
}

function mount(p: Project) {
  document.body.innerHTML = renderSvgDocument(p);
  const nodes = new Map<string, Element>();
  document.querySelectorAll('[data-savig-object]').forEach((n) => nodes.set(n.getAttribute('data-savig-object')!, n));
  return nodes;
}

describe('applyTextFields', () => {
  it('static documents show the initial text', () => {
    mount(project());
    expect(document.querySelector('[data-savig-object="d"] text')!.textContent).toBe('Hi Ann!');
  });
  it('fills dynamic fields from vars and gives input fields a typing box that sets the variable', () => {
    const p = project();
    const nodes = mount(p);
    const fields = textFieldObjects(p);
    const vars = new Map<string, string>([['name', 'Bo']]);
    const typed: [string, string][] = [];
    applyTextFields(nodes, fields, vars, (k, v) => typed.push([k, v]));
    expect(document.querySelector('[data-savig-object="d"] text')!.textContent).toBe('Hi Bo!');
    const box = document.querySelector('[data-savig-object="i"] foreignObject input') as HTMLInputElement;
    expect(box.value).toBe('Bo');
    expect(box.maxLength).toBe(4);
    box.value = 'Cyrilx';
    box.dispatchEvent(new Event('input'));
    expect(typed).toEqual([['name', 'Cyri']]);
    // Repainting with the same vars keeps the same nodes (no rebuild churn).
    const before = document.querySelector('[data-savig-object="d"] text');
    applyTextFields(nodes, fields, vars, () => {});
    expect(document.querySelector('[data-savig-object="d"] text')).toBe(before);
    clearTextFields(nodes, fields);
    expect(document.querySelector('foreignObject')).toBeNull();
    expect(document.querySelector('[data-savig-object="d"] text')!.textContent).toBe('Hi {name}!');
  });
});
