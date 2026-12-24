// A detail whose letters are drawn with the pen, as AutoCAD draws its line
// fonts and MicroStation all of its text. What is written there is in the
// file as well, where it can: noted in annotations (AutoCAD), or under the
// letters as text that is not painted (MicroStation).
import { A3, Content } from './pdf-writer.mjs';

const { width: W, height: H } = A3;

/** Letters on a field 4 wide and 6 high, from the lower left: strokes of points, 「x y」 each. */
const GLYPHS = {
  A: '00 26 40,12 32', B: '00 06 36 45 44 33 03,33 42 41 30 00', C: '45 36 16 05 01 10 30 41', D: '00 06 26 44 42 20 00', E: '46 06 00 40,03 33',
  F: '46 06 00,03 33', G: '45 36 16 05 01 10 30 41 43 23', H: '00 06,40 46,03 43', I: '20 26', J: '01 10 30 41 46', K: '00 06,46 02,13 40', L: '06 00 40',
  M: '00 06 23 46 40', N: '00 06 40 46', O: '10 01 05 16 36 45 41 30 10', P: '00 06 36 45 44 33 03', Q: '10 01 05 16 36 45 41 30 10,22 40', R: '00 06 36 45 44 33 03,23 40',
  S: '45 36 16 05 04 13 33 42 41 30 10 01', T: '06 46,26 20', U: '06 01 10 30 41 46', V: '06 20 46', W: '06 10 23 30 46', X: '00 46,06 40', Y: '06 23 46,23 20', Z: '06 46 00 40',
  0: '10 01 05 16 36 45 41 30 10', 1: '15 26 20,10 30', 2: '05 16 36 45 44 00 40', 3: '05 16 36 45 44 33 13,33 42 41 30 10 01', 4: '30 36 02 42', 5: '46 06 03 33 42 41 30 10 01',
  6: '45 36 16 05 01 10 30 41 42 33 03', 7: '06 46 10', 8: '13 04 05 16 36 45 44 33 13 02 01 10 30 41 42 33', 9: '01 10 30 41 45 36 16 05 04 13 43',
  "'": '26 24', '"': '16 14,36 34', '-': '13 33', '/': '00 46', '.': '20 21', ',': '21 10', '=': '02 42,04 44', '#': '10 16,30 36,02 42,04 44', ':': '21 22,24 25', '@': '32 22 23 33 31 41 45 36 16 05 01 10 40',
};
/** From one letter to the next, on the same field. */
const ADVANCE = 5;

/** A sheet that letters are drawn on, and what is said of them. */
class Lettering {
  notes = [];
  /** @param {'notes' | 'under' | 'nothing'} how */
  constructor(how) {
    this.how = how;
    this.c = new Content().lineWidth(0.5);
  }
  /** Text `size` high from (x, y), from the top of the sheet down; `says`: what AutoCAD notes of it where that is something else. */
  text(x, y, size, string, { says = string, up = false } = {}) {
    const k = size / 6;
    const at = (n, [px, py]) => (up ? [x - k * py, H - y + k * (ADVANCE * n + px)] : [x + k * (ADVANCE * n + px), H - y + k * py]);
    [...string].forEach((letter, n) => {
      for (const stroke of GLYPHS[letter]?.split(',') ?? []) {
        const points = stroke.split(' ').map((point) => at(n, [...point].map(Number)));
        this.c.raw(points.map(([px, py], m) => `${px.toFixed(3)} ${py.toFixed(3)} ${m === 0 ? 'm' : 'l'}`).join(' ') + ' S');
      }
    });
    const length = k * (ADVANCE * [...string].length - 1);
    if (this.how === 'notes') {
      // In whole points, a little larger than the text.
      const [x0, y0, x1, y1] = up ? [x - size, H - y, x, H - y + length] : [x, H - y, x + length, H - y + size];
      this.notes.push({ title: 'AutoCAD SHX Text', says, box: [Math.floor(x0 - 1.5), Math.floor(y0 - 1.5), Math.ceil(x1 + 1.5), Math.ceil(y1 + 1.5)] });
    }
    if (this.how === 'under') {
      // In a font whose letters are 0.6 of its size apart, stretched to be as long as what is drawn.
      const wide = (k * ADVANCE) / (0.6 * size);
      const matrix = up ? [0, wide, -1, 0] : [wide, 0, 0, 1];
      this.c.raw(`BT 3 Tr /F3 ${size} Tf ${matrix.map((value) => value.toFixed(4)).join(' ')} ${x} ${H - y} Tm (${string}) Tj 0 Tr ET`);
    }
    return this;
  }
  line(x0, y0, x1, y1) {
    this.c.line(x0, H - y0, x1, H - y1);
    return this;
  }
  box(x, y, w, h) {
    return this.line(x, y, x + w, y).line(x + w, y, x + w, y + h).line(x + w, y + h, x, y + h).line(x, y + h, x, y);
  }
  sheet() {
    return { ...A3, content: this.c, ...(this.notes.length > 0 ? { notes: this.notes } : {}) };
  }
}

/**
 * The foot of a steel column. Revised: a spacing (「4'-0"」), a title that went
 * to the side, a remark that is new and one that is gone, and the thickness of
 * a plate, a fraction that AutoCAD leaves out of what it notes.
 * @param {'notes' | 'under' | 'nothing'} how
 */
export function letteredSheet(how, revised = false) {
  const s = new Lettering(how);
  s.box(30, 30, W - 60, H - 60).box(W - 250, H - 110, 220, 80);
  s.box(300, 120, 60, 260).box(220, 380, 220, 24).box(160, 404, 340, 160);
  for (let k = 0; k < 16; k++) s.line(170 + 20 * k, 564, 160 + 20 * k, 576);
  for (const x of [250, 410]) s.line(x, 360, x, 500).line(x, 500, x + 14, 500);
  s.line(220, 330, 440, 330).line(214, 336, 226, 324).line(434, 336, 446, 324).text(306, 322, 9, `${revised ? "4'-6" : "4'-0"}"`);
  s.line(540, 404, 540, 564).line(534, 410, 546, 398).line(534, 570, 546, 558).text(534, 510, 9, `2'-0"`, { up: true });
  s.line(440, 392, 600, 340).line(600, 340, 610, 340);
  s.text(614, 344, 9, `PL ${revised ? '5/8' : '1/2'}"X 22" SQ.`, { says: 'PL "X 22" SQ.' });
  s.line(410, 480, 600, 450).line(600, 450, 610, 450).text(614, 454, 9, '4-3/4" ANCHOR BOLTS');
  s.line(360, 200, 600, 180).line(600, 180, 610, 180).text(614, 184, 9, 'W12X65 COLUMN');
  if (!revised) s.text(614, 560, 9, 'FIELD VERIFY');
  if (revised) s.text(614, 480, 9, 'HOOK 12" MIN.');
  s.text(revised ? 250 : 190, 640, 16, 'COLUMN BASE').text(190, 664, 8, 'SCALE: 1"=1\'-0"');
  ['S-501', 'STEEL DETAILS', 'JOB NO. 1207'].forEach((text, n) => s.text(W - 236, H - 84 + 24 * n, 9, text));
  return s.sheet();
}
