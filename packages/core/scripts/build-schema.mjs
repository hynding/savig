// Regenerate packages/core/src/schema/*.schema.json from the TypeScript types: `pnpm build:schema`.
import { writeFileSync } from 'node:fs';
import { SCHEMAS, generateSchema, schemaPath } from './schemaGen.mjs';

for (const spec of SCHEMAS) {
  writeFileSync(schemaPath(spec), `${JSON.stringify(generateSchema(spec), null, 2)}\n`);
  console.log(`Wrote ${spec.file}`);
}
