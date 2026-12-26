// A sheet of a wooden house that says with marks which fitting holds each post,
// made up, and revised in the ways such sheets are: another mark round a post,
// one more, one less, a note put elsewhere with its leader. What each mark is
// stands in a table on the sheet itself. The marks there are smaller than on
// the drawing and drawn with a finer pen, and every post is a crossed box, as
// one of the marks is: that is how such sheets are.
import { A3, Content } from './pdf-writer.mjs';

/** What can be revised on the sheet. */
export const MARK_REVISIONS = /** @type {const} */ ([
  'markOther',
  'markOtherToo',
  'markNew',
  'markGone',
  'panelMoved',
  'noteMoved',
  'beamDashed',
  'markUnknown',
  'postNew',
]);

/** @typedef {typeof MARK_REVISIONS[number]} MarkRevision */
/**
 * `ruled`: the marks are explained in a table with rules, as they are if not
 * said, or beside their words and nothing more. `parts`: the plan, what the
 * marks are, or both, as they are if not said: many a set has them on two sheets.
 * @typedef {{ dx?: number, dy?: number, dot?: number, ruled?: boolean, words?: MarkWords, parts?: 'both' | 'plan' | 'legend' }} MarkSettings
 */
/** @typedef {{ title: string, legend: string, slim: string[], corner: string[], base: string[], panel: string[], note: string }} MarkWords */

/** @type {Record<'ja' | 'en' | 'zh', MarkWords>} */
export const MARK_WORDS = {
  ja: { title: '金物図', legend: '凡例', slim: ['引寄せ金物S', '6.2kN以上'], corner: ['コーナー金物', '10.8kN以上'], base: ['柱脚金物', '15.0kN以上'], panel: ['構造用合板', '2.5倍'], note: '火打2本以上' },
  en: { title: 'CONNECTOR PLAN', legend: 'LEGEND', slim: ['Slim hold-down', '6.2 kN min.'], corner: ['Corner bracket', '10.8 kN min.'], base: ['Post base', '15.0 kN min.'], panel: ['Plywood panel', 'factor 2.5'], note: 'TWO ANGLE BRACES' },
  zh: { title: '连接件平面图', legend: '图例', slim: ['抗拔件', '6.2kN以上'], corner: ['角部连接件', '10.8kN以上'], base: ['柱脚连接件', '15.0kN以上'], panel: ['结构胶合板', '2.5倍'], note: '水平斜撑2根以上' },
};

const FINE = 0.24;
const LINE = 0.36;
const BOLD = 0.84;

/**
 * The sheet on A3 with these revisions, printed so.
 * @param {readonly MarkRevision[]} revisions
 * @param {MarkSettings} settings
 */
export function markSheet(revisions = [], { dx = 0, dy = 0, dot = 0.12, ruled = true, words = MARK_WORDS.ja, parts = 'both' } = {}) {
  const c = new Content();
  const is = (/** @type {MarkRevision} */ revision) => revisions.includes(revision);
  const snap = (/** @type {number} */ v) => Math.round(v / dot) * dot;
  const line = (/** @type {number} */ pen, /** @type {number[]} */ ...[x0, y0, x1, y1]) => c.lineWidth(pen).line(snap(x0 + dx), snap(y0 + dy), snap(x1 + dx), snap(y1 + dy));
  const closed = (/** @type {number} */ pen, /** @type {number[][]} */ points) => points.forEach(([x, y], n) => line(pen, x, y, ...points[(n + 1) % points.length]));
  const text = (/** @type {number} */ x, /** @type {number} */ y, /** @type {number} */ size, /** @type {string} */ string) => c.text(x + dx, y + dy, size, string);

  /** @type {Record<string, (x: number, y: number, r: number, pen: number) => void>} */
  const marks = {
    slim: (x, y, r, pen) => closed(pen, [[x, y + r], [x + r, y], [x, y - r], [x - r, y]]),
    corner: (x, y, r, pen) => closed(pen, [[x - r, y + r * 0.8], [x + r, y + r * 0.8], [x, y - r]]),
    base: (x, y, r, pen) => {
      closed(pen, [[x - r, y - r], [x + r, y - r], [x + r, y + r], [x - r, y + r]]);
      line(pen, x - r, y - r, x + r, y + r);
      line(pen, x - r, y + r, x + r, y - r);
    },
    panel: (x, y, r, pen) => {
      closed(pen, [[x - r, y - r * 0.6], [x + r, y - r * 0.6], [x + r, y + r * 0.6], [x - r, y + r * 0.6]]);
      line(pen, x, y - r * 0.6, x, y + r * 0.6);
    },
    // Not in the table: a star of three strokes.
    star: (x, y, r, pen) => [0, 1, 2].forEach((n) => line(pen, x - r * Math.cos(n), y - r * Math.sin(n), x + r * Math.cos(n), y + r * Math.sin(n))),
  };

  const legend = () => {
    text(60, 742, 14, parts === 'legend' ? words.legend : words.title);
    const rows = /** @type {const} */ (['slim', 'corner', 'base', 'panel']);
    rows.forEach((mark, n) => {
      const y = 690 - 26 * n;
      // On a sheet of their own they are as large as on the plan.
      marks[mark](80, y, parts !== 'legend' ? 4 : mark === 'panel' ? 6 : 7, parts === 'legend' ? BOLD : LINE);
      text(106, y - 3, 8, words[mark][0]);
      text(ruled ? 226 : 156, y - 3, 8, words[mark][1]);
      if (ruled) line(LINE, 60, y - 13, 300, y - 13);
    });
    if (ruled) {
      line(LINE, 60, 703, 300, 703);
      for (const x of [60, 100, 220, 300]) line(LINE, x, 703, x, 703 - 26 * rows.length);
    }
  };
  if (parts === 'legend') {
    legend();
    return { ...A3, content: c };
  }

  // The posts on their grid, and the beams from one to the next.
  const at = (/** @type {number} */ i, /** @type {number} */ j) => [430 + 130 * i, 170 + 150 * j];
  for (let j = 0; j < 4; j++) {
    for (let i = 0; i < 5; i++) {
      const [x, y] = at(i, j);
      if (is('beamDashed') && i === 3 && j === 2) for (let from = 6; from < 122; from += 6) line(LINE, x + from, y, x + from + 3.6, y);
      else line(LINE, x + 6, y, x + 124, y);
    }
  }
  for (let i = 0; i < 6; i++) for (let j = 0; j < 3; j++) line(LINE, at(i, j)[0], at(i, j)[1] + 6, at(i, j)[0], at(i, j)[1] + 144);
  for (let i = 0; i < 6; i++) for (let j = 0; j < 4; j++) marks.base(...at(i, j), 3, FINE);
  if (is('postNew')) marks.base(495, 245, 3, FINE);

  const fitted = /** @type {const} */ ([
    ['slim', 0, 0], ['slim', 0, 3], ['slim', 5, 0], ['slim', 3, 0], ['corner', 5, 3], ['corner', 0, 1], ['base', 5, 1], ['base', 0, 2],
    [is('markOther') ? 'base' : 'slim', 2, 1],
    [is('markOtherToo') ? 'base' : 'slim', 4, 2],
    ...(is('markNew') ? /** @type {const} */ ([['corner', 3, 3]]) : []),
    ...(is('markGone') ? [] : /** @type {const} */ ([['slim', 1, 0]])),
  ]);
  for (const [mark, i, j] of fitted) marks[mark](...at(i, j), 7, BOLD);
  for (const [x, y] of [[495, 632], [755, 632], [is('panelMoved') ? 903 : 880, 632]]) marks.panel(x, y, 6, BOLD);
  if (is('markUnknown')) marks.star(820, 395, 6, BOLD);

  // A note, and the leader from it to a beam.
  const down = is('noteMoved') ? 46 : 0;
  text(610, 268 - down, 7, words.note);
  line(LINE, 607, 270 - down, 590, 270 - down);
  line(LINE, 590, 270 - down, 572, 250 - down);

  if (parts === 'plan') text(60, 742, 14, words.title);
  else legend();
  return { ...A3, content: c };
}

/**
 * The sheet as it was, and with all revisions, printed so.
 * @param {MarkSettings} settings
 */
export function markPair(settings = {}) {
  return { old: [markSheet([], { words: settings.words, ruled: settings.ruled })], new: [markSheet(MARK_REVISIONS, settings)] };
}
