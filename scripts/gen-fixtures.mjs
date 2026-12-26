// Generates the PDFs used for manual checks.
// Synthetic drawings only: no real drawing is ever committed.
//
//   node scripts/gen-fixtures.mjs   →  fixtures/*.pdf
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { A1, A3, Content, MM, buildPdf } from './lib/pdf-writer.mjs';
import { colourPair } from './lib/colour-samples.mjs';
import { coveredPairs } from './lib/covered-samples.mjs';
import { figureSheet } from './lib/figure-samples.mjs';
import { letteredSheet } from './lib/lettering-samples.mjs';
import { housePair } from './lib/house-samples.mjs';
import { markPair } from './lib/mark-samples.mjs';
import { readmeSamples } from './lib/readme-samples.mjs';
import { notesPair, replottedPair, schedulePair } from './lib/sheet-samples.mjs';

/** A floor-plan-like sheet: frame, grid lines with bubbles, walls, dimensions. */
function planSheet(size, { revised }) {
  const c = new Content();
  const { width: W, height: H } = size;
  const margin = 10 * MM;
  c.lineWidth(1.4).rect(margin, margin, W - 2 * margin, H - 2 * margin);

  // Title block.
  const tb = { x: W - margin - 170 * MM, y: margin, w: 170 * MM, h: 30 * MM };
  c.lineWidth(0.7).rect(tb.x, tb.y, tb.w, tb.h);
  c.line(tb.x + 110 * MM, tb.y, tb.x + 110 * MM, tb.y + tb.h);
  c.text(tb.x + 4 * MM, tb.y + 18 * MM, 14, '1F FRAMING PLAN');
  c.text(tb.x + 4 * MM, tb.y + 6 * MM, 9, 'SCALE 1:100');
  c.text(tb.x + 114 * MM, tb.y + 18 * MM, 9, revised ? 'REV B' : 'REV A');
  c.text(tb.x + 114 * MM, tb.y + 6 * MM, 9, 'S-101');

  // Structural grid, 9.1 mm pitch on paper (910 mm at 1:100).
  const pitch = 9.1 * MM;
  const origin = { x: margin + 40 * MM, y: margin + 60 * MM };
  const cols = Math.floor((W - origin.x - margin - 30 * MM) / (pitch * 2));
  const rows = Math.floor((H - origin.y - margin - 30 * MM) / (pitch * 2));
  const gridW = cols * pitch * 2;
  const gridH = rows * pitch * 2;

  c.lineWidth(0.18).dash([6, 2, 1, 2]);
  for (let i = 0; i <= cols; i++) {
    const x = origin.x + i * pitch * 2;
    c.line(x, origin.y - 12 * MM, x, origin.y + gridH + 12 * MM);
  }
  for (let j = 0; j <= rows; j++) {
    const y = origin.y + j * pitch * 2;
    c.line(origin.x - 12 * MM, y, origin.x + gridW + 12 * MM, y);
  }
  c.dash([]);
  for (let i = 0; i <= cols; i++) {
    c.text(origin.x + i * pitch * 2 - 4, origin.y - 18 * MM, 8, `X${i + 1}`);
  }
  for (let j = 0; j <= rows; j++) {
    c.text(origin.x - 20 * MM, origin.y + j * pitch * 2 - 3, 8, `Y${j + 1}`);
  }

  // Outer walls (double line) and a few partitions.
  const t = 1.2 * MM;
  c.lineWidth(0.5);
  c.rect(origin.x, origin.y, gridW, gridH);
  c.rect(origin.x + t, origin.y + t, gridW - 2 * t, gridH - 2 * t);
  const midX = origin.x + Math.floor(cols / 2) * pitch * 2;
  const midY = origin.y + Math.floor(rows / 2) * pitch * 2;
  c.line(midX, origin.y, midX, origin.y + gridH);
  c.line(origin.x, midY, midX, midY);
  if (revised) {
    // Added partition.
    c.line(midX, midY + pitch * 2, origin.x + gridW, midY + pitch * 2);
  }

  // Braces: thin diagonals in some bays. One is removed in the revision.
  c.lineWidth(0.25);
  const bays = [
    [0, 0],
    [cols - 1, 0],
    [0, rows - 1],
    [cols - 1, rows - 1],
  ];
  bays.forEach(([i, j], k) => {
    if (revised && k === 2) return;
    const x = origin.x + i * pitch * 2;
    const y = origin.y + j * pitch * 2;
    c.line(x, y, x + pitch * 2, y + pitch * 2);
    c.line(x, y + pitch * 2, x + pitch * 2, y);
    c.text(x + pitch * 0.6, y + pitch * 0.9, 5, '筋かい');
  });

  // Dimension line along the bottom; one value changes in the revision.
  const dimY = origin.y - 8 * MM;
  c.lineWidth(0.18);
  c.line(origin.x, dimY, origin.x + gridW, dimY);
  for (let i = 0; i <= cols; i++) {
    const x = origin.x + i * pitch * 2;
    c.line(x, dimY - 1.5 * MM, x, dimY + 1.5 * MM);
    if (i < cols) {
      const value = revised && i === 1 ? '3640' : '1820';
      c.text(x + pitch - 8, dimY + 1.2 * MM, 6, value);
    }
  }

  // A note that only moves in the revision.
  const note = revised ? { x: origin.x + 6 * MM, y: origin.y + gridH + 20 * MM } : { x: origin.x, y: origin.y + gridH + 16 * MM };
  c.text(note.x, note.y, 7, 'NOTE: ALL DIMENSIONS IN MILLIMETRES');

  // Japanese notes: one is reworded, one only exists in the revision.
  c.text(origin.x + 120 * MM, origin.y + gridH + 16 * MM, 7, revised ? '特記なき限り耐力壁は構造用合板 t=12' : '特記なき限り耐力壁は構造用合板 t=9');
  if (revised) c.text(midX + 2 * MM, midY + pitch * 2 + 1.5 * MM, 6, '間仕切壁 新設');

  // A detail that moves as a whole in the revision: "moved only".
  const detail = revised
    ? { x: origin.x + gridW + 14 * MM, y: origin.y + 30 * MM }
    : { x: origin.x + gridW + 14 * MM, y: origin.y + 6 * MM };
  c.lineWidth(0.35);
  c.rect(detail.x, detail.y, 12 * MM, 8 * MM);
  c.line(detail.x, detail.y, detail.x + 12 * MM, detail.y + 8 * MM);
  c.curve(detail.x, detail.y + 8 * MM, detail.x + 4 * MM, detail.y + 12 * MM, detail.x + 8 * MM, detail.y + 12 * MM, detail.x + 12 * MM, detail.y + 8 * MM);

  // Things that are in the file but cannot be seen must not show up at all.
  const aside = { x: origin.x - 34 * MM, y: origin.y + gridH - 10 * MM };
  //   - a label and its underline, blanked out by a white mask in the revision
  c.lineWidth(0.25);
  c.text(aside.x, aside.y, 6, 'TEMP');
  c.line(aside.x, aside.y - 1 * MM, aside.x + 10 * MM, aside.y - 1 * MM);
  if (revised) c.mask(aside.x - 1 * MM, aside.y - 2 * MM, 13 * MM, 6 * MM);
  //   - invisible text (as a scan's OCR layer would have), only in the revision
  if (revised) c.text(aside.x, aside.y - 12 * MM, 6, 'OCR TEXT', { invisible: true });
  //   - a layer that is switched off, with different content in each version
  c.layer('work', (d) => {
    d.text(aside.x, aside.y - 20 * MM, 6, revised ? 'WORK B' : 'WORK A');
    d.line(aside.x, aside.y - 21 * MM, aside.x + (revised ? 14 : 9) * MM, aside.y - 21 * MM);
  });
  //   - content outside its clip: the revision draws more, all of it cut away
  c.clipped(aside.x, aside.y - 40 * MM, 10 * MM, 10 * MM, (d) => {
    d.line(aside.x, aside.y - 35 * MM, aside.x + (revised ? 30 : 10) * MM, aside.y - 35 * MM);
    if (revised) d.text(aside.x + 14 * MM, aside.y - 38 * MM, 6, 'CUT');
  });
  //   - one dashed line, written as a dash pattern or as separate dashes
  const dashY = aside.y - 50 * MM;
  if (revised) {
    for (let k = 0; k < 10; k++) c.line(aside.x + k * 3 * MM, dashY, aside.x + k * 3 * MM + 2 * MM, dashY);
  } else {
    c.dash([2 * MM, 1 * MM]).line(aside.x, dashY, aside.x + 29 * MM, dashY).dash([]);
  }

  // Things no rule reads, which only the pixel comparison can find: a filled
  // area that appears in the revision, and one that changes its shade.
  const fills = { x: origin.x + gridW + 14 * MM, y: origin.y + gridH - 20 * MM };
  if (revised) c.mask(fills.x, fills.y, 10 * MM, 6 * MM, [0.55, 0.55, 0.55]);
  c.mask(fills.x, fills.y - 14 * MM, 10 * MM, 6 * MM, revised ? [0.35, 0.35, 0.35] : [0.8, 0.8, 0.8]);

  // Dense hatch, to check that hairlines stay sharp when zoomed in.
  c.lineWidth(0.1);
  const hx = midX + pitch;
  const hy = origin.y + pitch;
  for (let k = 0; k < 60; k++) {
    c.line(hx + k * 0.6 * MM, hy, hx + k * 0.6 * MM + 8 * MM, hy + 8 * MM);
  }
  return { ...size, content: c };
}

/** A scanned sheet: one gray image and nothing else. The rescan has a stamp. */
function scanSheet(size, { revised }) {
  const columns = 210;
  const rows = 148;
  const gray = new Uint8Array(columns * rows).fill(246);
  const ink = (x0, y0, x1, y1, value = 40) => {
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) gray[y * columns + x] = value;
  };
  ink(10, 10, 200, 11);
  ink(10, 137, 200, 138);
  ink(10, 10, 11, 138);
  ink(199, 10, 200, 138);
  for (let k = 0; k < 6; k++) ink(30 + k * 28, 30, 31 + k * 28, 110);
  ink(30, 70, 171, 71);
  if (revised) ink(150, 116, 186, 130, 120);
  const c = new Content();
  c.image(0, 0, size.width, size.height, columns, rows, gray);
  return { ...size, content: c };
}

const layers = { layers: [{ name: 'work', on: false }] };
const fixtures = {
  'plan-old.pdf': buildPdf([planSheet(A3, { revised: false }), planSheet(A1, { revised: false })], layers),
  'plan-new.pdf': buildPdf(
    [planSheet(A3, { revised: true }), planSheet(A1, { revised: true }), planSheet(A3, { revised: true })],
    layers,
  ),
  // Tables on a sheet: compared cell by cell.
  'schedule-old.pdf': buildPdf(schedulePair().old),
  'schedule-new.pdf': buildPdf(schedulePair().new),
  // Notes on a sheet: compared by what they say.
  'notes-old.pdf': buildPdf(notesPair().old),
  'notes-new.pdf': buildPdf(notesPair().new),
  // Printed again with other pens and dashes, the tables set a little otherwise.
  'replot-old.pdf': buildPdf(replottedPair().old),
  'replot-new.pdf': buildPdf(replottedPair().new),
  // Text under a fill that can be read all the same: a sheet drawn again over
  // its own text, and fills the text shows through.
  'covered-old.pdf': buildPdf(Object.values(coveredPairs()).flatMap((pair) => pair.old)),
  'covered-new.pdf': buildPdf(Object.values(coveredPairs()).flatMap((pair) => pair.new)),
  // Five details, three of them put in their places anew; two changes in one.
  'figures-old.pdf': buildPdf([figureSheet()]),
  'figures-new.pdf': buildPdf([figureSheet(true)]),
  // Letters drawn with the pen, and what they say: under them, as MicroStation
  // puts it, and in notes, as AutoCAD does. The third page says it in one file only.
  'lettering-old.pdf': buildPdf([letteredSheet('under'), letteredSheet('notes'), letteredSheet('nothing')]),
  'lettering-new.pdf': buildPdf([letteredSheet('under', true), letteredSheet('notes', true), letteredSheet('notes', true)]),
  // The plan of a house, revised in thirteen ways.
  'house-old.pdf': buildPdf(housePair().old),
  'house-new.pdf': buildPdf(housePair().new),
  // Posts with marks round them, and a table on the sheet that says what they are.
  'marks-old.pdf': buildPdf(markPair().old),
  'marks-new.pdf': buildPdf(markPair().new),
  // Pipes and rooms in colours, which the marks have to be told apart on; the second page is black.
  'colour-old.pdf': buildPdf(colourPair().old),
  'colour-new.pdf': buildPdf(colourPair().new),
  // The plan and the contract in the pictures of the READMEs, for each language.
  ...Object.fromEntries(['ja', 'en', 'zh'].flatMap((language) => Object.entries(readmeSamples(language)).map(([name, bytes]) => [`readme-${language}-${name}.pdf`, bytes]))),
  // Nothing but pictures: compared by pixels only.
  'scan-old.pdf': buildPdf([scanSheet(A3, { revised: false })]),
  'scan-new.pdf': buildPdf([scanSheet(A3, { revised: true })]),
  // Cannot be opened without its password: must be reported in its slot.
  'locked.pdf': buildPdf([planSheet(A3, { revised: false })], { ...layers, userPassword: 'fixture' }),
  // Not a PDF at all: must be reported in its slot as unreadable.
  'broken.pdf': new TextEncoder().encode('This file only pretends to be a PDF.\n'.repeat(40)),
};

const outDir = join(dirname(fileURLToPath(import.meta.url)), '..', 'fixtures');
await mkdir(outDir, { recursive: true });
for (const [name, bytes] of Object.entries(fixtures)) {
  await writeFile(join(outDir, name), bytes);
  console.log(`fixtures/${name}  ${bytes.length} bytes`);
}
