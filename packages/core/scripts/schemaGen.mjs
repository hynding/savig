// JSON Schema generation for agents (roadmap 15 slice 4). Shared by `pnpm build:schema` and the
// test that keeps the committed schemas in step with the TypeScript types.
import { createGenerator } from 'ts-json-schema-generator';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');

export const SCHEMAS = [
  {
    file: 'shortdoc.schema.json',
    path: 'packages/core/src/dsl.ts',
    type: 'ShortDoc',
    id: 'https://savig.dev/schema/shortdoc.schema.json',
    title: 'Savig ShortDoc (the declarative JSON DSL compiled by compileShort / load_dsl)',
  },
  {
    file: 'project.schema.json',
    path: 'packages/engine/src/types.ts',
    type: 'Project',
    id: 'https://savig.dev/schema/project.schema.json',
    title: 'Savig project (project.json inside a .savig archive)',
  },
];

/** Flatten an anyOf of `$ref`s (and nested anyOfs) into its leaf schemas. */
function flatten(defs, branches) {
  const out = [];
  for (const b of branches) {
    const target = b.$ref ? defs[b.$ref.replace('#/definitions/', '')] : b;
    const alts = target && !target.properties ? (target.anyOf ?? (target.discriminator ? target.oneOf : undefined)) : undefined;
    if (alts) out.push(...flatten(defs, alts));
    else out.push(b);
  }
  return out;
}

function resolve(defs, s) {
  return s.$ref ? defs[s.$ref.replace('#/definitions/', '')] : s;
}

/** The property every branch requires and fixes with a const (e.g. `type`, `kind`), if any. */
function tagOf(defs, branches) {
  const objs = branches.map((b) => resolve(defs, b));
  if (objs.some((o) => !o || o.type !== 'object' || !o.properties)) return undefined;
  for (const key of Object.keys(objs[0].properties)) {
    if (objs.every((o) => o.required?.includes(key) && o.properties[key]?.const !== undefined)) {
      const values = objs.map((o) => o.properties[key].const);
      if (new Set(values).size === values.length) return key;
    }
  }
  return undefined;
}

/** Rewrite tagged unions as `oneOf` + `discriminator`, so a validator checks only the branch the
 *  tag names and reports errors from it alone, instead of every branch's mismatch. */
function addDiscriminators(defs, node) {
  if (Array.isArray(node)) {
    node.forEach((n) => addDiscriminators(defs, n));
    return;
  }
  if (!node || typeof node !== 'object') return;
  if (Array.isArray(node.anyOf)) {
    const flat = flatten(defs, node.anyOf);
    const tag = tagOf(defs, flat);
    if (tag) {
      delete node.anyOf;
      node.type = 'object';
      node.required = [tag];
      node.oneOf = flat;
      node.discriminator = { propertyName: tag };
    }
  }
  for (const v of Object.values(node)) addDiscriminators(defs, v);
}

export function generateSchema(spec) {
  const schema = createGenerator({
    path: join(root, spec.path),
    tsconfig: join(root, 'tsconfig.json'),
    type: spec.type,
    skipTypeCheck: true,
    topRef: true,
  }).createSchema(spec.type);
  addDiscriminators(schema.definitions, schema.definitions);
  return { $schema: schema.$schema, $id: spec.id, title: spec.title, $ref: schema.$ref, definitions: schema.definitions };
}

export function schemaPath(spec) {
  return join(root, 'packages/core/src/schema', spec.file);
}
