/** Schema checks with pointed errors (roadmap 15 slice 4, spec 2026-12-12-agent-tooling). The
 *  JSON Schemas in ./schema are generated from the TypeScript types (`pnpm build:schema`); this
 *  turns a validator's raw output into a short list an agent can act on: where (a readable path
 *  like `objects[2].style.fill`), what is wrong, and how to fix it. */
import Ajv, { type ErrorObject } from 'ajv';
import shortDocSchema from './schema/shortdoc.schema.json';
import projectSchema from './schema/project.schema.json';

export interface SchemaIssue {
  /** Where, as a readable path: `objects[2].style.fill`, or `(document)` for the root. */
  path: string;
  message: string;
}

type Json = Record<string, unknown>;
type Schema = { definitions: Record<string, Json> } & Json;

const ajv = new Ajv({ allErrors: true, discriminator: true, strict: false, verbose: true });
const validators = {
  shortdoc: { fn: ajv.compile(shortDocSchema), schema: shortDocSchema as unknown as Schema },
  project: { fn: ajv.compile(projectSchema), schema: projectSchema as unknown as Schema },
};

/** `/objects/2/style/fill` -> `objects[2].style.fill`. */
export function readablePath(pointer: string): string {
  if (!pointer) return '(document)';
  return pointer
    .split('/')
    .slice(1)
    .map((p) => p.replace(/~1/g, '/').replace(/~0/g, '~'))
    .reduce((acc, p) => (/^\d+$/.test(p) ? `${acc}[${p}]` : acc ? `${acc}.${p}` : p), '');
}

function deref(schema: Schema, s: Json | undefined): Json | undefined {
  let cur = s;
  for (let i = 0; cur && typeof cur.$ref === 'string' && i < 20; i++) {
    cur = schema.definitions[(cur.$ref as string).replace('#/definitions/', '')];
  }
  return cur;
}

function levenshtein(a: string, b: string): number {
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array<number>(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
  }
  return d[a.length][b.length];
}

function closest(word: string, options: string[]): string | undefined {
  const lower = word.toLowerCase();
  let best: string | undefined;
  let bestD = Infinity;
  for (const o of options) {
    const dist = o.toLowerCase() === lower ? 0 : levenshtein(lower, o.toLowerCase());
    if (dist < bestD) {
      best = o;
      bestD = dist;
    }
  }
  return best !== undefined && bestD <= Math.max(1, Math.floor(word.length / 3)) ? best : undefined;
}

function describeValue(v: unknown): string {
  if (v === null) return 'null';
  if (Array.isArray(v)) return 'an array';
  if (typeof v === 'string') return `"${v.length > 30 ? `${v.slice(0, 27)}…` : v}"`;
  if (typeof v === 'object') return 'an object';
  return String(v);
}

const list = (values: unknown[]): string => {
  const shown = values.slice(0, 16).map((v) => (typeof v === 'string' ? v : JSON.stringify(v)));
  return shown.join(', ') + (values.length > 16 ? ', …' : '');
};

function unknownField(schema: Schema, e: ErrorObject): string {
  const field = (e.params as { additionalProperty: string }).additionalProperty;
  const parent = deref(schema, e.parentSchema as Json | undefined);
  const props = (parent?.properties ?? {}) as Record<string, Json>;
  const names = Object.keys(props);
  const near = closest(field, names);
  if (near) return `unknown field "${field}"; did you mean "${near}"?`;
  // A field that belongs one level down, e.g. `fill` written on a shape instead of in `style`.
  for (const [name, sub] of Object.entries(props)) {
    const inner = deref(schema, sub);
    if (inner?.properties && field in (inner.properties as Json)) return `unknown field "${field}"; it goes inside "${name}" (${name}.${field})`;
  }
  return `unknown field "${field}" (allowed: ${list(names)})`;
}

function tagValues(schema: Schema, e: ErrorObject, tag: string): unknown[] {
  const branches = ((e.parentSchema as Json | undefined)?.oneOf ?? []) as Json[];
  return branches.map((b) => ((deref(schema, b)?.properties as Record<string, Json> | undefined)?.[tag] as Json | undefined)?.const).filter((v) => v !== undefined);
}

function messageFor(schema: Schema, e: ErrorObject, data: unknown): string {
  const p = e.params as Record<string, unknown>;
  switch (e.keyword) {
    case 'additionalProperties':
      return unknownField(schema, e);
    case 'required': {
      const missing = p.missingProperty as string;
      const disc = (e.parentSchema as Json | undefined)?.discriminator as { propertyName?: string } | undefined;
      if (disc?.propertyName === missing) return `needs a "${missing}" (one of ${list(tagValues(schema, e, missing))})`;
      return `missing required field "${missing}"`;
    }
    case 'type':
      return `must be ${p.type as string} (got ${describeValue(data)})`;
    case 'enum':
      return `must be one of ${list(p.allowedValues as unknown[])} (got ${describeValue(data)})`;
    case 'const':
      return `must be ${JSON.stringify(p.allowedValue)} (got ${describeValue(data)})`;
    case 'discriminator': {
      const tag = p.tag as string;
      const values = tagValues(schema, e, tag);
      if (p.error === 'tag') return `needs a "${tag}" (one of ${list(values)})`;
      const near = typeof p.tagValue === 'string' ? closest(p.tagValue, values.filter((v): v is string => typeof v === 'string')) : undefined;
      return `unknown ${tag} ${describeValue(p.tagValue)}${near ? `; did you mean "${near}"?` : ''} (use one of ${list(values)})`;
    }
    default:
      return e.message ?? e.keyword;
  }
}

function valueAt(data: unknown, pointer: string): unknown {
  let cur = data;
  for (const part of pointer.split('/').slice(1)) {
    if (cur === null || typeof cur !== 'object') return undefined;
    cur = (cur as Record<string, unknown>)[part.replace(/~1/g, '/').replace(/~0/g, '~')];
  }
  return cur;
}

/** Collapse an `anyOf` failure (and its branches' complaints at the same spot) into one line that
 *  lists what would have been accepted. */
function anyOfMessage(errors: ErrorObject[], data: unknown): string {
  const values: unknown[] = [];
  const types = new Set<string>();
  for (const e of errors) {
    const p = e.params as Record<string, unknown>;
    if (e.keyword === 'enum') values.push(...(p.allowedValues as unknown[]));
    else if (e.keyword === 'const') values.push(p.allowedValue);
    else if (e.keyword === 'type') types.add(p.type === 'array' ? 'an array' : p.type === 'object' ? 'an object' : `a ${p.type as string}`);
  }
  const parts = [...(values.length ? [list([...new Set(values)])] : []), ...[...types].filter((t) => !(values.length && t === 'a string'))];
  return parts.length ? `must be one of: ${parts.join(', or ')} (got ${describeValue(data)})` : `doesn't match any allowed form (got ${describeValue(data)})`;
}

function check(kind: keyof typeof validators, data: unknown, max: number): SchemaIssue[] {
  const { fn, schema } = validators[kind];
  if (fn(data)) return [];
  const errors = fn.errors ?? [];
  const anyOfAt = new Set(errors.filter((e) => e.keyword === 'anyOf').map((e) => e.instancePath));
  const issues: SchemaIssue[] = [];
  const seen = new Set<string>();
  const push = (path: string, message: string): void => {
    const key = `${path}\u0000${message}`;
    if (seen.has(key)) return;
    seen.add(key);
    issues.push({ path: readablePath(path), message });
  };
  for (const e of errors) {
    if (e.keyword === 'oneOf' || e.keyword === 'if') continue; // the discriminator reports these
    if (anyOfAt.has(e.instancePath)) {
      if (e.keyword === 'anyOf') push(e.instancePath, anyOfMessage(errors.filter((x) => x.instancePath === e.instancePath), valueAt(data, e.instancePath)));
      continue;
    }
    push(e.instancePath, messageFor(schema, e, valueAt(data, e.instancePath)));
  }
  return issues.slice(0, max);
}

/** Check a ShortDoc (the `load_dsl` / `compileShort` JSON) against its schema. Empty = valid. */
export function checkShortDoc(doc: unknown, max = 25): SchemaIssue[] {
  return check('shortdoc', doc, max);
}

/** Check a project (a .savig's `project.json`, after migration) against its schema. */
export function checkProjectJson(project: unknown, max = 25): SchemaIssue[] {
  return check('project', project, max);
}

/** One issue per line: `objects[2].style.fill: must be string (got 12)`. */
export function formatSchemaIssues(issues: SchemaIssue[]): string {
  return issues.map((i) => `${i.path}: ${i.message}`).join('\n');
}

export { shortDocSchema, projectSchema };
