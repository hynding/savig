import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { createGroupObject, createProject } from '@savig/engine';
import { checkProjectJson, checkShortDoc, formatSchemaIssues, readablePath } from './schemaCheck';
import { templates } from './templates';
import { compileShort, decompileProject } from './dsl';
import { validateProject } from './validate';
import { addRect } from './build';
// @ts-expect-error -- plain .mjs build helper, no type declarations
import { SCHEMAS, generateSchema, schemaPath } from '../scripts/schemaGen.mjs';

const json = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;
const lines = (doc: unknown) => formatSchemaIssues(checkShortDoc(doc));

describe('schema files', () => {
  it('match the TypeScript types (run pnpm build:schema after changing them)', () => {
    for (const spec of SCHEMAS as Array<{ file: string }>) {
      const committed = JSON.parse(readFileSync(schemaPath(spec), 'utf8'));
      expect(committed, spec.file).toEqual(generateSchema(spec));
    }
  }, 30_000);
});

describe('checkShortDoc / checkProjectJson', () => {
  it('accepts every template, as a project and decompiled to a doc', () => {
    for (const t of templates) {
      const p = t.build();
      expect(checkProjectJson(json(p)), t.id).toEqual([]);
      expect(checkShortDoc(json(decompileProject(p))), t.id).toEqual([]);
    }
  });

  it('readablePath', () => {
    expect(readablePath('')).toBe('(document)');
    expect(readablePath('/objects/2/style/fill')).toBe('objects[2].style.fill');
    expect(readablePath('/a~1b/0')).toBe('a/b[0]');
  });

  it('names an unknown object type and suggests the closest', () => {
    expect(lines({ objects: [{ type: 'elipse', x: 0, y: 0, width: 1, height: 1 }] })).toBe(
      'objects[0]: unknown type "elipse"; did you mean "ellipse"? (use one of rect, ellipse, path, text, image, frames, bone, group, instance)',
    );
    expect(lines({ objects: [{ x: 0 }] })).toMatch(/^objects\[0\]: needs a "type" \(one of rect, /);
  });

  it('reports only the errors of the branch the type names', () => {
    expect(lines({ objects: [{ type: 'rect', x: 0, y: 0, width: 5 }] })).toBe('objects[0]: missing required field "height"');
  });

  it('suggests a misspelt field, or where a misplaced one belongs', () => {
    expect(lines({ objects: [{ type: 'rect', x: 0, y: 0, width: 5, height: 5, style: { fil: 'red' } }] })).toBe(
      'objects[0].style: unknown field "fil"; did you mean "fill"?',
    );
    expect(lines({ objects: [{ type: 'rect', x: 0, y: 0, width: 5, height: 5, fill: 'red' }] })).toBe(
      'objects[0]: unknown field "fill"; it goes inside "style" (style.fill)',
    );
  });

  it('explains wrong types and enum values', () => {
    expect(lines({ meta: { fps: '24' }, objects: [] })).toBe('meta.fps: must be number (got "24")');
    // A key's easing may be any name (saved eases and presets, roadmap 18), so a wrong TYPE is
    // what the schema catches; compileShort names an unknown ease.
    const easing = lines({ objects: [{ type: 'rect', x: 0, y: 0, width: 5, height: 5, animate: { x: [{ t: 0, value: 1, easing: 5 }] } }] });
    expect(easing).toMatch(/^objects\[0\]\.animate\.x\[0\]\.easing: /);
    expect(easing).toContain('(got 5)');
    expect(lines({ objects: [{ type: 'rect', x: 0, y: 0, width: 5, height: 5, blend: 'mutliply' }] })).toMatch(/blend: must be one of: .*multiply.*normal \(got "mutliply"\)/);
  });

  it('checks nested children and symbols', () => {
    const doc = {
      symbols: [{ id: 's', objects: [{ type: 'ellipse', x: 0, y: 0, width: 4 }] }],
      objects: [{ type: 'group', children: [{ type: 'instance' }] }],
    };
    expect(lines(doc)).toBe(['symbols[0].objects[0]: missing required field "height"', 'objects[0].children[0]: missing required field "symbol"'].join('\n'));
  });

  it('caps the list and checks projects', () => {
    const many = { objects: Array.from({ length: 40 }, () => ({ type: 'rect' })) };
    expect(checkShortDoc(many, 5)).toHaveLength(5);
    const p = json(createProject()) as unknown as Record<string, unknown>;
    (p.meta as Record<string, unknown>).fps = 'fast';
    expect(formatSchemaIssues(checkProjectJson(p))).toBe('meta.fps: must be number (got "fast")');
  });
});

describe('validate: object identity (roadmap 15 slice 4)', () => {
  it('flags duplicate ids and parent loops, and decompile still finishes', () => {
    let p = addRect(createProject(), { id: 'arm', x: 0, y: 0, width: 5, height: 5 }).project;
    const group = createGroupObject({ id: 'arm', anchorX: 0, anchorY: 0, zOrder: 5 });
    p = { ...p, objects: [{ ...group }, { ...p.objects[0], parentId: 'arm' }] };
    const codes = validateProject(p).map((i) => i.code);
    expect(codes).toContain('duplicate-object-id');
    expect(codes).toContain('parent-cycle');
    expect(() => decompileProject(p)).not.toThrow();
  });

  it('a clean doc has neither', () => {
    const p = compileShort({ objects: [{ type: 'group', id: 'g', children: [{ type: 'rect', id: 'r', x: 0, y: 0, width: 1, height: 1 }] }] });
    expect(validateProject(p).filter((i) => i.code === 'duplicate-object-id' || i.code === 'parent-cycle')).toEqual([]);
  });
});
