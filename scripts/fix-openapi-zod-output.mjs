import { readFile, writeFile } from 'node:fs/promises';

const outputPath = new URL('../src/generated/domestique-zod.ts', import.meta.url);

const content = await readFile(outputPath, 'utf8');

let fixed = content;

// openapi-zod currently emits an invalid namespace declaration:
//   export namespace components.schemas { ... }
// Convert it to valid nested namespaces.
fixed = fixed.replace(
  'export namespace components.schemas {',
  'export namespace components {\nexport namespace schemas {',
);

if (fixed !== content) {
  // Close both namespaces instead of one.
  fixed = fixed.replace(/\n}\n\nexport const operations =/, '\n}\n}\n\nexport const operations =');
}

// openapi-zod may emit z.record(valueType) which is Zod v3 style.
// Zod v4 requires key type + value type for this call shape.
fixed = fixed.replaceAll('z.record(z.unknown())', 'z.record(z.string(), z.unknown())');

await writeFile(outputPath, fixed, 'utf8');
