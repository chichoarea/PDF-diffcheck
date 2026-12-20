// Generates the pairs of documents used to check the flowing-text comparison
// by hand. Synthetic text only: no real document is ever committed.
//
//   node scripts/gen-docs.mjs   →  fixtures/doc-*.pdf
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { agreementPair, specificationPair, tablePair } from './lib/doc-samples.mjs';
import { buildPdf } from './lib/pdf-writer.mjs';

const out = join(dirname(fileURLToPath(import.meta.url)), '..', 'fixtures');
await mkdir(out, { recursive: true });

const agreement = agreementPair();
const specification = specificationPair();
const tables = tablePair();
const files = {
  'doc-agreement-old.pdf': agreement.old,
  'doc-agreement-new.pdf': agreement.new,
  'doc-shiyo-old.pdf': specification.old,
  'doc-shiyo-new.pdf': specification.new,
  'doc-table-old.pdf': tables.old,
  'doc-table-new.pdf': tables.new,
};
for (const [name, pages] of Object.entries(files)) {
  await writeFile(join(out, name), buildPdf(pages));
  console.log(`${name}: ${pages.length} pages`);
}
