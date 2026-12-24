// A sheet of five details, revised: three of them were put in their places
// anew, as happens when details are pasted into a sheet again. The footing in
// the upper right is larger, further up, and has two changes; the sill only
// went to the side; the stair is smaller. The other two stay.
import { A3, Content } from './pdf-writer.mjs';

const { width: W, height: H } = A3;

/** What is drawn of a detail, `k` times as large, its upper left corner at (x, y); from the top of the sheet down. */
class Detail {
  constructor(content, x, y, k) {
    Object.assign(this, { c: content, x, y, k });
  }
  at = (px, py) => [this.x + px * this.k, H - this.y - py * this.k];
  line = (x0, y0, x1, y1) => this.c.line(...this.at(x0, y0), ...this.at(x1, y1)) && this;
  box = (x, y, w, h) => this.line(x, y, x + w, y).line(x + w, y, x + w, y + h).line(x + w, y + h, x, y + h).line(x, y + h, x, y);
  text = (x, y, string, size = 7) => this.c.text(...this.at(x, y), size * this.k, string) && this;
  /** A dimension: its line, the two ticks, and what it says over it. */
  dimension = (x0, x1, y, says) =>
    this.line(x0, y, x1, y).line(x0 - 3, y + 3, x0 + 3, y - 3).line(x1 - 3, y + 3, x1 + 3, y - 3).text((x0 + x1) / 2 - 2 * says.length, y - 4, says);
}

/** A wall on its footing. */
function footing(d, { width = '450', bar = false } = {}) {
  d.box(130, 20, 40, 110).box(80, 130, 140, 34).line(20, 92, 130, 92).line(170, 92, 280, 92);
  for (let k = 0; k < 11; k++) d.line(22 + 10 * k, 98, 16 + 10 * k, 104);
  for (let k = 0; k < 10; k++) d.line(180 + 10 * k, 98, 174 + 10 * k, 104);
  for (let k = 0; k < 13; k++) d.line(86 + 10 * k, 170, 80 + 10 * k, 176);
  for (const x of [138, 162]) d.line(x, 26, x, 158);
  for (let y = 34; y < 130; y += 16) d.line(138, y, 162, y);
  d.dimension(80, 220, 192, width).line(190, 60, 162, 66).text(192, 62, 'D13@200').text(24, 86, 'GL');
  if (bar) d.line(86, 152, 214, 152);
  return d;
}

/** A sill with a sash on it. */
function sill(d) {
  d.box(60, 30, 26, 60).box(92, 30, 18, 60).line(40, 90, 240, 98).line(40, 104, 240, 112).line(40, 90, 40, 104).line(240, 98, 240, 112);
  for (let k = 0; k < 19; k++) d.line(44 + 10 * k, 91 + 0.4 * k, 40 + 10 * k + 9, 104 + 0.4 * k);
  d.box(60, 116, 60, 70);
  for (let k = 0; k < 7; k++) d.line(60, 126 + 9 * k, 120, 118 + 9 * k);
  return d.line(150, 60, 110, 66).text(152, 62, 'サッシ').line(190, 80, 180, 95).text(192, 80, '水切').text(130, 150, '防水紙');
}

/** A gutter under the edge of a roof. */
function eaves(d) {
  d.line(20, 130, 220, 40).line(20, 140, 220, 50).line(20, 130, 20, 140).line(220, 40, 220, 50);
  for (let k = 0; k < 18; k++) d.line(30 + 10 * k, 125.5 - 4.5 * k, 34 + 10 * k, 133.7 - 4.5 * k);
  d.box(6, 146, 24, 18).line(12, 146, 12, 160).line(24, 146, 24, 160).box(110, 104, 100, 14);
  for (let k = 0; k < 9; k++) d.line(114 + 10 * k, 118, 120 + 10 * k, 104);
  return d.dimension(20, 110, 184, '600').line(60, 160, 30, 154).text(62, 162, '軒樋').text(140, 134, '軒天');
}

/** A step of a stair. */
function step(d) {
  for (let k = 0; k < 5; k++) {
    d.line(30 + 44 * k, 160 - 26 * k, 30 + 44 * k, 134 - 26 * k).line(30 + 44 * k, 134 - 26 * k, 74 + 44 * k, 134 - 26 * k);
    d.line(30 + 44 * k, 138 - 26 * k, 74 + 44 * k, 138 - 26 * k).line(66 + 44 * k, 134 - 26 * k, 66 + 44 * k, 138 - 26 * k);
    for (let n = 0; n < 4; n++) d.line(34 + 44 * k + 9 * n, 142 - 26 * k, 38 + 44 * k + 9 * n, 148 - 26 * k);
  }
  return d.line(50, 176, 270, 46).dimension(30, 74, 186, '260').text(78, 150, '踏板').text(150, 112, '蹴込板').line(148, 110, 120, 104);
}

/** The sheet as it was, or revised; `changed`: with the two changes, or only put in place anew. */
export function figureSheet(revised = false, changed = revised) {
  const c = new Content().lineWidth(0.4);
  const at = (x, y, k = 1) => new Detail(c, x, y, k);
  const title = (x, y, name) => c.text(x, H - y, 11, name);
  footing(at(70, 90));
  title(150, 330, '基礎詳細図');
  footing(revised ? at(566, 60, 1.14) : at(600, 90), changed ? { width: '500', bar: true } : {});
  title(680, 330, '布基礎詳細図');
  sill(revised ? at(118, 430) : at(70, 430));
  title(150, 670, '窓台詳細図');
  (revised ? step(at(630, 452, 0.88)) : step(at(600, 430)));
  title(680, 670, '階段詳細図');
  eaves(at(340, 250));
  title(400, 480, '軒先詳細図');
  ['A-31', '詳細図', '縮尺 1:20'].forEach((text, n) => c.text(W - 200, 92 - 20 * n, 9, text));
  c.rect(30, 30, W - 60, H - 60).rect(W - 215, 40, 175, 70);
  return { ...A3, content: c };
}
