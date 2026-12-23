// The plan of a small wooden house, made up, and revised in the ways such plans
// are: a window more, one less, one wider, a door hung on its other side, a wall
// that stands elsewhere. Each revision by itself or all of them at once, printed
// as a CAD program and a PDF printer write it: every line black and on its own,
// its ends on the dots of the printer, the dashes of a dashed line too.
import { A3, Content, MM } from './pdf-writer.mjs';

/** What can be revised on the plan. */
export const REVISIONS = /** @type {const} */ ([
  'windowWider',
  'windowGone',
  'windowNew',
  'windowMoved',
  'doorOtherHand',
  'wallShorter',
  'wallMoved',
  'postNew',
  'shaftDashed',
  'shelfThrough',
  'stairSteeper',
  'outletOther',
  'roomRenamed',
]);

/** @typedef {typeof REVISIONS[number]} Revision */
/**
 * How the plan is printed: put elsewhere on the sheet (points), at another
 * scale, lower or higher than it is drawn (`tall`: as a picture pasted into a
 * document anew), on coarser or finer dots, with the pens and dashes of
 * another setting. `words`: what is written on it, in Japanese if not said;
 * `letters`: how many times the usual size.
 * @typedef {{ dx?: number, dy?: number, scale?: number, tall?: number, dot?: number, wide?: boolean, words?: Words, letters?: number }} PrintSettings
 */

/**
 * The words of the plan: the names of its rooms, of the axes across and up,
 * and how a length is written.
 * @typedef {{ living: string, hall: string, kitchen: string, washroom: string, bath: string, entrance: string, store: string, across: (n: number) => string, up: (n: number) => string, length: (mm: number) => string }} Words
 */
/** @type {Words} */
const JAPANESE = {
  living: 'リビング',
  hall: 'ホール',
  kitchen: 'キッチン',
  washroom: '洗面室',
  bath: '浴室',
  entrance: '玄関',
  store: '納戸',
  across: (n) => `X${n}`,
  up: (n) => `Y${n}`,
  length: (mm) => mm.toLocaleString('en-US'),
};

/** The size of the house (mm); the grid it stands on is 1820 wide. */
const [WIDTH, DEPTH] = [10920, 7280];
const BAY = 1820;
/** Half a wall between its two faces; how far the cladding stands off beyond that. */
const [FACE, CLAD] = [52.5, 77];

class Plan {
  /** @param {PrintSettings} settings */
  constructor({ dx = 0, dy = 0, scale = 1, tall = 1, dot = 0.12, wide = false }) {
    this.c = new Content();
    this.scale = scale;
    const k = (MM / 50) * scale;
    this.k = k;
    this.x = (mm) => 190 * scale + dx + mm * k;
    this.y = (mm) => 180 * scale + dy + mm * k * tall;
    this.snap = (v) => Math.round(v / dot) * dot;
    this.pens = wide ? { thin: 0.36, wall: 0.84 } : { thin: 0.24, wall: 0.6 };
    this.dashes = wide ? { line: [6, 2.4], axis: [16, 3] } : { line: [4.2, 1.8], axis: [12, 3] };
  }
  /** @param {'thin' | 'wall'} pen */
  line(pen, x0, y0, x1, y1) {
    const { c, snap } = this;
    c.lineWidth(snap(this.pens[pen] * this.scale) || snap(0.12)).line(snap(this.x(x0)), snap(this.y(y0)), snap(this.x(x1)), snap(this.y(y1)));
  }
  /** Dash by dash from its first end; `fitted`: a dash at either end, as CAD draws the sides of a frame. */
  dashed(x0, y0, x1, y1, { pattern = this.dashes.line, fitted = false } = {}) {
    const [dash, gap] = pattern;
    const length = Math.hypot(x1 - x0, y1 - y0) * this.k;
    const piece = (from, to) => this.line('thin', x0 + ((x1 - x0) * from) / length, y0 + ((y1 - y0) * from) / length, x0 + ((x1 - x0) * to) / length, y0 + ((y1 - y0) * to) / length);
    const gaps = fitted ? Math.max(1, Math.floor((length - gap) / (dash + gap))) : 0;
    const end = fitted ? (length - gaps * gap - (gaps - 1) * dash) / 2 : dash;
    for (let at = 0, n = 0; at < length - 0.01; n++) {
      const to = Math.min(length, at + (n === 0 || n === gaps ? end : dash));
      piece(at, to);
      at = to + gap;
    }
  }
  /** @param {(x0: number, y0: number, x1: number, y1: number) => void} side */
  frame(x, y, width, height, side = (...ends) => this.line('thin', ...ends)) {
    side(x, y, x + width, y);
    side(x + width, y, x + width, y + height);
    side(x + width, y + height, x, y + height);
    side(x, y + height, x, y);
  }
  /** As CAD writes an arc: sixteen straight lines. */
  arc(cx, cy, r, from = 0, to = 2 * Math.PI) {
    const at = (n) => { const a = from + ((to - from) * n) / 16; return [cx + r * Math.cos(a), cy + r * Math.sin(a)]; };
    for (let n = 0; n < 16; n++) this.line('thin', ...at(n), ...at(n + 1));
  }
  text(x, y, string, size = 8) {
    this.c.text(this.x(x), this.y(y), size * this.scale, string);
  }
  /**
   * A wall along x or y, `at` across, from one end to the other, with openings
   * cut out of it; `clad`: on which side an outer wall has its cladding.
   * @param {'x' | 'y'} along
   * @param {{ from: number, wide: number, door?: { hand: 1 | -1, side: 1 | -1 } }[]} openings
   */
  wall(along, at, from, to, openings = [], clad = 0) {
    const line = (pen, u0, v0, u1, v1) => (along === 'x' ? this.line(pen, u0, at + v0, u1, at + v1) : this.line(pen, at + v0, u0, at + v1, u1));
    const faces = [-FACE, FACE, ...(clad ? [clad * CLAD] : [])];
    const ends = [from, ...openings.flatMap((one) => [one.from, one.from + one.wide]), to];
    for (let n = 0; n < ends.length; n += 2) for (const face of faces) line('wall', ends[n], face, ends[n + 1], face);
    for (const { from: a, wide, door } of openings) {
      const b = a + wide;
      for (const jamb of [a, b]) line('wall', jamb, Math.min(...faces), jamb, Math.max(...faces));
      if (!door) {
        // Two sashes that pass each other in the middle, and the sill.
        line('thin', a, -18, a + wide / 2 + 30, -18);
        line('thin', a + wide / 2 - 30, 18, b, 18);
        line('thin', a, 40, b, 40);
        continue;
      }
      const [hinge, closed] = door.hand === 1 ? [a, b] : [b, a];
      const swing = (n) => { const t = (n * Math.PI) / 32; return [hinge + (closed - hinge) * Math.sin(t), door.side * wide * Math.cos(t)]; };
      line('thin', hinge, 0, hinge, door.side * wide);
      for (let n = 0; n < 16; n++) line('thin', ...swing(n), ...swing(n + 1));
    }
  }
  post(x, y) {
    this.frame(x - FACE, y - FACE, 2 * FACE, 2 * FACE, (...ends) => this.line('wall', ...ends));
    for (const s of [1, -1]) this.line('thin', x - FACE, y - s * FACE, x + FACE, y + s * FACE);
  }
}

/**
 * The plan at 1:50 on A3, with these revisions, printed so.
 * @param {readonly Revision[]} revisions
 * @param {PrintSettings} settings
 */
export function housePlan(revisions = [], settings = {}) {
  const p = new Plan(settings);
  const { words = JAPANESE, letters = 1 } = settings;
  const is = (revision) => revisions.includes(revision);
  const window = (from, wide = 780) => ({ from, wide });
  const door = (from, side = 1, hand = 1, wide = 780) => ({ from, wide, door: { hand, side } });

  // The grid and its names.
  const beyond = 900;
  for (let n = 0; n * BAY <= WIDTH; n++) {
    p.dashed(n * BAY, -beyond, n * BAY, DEPTH + beyond, { pattern: p.dashes.axis });
    p.arc(n * BAY, DEPTH + beyond + 180, 180);
    p.text(n * BAY - 45 * letters * words.across(n).length, DEPTH + beyond + 180 - 50 * letters, words.across(n), 8 * letters);
  }
  for (let n = 0; n * BAY <= DEPTH; n++) {
    p.dashed(-beyond, n * BAY, WIDTH + beyond, n * BAY, { pattern: p.dashes.axis });
    p.arc(-beyond - 180, n * BAY, 180);
    p.text(-beyond - 180 - 45 * letters * words.up(n).length, n * BAY - 50 * letters, words.up(n), 8 * letters);
  }

  // The outer walls: to the south, the north, the west and the east.
  const [w, d] = [WIDTH - FACE, DEPTH - FACE];
  p.wall('x', 0, FACE, w, [window(1000, is('windowWider') ? 2600 : 1650), ...(is('windowGone') ? [] : [window(6200, 1650)]), window(9200)], -1);
  p.wall('x', DEPTH, FACE, w, [window(700), ...(is('windowNew') ? [window(2900)] : []), window(is('windowMoved') ? 6455 : 6000), window(9300)], 1);
  p.wall('y', 0, FACE, d, [window(2300)], -1);
  p.wall('y', WIDTH, FACE, d, [door(4300, -1, 1, 920)], 1);
  // The partitions. One of them ends in the room, one can be put elsewhere.
  const [middle, end, moved] = [5460, is('wallShorter') ? 8190 : 9100, is('wallMoved') ? 8190 : 7735];
  p.wall('x', 3640, FACE, middle - FACE, [door(3700, 1, is('doorOtherHand') ? -1 : 1)]);
  p.wall('y', middle, FACE, d, [door(1200), door(5200)]);
  p.wall('x', 3640, middle + FACE, end);
  p.line('wall', end, 3640 - FACE, end, 3640 + FACE);
  p.wall('y', moved, middle + FACE, d);
  p.wall('x', middle, middle + FACE, w, [door(6000, -1)]);
  for (let x = 0; x <= WIDTH; x += BAY) for (const y of [0, DEPTH]) p.post(x, y);
  for (const y of [1820, 3640, 5460]) for (const x of [0, middle, WIDTH]) p.post(x, y);
  if (is('postNew')) p.post(3640, 1820);

  // A shaft: a small frame. A counter, with a shelf over it.
  p.frame(4900, 6700, 430, 430, (...ends) => (is('shaftDashed') ? p.dashed(...ends, { fitted: true }) : p.line('thin', ...ends)));
  p.frame(7000, 900, 2550, 650);
  p.arc(8800, 1225, 90);
  if (is('shelfThrough')) p.line('thin', 7000, 1720, 9550, 1720);
  else p.dashed(7000, 1720, 9550, 1720);
  // The stairs, with an arrow up.
  const treads = is('stairSteeper') ? 13 : 14;
  for (let n = 0; n <= treads; n++) p.line('thin', 1000 + (2700 * n) / treads, 5700, 1000 + (2700 * n) / treads, 6600);
  for (const y of [5700, 6600]) p.line('thin', 1000, y, 3700, y);
  p.line('thin', 1100, 6150, 3600, 6150);
  for (const s of [1, -1]) p.line('thin', 3600, 6150, 3450, 6150 + s * 60);
  // The outlets; another symbol is a cross in the circle.
  for (const [x, y] of [[300, 1000], [300, 5000], [10600, 2500], [10600, 6500]]) {
    p.arc(x, y, 90);
    if (is('outletOther') && y === 5000) {
      p.line('thin', x - 90, y, x + 90, y);
      p.line('thin', x, y - 90, x, y + 90);
    } else for (const s of [1, -1]) p.line('thin', x + s * 40, y - 60, x + s * 40, y + 60);
  }
  const rooms = [[1900, 1150, words.living], [1900, 4500, words.hall], [7600, 2600, words.kitchen], [6100, 6300, words.washroom], [9300, 6300, words.bath], [8700, 4500, is('roomRenamed') ? words.store : words.entrance]];
  for (const [x, y, name] of rooms) p.text(x, y, name, 10 * letters);
  // The dimensions along the north wall.
  const ticks = [0, 3640, middle, moved, WIDTH];
  p.line('thin', 0, DEPTH + 500, WIDTH, DEPTH + 500);
  for (const x of ticks) p.line('thin', x, DEPTH + 440, x, DEPTH + 560);
  for (let n = 1; n < ticks.length; n++) p.text((ticks[n - 1] + ticks[n]) / 2 - 150 * letters, DEPTH + 530, words.length(ticks[n] - ticks[n - 1]), 7 * letters);
  const { scale = 1 } = settings;
  return { width: A3.width * Math.min(1, scale), height: A3.height * Math.min(1, scale), content: p.c };
}

/**
 * The plan as it was, and with all revisions, printed so.
 * @param {PrintSettings} settings
 */
export function housePair(settings = {}) {
  return { old: [housePlan()], new: [housePlan(REVISIONS, settings)] };
}
