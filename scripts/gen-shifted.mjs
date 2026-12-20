// Generates a pair of sheets where the new one is the old one moved as a whole,
// with two real changes. Used to check that a shifted page reports only those.
// Synthetic drawings only: no real drawing is ever committed.
//
//   node scripts/gen-shifted.mjs   →  fixtures/shifted-old.pdf, fixtures/shifted-new.pdf
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { A3, Content, buildPdf } from './lib/pdf-writer.mjs';

/** Grid, hatching, dash-dot lines, curves, a mask and labels, all offset by (dx, dy). */
function sheet(dx, dy, revised) {
  const c = new Content();
  c.lineWidth(0.5);
  for (let i = 0; i < 8; i++) {
    c.line(100 + i * 120 + dx, 100 + dy, 100 + i * 120 + dx, 700 + dy);
    c.text(95 + i * 120 + dx, 80 + dy, 9, `X${i + 1}`);
  }
  for (let j = 0; j < 6; j++) {
    c.line(100 + dx, 100 + j * 120 + dy, 940 + dx, 100 + j * 120 + dy);
    c.text(70 + dx, 97 + j * 120 + dy, 9, `Y${j + 1}`);
  }
  // Dense hatching.
  c.lineWidth(0.25);
  for (let k = 0; k < 40; k++) c.line(120 + k * 7.3 + dx, 130 + dy, 220 + k * 7.3 + dx, 330 + dy);
  // Dash-dot lines.
  c.lineWidth(0.18).dash([6, 2, 1, 2]);
  for (let k = 0; k < 10; k++) c.line(500 + dx, 420 + k * 9.1 + dy, 900 + dx, 470 + k * 9.1 + dy);
  c.dash([]).lineWidth(0.35);
  for (let k = 0; k < 12; k++) {
    c.curve(520 + k * 20 + dx, 150 + dy, 540 + k * 20 + dx, 250 + dy, 600 + k * 20 + dx, 250 + dy, 620 + k * 20 + dx, 150 + dy);
  }
  c.mask(300 + dx, 560 + dy, 80, 40, [0.7, 0.7, 0.7]);
  // The two real changes: a dimension and one more fill.
  c.text(400 + dx, 400 + dy, 8, revised ? '1820' : '910');
  c.text(600 + dx, 300 + dy, 8, '筋かい');
  c.text(250 + dx, 640 + dy, 10, 'ROTATED NOTE', { angle: 30 });
  if (revised) c.mask(700 + dx, 600 + dy, 30, 20, [0.4, 0.4, 0.4]);
  return buildPdf([{ ...A3, content: c }]);
}

const fixtures = {
  'shifted-old.pdf': sheet(0, 0, false),
  'shifted-new.pdf': sheet(30.37, -19.63, true),
};

const outDir = join(dirname(fileURLToPath(import.meta.url)), '..', 'fixtures');
await mkdir(outDir, { recursive: true });
for (const [name, bytes] of Object.entries(fixtures)) {
  await writeFile(join(outDir, name), bytes);
  console.log(`fixtures/${name}  ${bytes.length} bytes`);
}
