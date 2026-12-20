// Generates a stress pair: one A1 sheet with 100 000 random segments,
// 20 000 labels and 6 000 identical dashes. Used to time the pipeline and to
// watch the main thread. Synthetic drawings only: no real drawing is ever committed.
//
// The new sheet drops 100 segments, adds 100, moves every dash by 1.5 pt and
// covers one area with a white mask.
//
//   node scripts/gen-stress.mjs   →  fixtures/stress-old.pdf, fixtures/stress-new.pdf
//
// Written as raw content-stream operators, without scripts/lib/pdf-writer.mjs,
// so that the bytes stay the same as the samples earlier measurements used.
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

// A1 landscape in points.
const W = 2383.94;
const H = 1683.78;

function sheet(revised) {
  // The same seed for both sheets: they differ only where `revised` says so.
  let seed = 1;
  const rnd = () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32;
  const ops = ['0.1 w'];

  for (let i = 0; i < 100000; i++) {
    const x = rnd() * W;
    const y = rnd() * H;
    const x2 = x + rnd() * 30 - 15;
    const y2 = y + rnd() * 30 - 15;
    if (revised && i % 1000 === 7) continue;
    ops.push(`${x.toFixed(2)} ${y.toFixed(2)} m ${x2.toFixed(2)} ${y2.toFixed(2)} l S`);
  }
  if (revised) {
    for (let i = 0; i < 100; i++) {
      ops.push(`${(20 + i * 23).toFixed(2)} 5 m ${(30 + i * 23).toFixed(2)} 12 l S`);
    }
  }
  // 60 rows of 100 identical dashes; the new sheet has them 1.5 pt higher.
  for (let r = 0; r < 60; r++) {
    for (let i = 0; i < 100; i++) {
      const x = 200 + i * 9;
      const y = 300 + r * 20 + (revised ? 1.5 : 0);
      ops.push(`${x} ${y} m ${x + 6} ${y} l S`);
    }
  }
  for (let i = 0; i < 20000; i++) {
    const x = rnd() * W;
    const y = rnd() * H;
    const label = String(1000 + (i % 9000));
    ops.push(`BT /F1 4 Tf ${x.toFixed(2)} ${y.toFixed(2)} Td (${label}) Tj ET`);
  }
  if (revised) ops.push('q 1 1 1 rg 1500 900 300 200 re f Q');

  const stream = ops.join('\n');
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [4 0 R] /Count 1 >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${W} ${H}] /Resources << /Font << /F1 3 0 R >> >> /Contents 5 0 R >>`,
    `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`,
  ];
  let pdf = '%PDF-1.4\n';
  const offsets = objects.map((body, i) => {
    const at = pdf.length;
    pdf += `${i + 1} 0 obj\n${body}\nendobj\n`;
    return at;
  });
  const xref = pdf.length;
  pdf +=
    'xref\n0 6\n0000000000 65535 f \n' +
    offsets.map((at) => `${String(at).padStart(10, '0')} 00000 n \n`).join('') +
    `trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(pdf, 'latin1');
}

const fixtures = {
  'stress-old.pdf': sheet(false),
  'stress-new.pdf': sheet(true),
};

const outDir = join(dirname(fileURLToPath(import.meta.url)), '..', 'fixtures');
await mkdir(outDir, { recursive: true });
for (const [name, bytes] of Object.entries(fixtures)) {
  await writeFile(join(outDir, name), bytes);
  console.log(`fixtures/${name}  ${bytes.length} bytes`);
}
