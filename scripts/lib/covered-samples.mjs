// Sheets on which text lies under a fill painted later, each as it was and
// revised, to see what can be read there all the same (src/core/visibility.ts):
//
// redrawn: as a document program puts out a drawing it was handed. First every
// text, so that the file can be searched; then a white sheet over all of it;
// then the drawing, its letters as outlines. What is read on the paper are the
// outlines, what they say is only in the text below. A text the office had
// covered lies below as well, and is drawn nowhere.
//
// highlighted: fills that let the text under them show (blend modes, as
// circuit diagrams have them), beside a white patch that does cover an old
// value, with the new one written over it.
import { A3, Content } from './pdf-writer.mjs';

const { width: W, height: H } = A3;

/** Letters five dots wide and seven high, a row after the other from the top. */
const DOTS = {
  0: '01110 10001 10011 10101 11001 10001 01110', 1: '00100 01100 00100 00100 00100 00100 01110', 2: '01110 10001 00001 00110 01000 10000 11111',
  3: '11110 00001 00001 01110 00001 00001 11110', 4: '00010 00110 01010 10010 11111 00010 00010', 5: '11111 10000 11110 00001 00001 10001 01110',
  6: '00110 01000 10000 11110 10001 10001 01110', 7: '11111 00001 00010 00100 01000 01000 01000', 8: '01110 10001 10001 01110 10001 10001 01110',
  9: '01110 10001 10001 01111 00001 00010 01100', A: '01110 10001 10001 11111 10001 10001 10001', B: '11110 10001 10001 11110 10001 10001 11110',
  C: '01110 10001 10000 10000 10000 10001 01110', D: '11110 10001 10001 10001 10001 10001 11110', E: '11111 10000 10000 11110 10000 10000 11111',
  G: '01110 10001 10000 10111 10001 10001 01110', H: '10001 10001 10001 11111 10001 10001 10001', L: '10000 10000 10000 10000 10000 10000 11111',
  N: '10001 11001 10101 10011 10001 10001 10001', O: '01110 10001 10001 10001 10001 10001 01110', P: '11110 10001 10001 11110 10000 10000 10000',
  R: '11110 10001 10001 11110 10100 10010 10001', S: '01111 10000 10000 01110 00001 00001 11110', T: '11111 00100 00100 00100 00100 00100 00100',
  U: '10001 10001 10001 10001 10001 10001 01110', V: '10001 10001 10001 10001 10001 01010 00100', '-': '00000 00000 00000 11111 00000 00000 00000', '.': '00000 00000 00000 00000 00000 01100 01100',
};

/** A text as filled outlines, where Courier would set it: a letter is 0.6 of the size wide. */
function outlined(c, x, y, size, string, angle = 0) {
  const [cos, sin] = [Math.cos((angle * Math.PI) / 180), Math.sin((angle * Math.PI) / 180)];
  const dot = (0.5 * size) / 5;
  const point = (u, v) => `${(x + u * cos - v * sin).toFixed(3)} ${(y + u * sin + v * cos).toFixed(3)}`;
  [...string].forEach((letter, i) => {
    if (letter === ' ') return;
    const runs = DOTS[letter].split(' ').flatMap((row, down) => [...row.matchAll(/1+/g)].map(({ 0: { length }, index }) => [index, index + length, 6 - down]));
    const left = (0.6 * i + 0.05) * size;
    c.raw(runs.map(([from, to, up]) => {
      const [u0, u1, v0, v1] = [left + from * dot, left + to * dot, up * dot, (up + 1) * dot];
      return `${point(u0, v0)} m ${point(u1, v0)} l ${point(u1, v1)} l ${point(u0, v1)} l h`;
    }).join(' ') + ' f');
  });
}

function redrawn(isNew) {
  const c = new Content().lineWidth(0.5);
  /** @type {[number, number, number, string, number?][]} */
  const texts = [
    [150, 700, 14, 'GROUND LEVEL'], [150, 600, 9, isNew ? '1350' : '1200'], [300, 600, 9, '2400'], [450, 600, 9, '900'], [600, 600, 9, '3150'],
    [150, 420, 9, 'B-1'], [300, 420, 9, 'B-2'], [450, 420, 9, 'G-10'], [600, 420, 9, '347.05'], [130, 470, 9, '4500', 90], [700, 480, 9, 'SLOPE 1.5', 30],
    [860, 90, 9, 'SCALE 1-100'], [860, 60, 12, 'S-04'],
  ];
  for (const [x, y, size, string, angle = 0] of texts) c.text(x, y, size, string, { mono: true, angle });
  // The office covered this one before the sheet was handed on: nobody can read it.
  c.text(300, 300, 9, isNew ? 'HOLD' : 'NOT CLEAR', { mono: true });
  c.mask(15, 15, W - 30, H - 30);
  for (const [x, y, size, string, angle = 0] of texts) outlined(c, x, y, size, string, angle);
  c.rect(150, 440, 560, 140).line(290, 440, 290, 580).line(440, 440, 440, 580).line(590, 440, 590, 580).rect(840, 40, 300, 80).line(840, 80, 1140, 80);
  return { width: W, height: H, content: c };
}

function highlighted(isNew) {
  const c = new Content().lineWidth(0.5);
  c.text(200, 600, 9, isNew ? 'VDD 1.8V' : 'VDD 1.5V').text(200, 580, 9, 'VSS').text(200, 560, 9, 'RESET').line(200, 540, 300, 540);
  c.blended('Darken', () => c.mask(180, 520, 160, 110, [1, 1, 0.7]));
  c.text(500, 600, 9, isNew ? 'C12 100nF' : 'C12 47nF').blended('Multiply', () => c.mask(480, 580, 120, 40, [0.8, 1, 0.8]));
  c.text(200, 300, 9, 'R7 10k');
  if (isNew) c.mask(195, 295, 60, 14).text(200, 300, 9, 'R7 22k');
  return { width: W, height: H, content: c };
}

/** For every kind of sheet the older one and the newer one, as pages for buildPdf. */
export const coveredPairs = () => ({
  redrawn: { old: [redrawn(false)], new: [redrawn(true)] },
  highlighted: { old: [highlighted(false)], new: [highlighted(true)] },
});
