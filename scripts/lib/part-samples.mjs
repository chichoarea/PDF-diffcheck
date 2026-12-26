// The drawing of a machine part, made up, before and after a revision: a shaft
// holder with a flange, seen from the front and cut along A-A, with its
// dimensions, fits, surfaces, notes and title block, as a CAD program prints it.
// The revision is one an engineer would make: the shaft was pressed in and is
// now held by a key, so there is a keyway, a looser fit and a note on it; two
// bolts more; and an edge that was chamfered is rounded. What is written is what
// is drawn, at 1:1, in both versions.
import { A3, Content, MM } from './pdf-writer.mjs';

/**
 * `edge`: how the edge of the flange is written, chamfered and rounded.
 * `notes`: their heading, those there were, the one that is new.
 * `block`: the labels of the title block and what stands under them.
 * @typedef {{
 *   phi: string, section: string, holes: (count: number) => string, edge: [string, string],
 *   notes: { heading: string, before: string[], added: string },
 *   tolerances: { heading: string, columns: [string, string], to: string },
 *   block: Record<'name' | 'number' | 'material' | 'finish' | 'scale' | 'projection' | 'sheet' | 'revision', [label: string, value: string]>,
 * }} PartWords
 */

/** @type {Record<'ja' | 'en' | 'zh', PartWords>} */
export const PART_WORDS = {
  ja: {
    phi: 'φ',
    section: 'A-A',
    holes: (count) => `${count}-φ11 通し`,
    edge: ['C5', 'R5'],
    notes: {
      heading: '注記',
      before: ['指示なき寸法公差は右表による', '指示なき角部は C0.5 とする', '取付けは六角穴付きボルト M10'],
      added: 'キー溝の深さは 3.8 (JIS B 1301)',
    },
    tolerances: { heading: '普通公差 JIS B 0405-m', columns: ['寸法の区分', '許容差'], to: '～' },
    block: {
      name: ['品名', 'シャフトホルダ'], number: ['図番', 'SH-050-01'], material: ['材質', 'S45C'], finish: ['表面処理', '四三酸化鉄皮膜'],
      scale: ['尺度', '1:1'], projection: ['投影法', ''], sheet: ['用紙', 'A3'], revision: ['改訂', ''],
    },
  },
  en: {
    phi: 'Ø',
    section: 'SECTION A-A',
    holes: (count) => `${count}X Ø11 THRU`,
    edge: ['5 x 45°', 'R5'],
    notes: {
      heading: 'NOTES',
      before: ['TOLERANCES AS TABLE UNLESS STATED', 'BREAK SHARP EDGES 0.5 x 45°', 'FIX WITH M10 SOCKET HEAD SCREWS'],
      added: 'KEYWAY 3.8 DEEP, FOR 14 x 9 KEY',
    },
    tolerances: { heading: 'TOLERANCES ISO 2768-m', columns: ['DIMENSION', 'LIMITS'], to: ' - ' },
    block: {
      name: ['TITLE', 'SHAFT HOLDER'], number: ['DWG NO.', 'SH-050-01'], material: ['MATERIAL', 'C45 STEEL'], finish: ['FINISH', 'BLACK OXIDE'],
      scale: ['SCALE', '1:1'], projection: ['PROJECTION', ''], sheet: ['SIZE', 'A3'], revision: ['REV', ''],
    },
  },
  zh: {
    phi: 'Φ',
    section: 'A-A',
    holes: (count) => `${count}-Φ11 通孔`,
    edge: ['C5', 'R5'],
    notes: {
      heading: '技术要求',
      before: ['未注尺寸公差按右表', '未注倒角 C0.5,去毛刺', '安装用内六角圆柱头螺钉 M10'],
      added: '键槽深 3.8,按 GB/T 1095',
    },
    tolerances: { heading: '未注公差 GB/T 1804-m', columns: ['尺寸分段', '极限偏差'], to: '～' },
    block: {
      name: ['名称', '轴支座'], number: ['图号', 'SH-050-01'], material: ['材料', '45 钢'], finish: ['表面处理', '发黑'],
      scale: ['比例', '1:1'], projection: ['投影', ''], sheet: ['图幅', 'A3'], revision: ['版本', ''],
    },
  },
};

/** Pens (mm): what is cut or seen, and all else. */
const THICK = 0.5;
const THIN = 0.2;
/** Letters (points): dimensions; notes and tables; the values of the title block; labels. */
const [DIM, NOTE, VALUE, LABEL] = [13, 14, 16, 10.5];
/** Dashes (mm): of a centre line, of a hidden one. */
const CHAIN = [9, 1.2, 1.2, 1.2];
const HIDDEN = [2.6, 1.2];

// The part (mm): radii, and lengths along the shaft from its front face.
const R = { flange: 75, bolts: 60, spigot: 50, boss: 45, recess: 31, bore: 25, bolt: 5.5 };
const Z = { spigot: 6, flange: 24, recess: 44, end: 58 };
/** The flange is cut flat below, so far from the middle. */
const FLAT = 65;
/** Its edge is chamfered, then rounded, by as much. */
const EDGE = 5;
/** Half its width, and how far its roof is from the middle. */
const KEYWAY = { half: 7, roof: R.bore + 3.8 };

/** How wide Helvetica sets a letter, in thousandths of its size; 556 where not said. */
const WIDTHS = Object.entries({ 191: "'", 222: 'ijl', 278: ' .,:;/ftI', 333: '-()r', 500: 'cksvxyzJ', 611: 'FTZ', 667: 'ABEKPSVXY', 722: 'CDHNRUw', 778: 'GOQ', 833: 'Mm', 944: 'W' });
const widthOf = (/** @type {string} */ string) => [...string].reduce((sum, letter) => sum + (letter > '~' ? 1 : Number(WIDTHS.find(([, letters]) => letters.includes(letter))?.[0] ?? 556) / 1000), 0);

const rad = (/** @type {number} */ degrees) => (degrees * Math.PI) / 180;
/** @typedef {[x: number, y: number]} Point */
/** @type {(r: number, degrees: number) => Point} */
const polar = (r, degrees) => [r * Math.cos(rad(degrees)), r * Math.sin(rad(degrees))];

/** Draws in millimetres round an origin of its own, one for each view. */
class View {
  /** @param {Content} c @param {number} x @param {number} y */
  constructor(c, x, y) {
    this.c = c;
    this.at = (/** @type {Point} */ [u, v]) => `${((x + u) * MM).toFixed(3)} ${((y + v) * MM).toFixed(3)}`;
    this.origin = [x, y];
  }
  /** @param {number} pen @param {string} path @param {number[]} dashes */
  stroke(pen, path, dashes = []) {
    this.c.lineWidth(pen * MM).dash(dashes.map((d) => d * MM)).raw(`${path} S`);
  }
  /** @param {number} pen @param {Point[]} points */
  lines(pen, points, { closed = false, dashes = /** @type {number[]} */ ([]) } = {}) {
    this.stroke(pen, points.map((p, i) => `${this.at(p)} ${i ? 'l' : 'm'}`).join(' ') + (closed ? ' h' : ''), dashes);
  }
  /** An arc about a point, in as few Bézier curves as keep it round. @param {number} pen @param {Point} centre */
  arc(pen, [cx, cy], /** @type {number} */ r, from = 0, to = 360, /** @type {number[]} */ dashes = []) {
    const count = Math.ceil((to - from) / 90);
    const step = (to - from) / count;
    const k = (4 / 3) * Math.tan(rad(step) / 4);
    const on = (/** @type {number} */ a, along = 0) => {
      const [x, y] = polar(r, a);
      return this.at([cx + x - along * y, cy + y + along * x]);
    };
    let path = `${on(from)} m`;
    for (let i = 0; i < count; i++) path += ` ${on(from + i * step, k)} ${on(from + (i + 1) * step, -k)} ${on(from + (i + 1) * step)} c`;
    this.stroke(pen, to - from === 360 ? `${path} h` : path, dashes);
  }
  /** A line of text by its start, middle or end; each kind of letters in its own font. */
  text(/** @type {Point} */ [x, y], /** @type {number} */ size, /** @type {string} */ string, { angle = 0, align = 0 } = {}) {
    const [dx, dy] = polar(1, angle);
    let along = (-align * widthOf(string) * size) / MM;
    for (const run of string.match(/[ -~]+|[^ -~]+/g) ?? []) {
      this.c.text((this.origin[0] + x + along * dx) * MM, (this.origin[1] + y + along * dy) * MM, size, run, { angle });
      along += (widthOf(run) * size) / MM;
    }
  }
  /** A filled arrowhead, its tip here, pointing so. */
  arrow(/** @type {Point} */ [x, y], /** @type {number} */ degrees) {
    const [dx, dy] = polar(3.2, degrees);
    const side = (/** @type {number} */ s) => this.at([x - dx - s * dy * 0.17, y - dy + s * dx * 0.17]);
    this.c.lineWidth(THIN * MM).dash([]).raw(`${this.at([x, y])} m ${side(1)} l ${side(-1)} l h B`);
  }
  /** From what it points at to where its text stands, on a shelf so long, to the left below nought. */
  leader(/** @type {Point} */ tip, /** @type {Point} */ knee, /** @type {number} */ shelf) {
    this.lines(THIN, [tip, knee, [knee[0] + shelf, knee[1]]]);
    this.arrow(tip, (Math.atan2(tip[1] - knee[1], tip[0] - knee[0]) * 180) / Math.PI);
  }
  /** A dimension across, over its line; `outside`: too short for a second arrow within. */
  across(/** @type {number} */ x0, /** @type {number} */ x1, /** @type {number} */ y, /** @type {string} */ string, { outside = false } = {}) {
    this.lines(THIN, [[outside ? x0 - 8 : x0, y], [x1, y]]);
    this.arrow([x0, y], outside ? 0 : 180);
    if (!outside) this.arrow([x1, y], 0);
    if (string) this.text([(x0 + x1) / 2, y + 1], DIM, string, { align: 0.5 });
  }
  /** A dimension upwards, read from the right, left of its line. */
  upwards(/** @type {number} */ x, /** @type {number} */ y0, /** @type {number} */ y1, /** @type {string} */ string, middle = (y0 + y1) / 2) {
    this.lines(THIN, [[x, y0], [x, y1]]);
    this.arrow([x, y0], -90);
    this.arrow([x, y1], 90);
    this.text([x - 1, middle], DIM, string, { angle: 90, align: 0.5 });
  }
  /** The mark of a machined surface, its tip on it. */
  surface(/** @type {Point} */ [x, y], /** @type {string} */ string, angle = 0) {
    const [dx, dy] = polar(1, angle);
    const to = (/** @type {number} */ u, /** @type {number} */ v) => /** @type {Point} */ ([x + u * dx - v * dy, y + u * dy + v * dx]);
    const bar = (widthOf(string) * DIM) / MM + 1.5;
    this.lines(THIN, [to(-2.3, 4), to(0, 0), to(4.6, 8), ...(string ? [to(4.6 + bar, 8)] : [])]);
    this.lines(THIN, [to(-2.3, 4), to(2.3, 4)]);
    if (string) this.text(to(5, 3.7), DIM, string, { angle });
  }
  /** Hatching at 45°, of what lies within these points. */
  hatch(/** @type {Point[]} */ points, pitch = 3.6) {
    const offs = points.map(([x, y]) => y - x);
    for (let n = Math.ceil(Math.min(...offs) / pitch); n * pitch < Math.max(...offs); n++) {
      const off = n * pitch + 0.01; // never through a corner
      const cuts = points.flatMap((p, i) => {
        const q = points[(i + 1) % points.length];
        const [a, b] = [p[1] - p[0] - off, q[1] - q[0] - off];
        return a * b < 0 ? [p[0] + ((q[0] - p[0]) * a) / (a - b)] : [];
      }).sort((a, b) => a - b);
      for (let i = 0; i + 1 < cuts.length; i += 2) this.lines(THIN, [[cuts[i], cuts[i] + off], [cuts[i + 1], cuts[i + 1] + off]]);
    }
  }
}

/** Seen from the front. @param {View} v @param {PartWords} words @param {boolean} revised */
function front(v, words, revised) {
  const { phi, holes } = words;
  // The outline, flat below; the spigot; the boss behind it; the bore.
  const corner = (Math.asin(-FLAT / R.flange) * 180) / Math.PI;
  const half = Math.sqrt(R.flange ** 2 - FLAT ** 2);
  v.arc(THICK, [0, 0], R.flange, corner, 180 - corner);
  v.lines(THICK, [[-half, -FLAT], [half, -FLAT]]);
  v.arc(THICK, [0, 0], R.spigot);
  v.arc(THIN, [0, 0], R.boss, 0, 360, HIDDEN);
  v.lines(THIN, [[0, 82], [0, -70]], { dashes: CHAIN });
  // The bore is drawn in both as it is beside the keyway, and closed on top where there is none.
  const { half: key, roof } = KEYWAY;
  const side = (Math.acos(key / R.bore) * 180) / Math.PI;
  const foot = Math.sqrt(R.bore ** 2 - key ** 2);
  v.arc(THICK, [0, 0], R.bore, 180 - side, 360 + side);
  if (revised) {
    v.lines(THICK, [[-key, foot], [-key, roof], [key, roof], [key, foot]]);
    for (const s of [1, -1]) v.lines(THIN, [[s * key, roof + 0.8], [s * key, 33.2]]);
    // Too wide to stand over its line, where the centre line is: beside it.
    v.across(-key, key, 32, '');
    v.text([key + 1.4, 30.4], DIM, '14 JS9');
  } else v.arc(THICK, [0, 0], R.bore, side, 180 - side);

  // The bolts, 60° apart where there are six.
  v.arc(THIN, [0, 0], R.bolts, 0, 360, CHAIN);
  for (const a of [60, 120, 240, 300]) v.lines(THIN, [polar(R.bolts - 8.5, a), polar(a === 240 ? 87 : R.bolts + 8.5, a)]);
  for (const a of revised ? [0, 60, 120, 180, 240, 300] : [60, 120, 240, 300]) v.arc(THICK, polar(R.bolts, a), R.bolt);

  // The centre lines, and where it is cut: through a bolt hole to the middle, and down.
  v.lines(THIN, [[-87, 0], [82, 0]], { dashes: CHAIN });
  v.lines(THIN, [polar(5, 120), polar(77, 120)], { dashes: CHAIN });
  v.lines(THICK, [polar(77, 120), polar(85, 120)]);
  v.lines(THICK, [polar(5, 120), [0, 0], [0, -5]]);
  v.lines(THICK, [[0, -70], [0, -78]]);
  for (const [[x, y], towards] of /** @type {[Point, number][]} */ ([[polar(84, 120), 210], [[0, -77], 180]])) {
    const [dx, dy] = polar(9, towards);
    v.lines(THIN, [[x, y], [x + dx, y + dy]]);
    v.arrow([x + dx, y + dy], towards);
    v.text([x + dx * 1.35, y + dy * 1.35 - 2], VALUE, 'A', { align: 0.5 });
  }

  // Its dimensions.
  const [hx, hy] = polar(R.bolts, 60);
  const [ex, ey] = polar(R.bolt, 50);
  v.leader([hx + ex, hy + ey], [54, 80], (widthOf(holes(6)) * DIM) / MM + 3);
  v.text([55, 81.2], DIM, holes(revised ? 6 : 4));
  v.text([55, 75.4], DIM, 'PCD 120');
  v.leader(polar(R.flange, 24), [84, 37], 17);
  v.text([86, 38.2], DIM, `${phi}150`);
  v.lines(THIN, [[half + 1, -FLAT], [91, -FLAT]]);
  v.lines(THIN, [[82, 0], [91, 0]]);
  v.upwards(89, -FLAT, 0, '65');
  v.arc(THIN, [0, 0], 85, 180, 240);
  v.arrow(polar(85, 180), 91);
  v.arrow(polar(85, 240), -31);
  v.text([polar(88, 212)[0], polar(88, 212)[1] - 2], DIM, '60°', { align: 1 });
}

/** Cut along A-A: to the right along the shaft. @param {View} v @param {PartWords} words @param {boolean} revised */
function section(v, words, revised) {
  const { phi, edge } = words;
  const top = R.flange;
  /** The edge of the flange, from its rim to its back. @type {Point[]} */
  const rim = revised
    ? Array.from({ length: 13 }, (_, i) => { const [x, y] = polar(EDGE, 90 - i * 7.5); return [Z.flange - EDGE + x, top - EDGE + y]; })
    : [[Z.flange - EDGE, top], [Z.flange, top - EDGE]];
  const [low, high] = [R.bolts - R.bolt, R.bolts + R.bolt];
  v.hatch([[Z.spigot, high], [Z.spigot, top], ...rim, [Z.flange, high]]);
  v.hatch([[0, R.bore], [0, R.spigot], [Z.spigot, R.spigot], [Z.spigot, low], [Z.flange, low], [Z.flange, R.boss], [Z.end, R.boss], [Z.end, R.recess], [Z.recess, R.recess], [Z.recess, R.bore]]);
  v.hatch([[0, -R.bore], [0, -R.spigot], [Z.spigot, -R.spigot], [Z.spigot, -FLAT], [Z.flange, -FLAT], [Z.flange, -R.boss], [Z.end, -R.boss], [Z.end, -R.recess], [Z.recess, -R.recess], [Z.recess, -R.bore]]);

  // The outline, the edge by itself, the hole, the bore and its recess.
  v.lines(THICK, [[Z.flange, top - EDGE], [Z.flange, R.boss], [Z.end, R.boss], [Z.end, -R.boss], [Z.flange, -R.boss], [Z.flange, -FLAT], [Z.spigot, -FLAT], [Z.spigot, -R.spigot], [0, -R.spigot], [0, R.spigot], [Z.spigot, R.spigot], [Z.spigot, top], [Z.flange - EDGE, top]]);
  if (revised) v.arc(THICK, [Z.flange - EDGE, top - EDGE], EDGE, 0, 90);
  else v.lines(THICK, rim);
  for (const y of [low, high]) v.lines(THICK, [[Z.spigot, y], [Z.flange, y]]);
  for (const s of [1, -1]) {
    v.lines(THICK, [[0, s * R.bore], [Z.recess, s * R.bore]]);
    v.lines(THICK, [[Z.recess, s * R.recess], [Z.end, s * R.recess]]);
  }
  v.lines(THICK, [[Z.recess, -R.recess], [Z.recess, R.recess]]);
  v.lines(THIN, [[-6, 0], [Z.end + 6, 0]], { dashes: CHAIN });
  v.lines(THIN, [[Z.spigot - 1.5, R.bolts], [Z.flange + 4, R.bolts]], { dashes: CHAIN });

  // Across the shaft: to the left the bore and the spigot, to the right the recess and the boss.
  const sides = /** @type {[r: number, from: number, x: number, text: string][]} */ ([
    [R.bore, 0, -13, `${phi}50 ${revised ? 'H7' : 'P7'}`],
    [R.spigot, 0, -25, `${phi}100 h7`],
    [R.recess, Z.end, Z.end + 12, `${phi}62`],
    [R.boss, Z.end, Z.end + 23, `${phi}90`],
  ]);
  for (const [r, from, x, text] of sides) {
    const way = Math.sign(x - from);
    for (const s of [1, -1]) v.lines(THIN, [[from + way, s * r], [x + 2 * way, s * r]]);
    // Beside the centre line, not across it.
    v.upwards(x, -r, r, text, from === 0 ? 10 : 8);
  }
  // Along the shaft.
  for (const [x, y, to] of [[0, -R.spigot, -88], [Z.spigot, -FLAT, -78], [Z.flange, -FLAT, -78], [Z.end, -R.boss, -88]]) v.lines(THIN, [[x, y - 1], [x, to]]);
  v.across(0, Z.spigot, -76, '6', { outside: true });
  v.across(Z.spigot, Z.flange, -76, '18');
  v.across(0, Z.end, -86, '58');
  v.across(Z.recess, Z.end, 12, '14');

  // The edge.
  const [mx, my] = revised ? polar(EDGE, 35) : [EDGE / 2, EDGE / 2];
  v.leader([Z.flange - EDGE + mx, top - EDGE + my], [Z.flange + 9, 82], (widthOf(edge[0]) * DIM) / MM + 3);
  v.text([Z.flange + 10.5, 83.2], DIM, edge[revised ? 1 : 0]);

  // The surfaces; the bore as datum B, and the face of the flange square to it.
  v.surface([16, -R.bore], 'Ra 1.6');
  v.surface([Z.spigot, 53], 'Ra 3.2', 90);
  const [bx, by] = [-13, -R.bore - 2];
  v.c.raw(`${v.at([bx, by + 2])} m ${v.at([bx - 2, by - 1.4])} l ${v.at([bx + 2, by - 1.4])} l h f`);
  v.lines(THIN, [[bx, by - 1.4], [bx, by - 6]]);
  v.lines(THIN, [[bx - 3.5, by - 6], [bx + 3.5, by - 6], [bx + 3.5, by - 13], [bx - 3.5, by - 13]], { closed: true });
  v.text([bx, by - 11.2], DIM, 'B', { align: 0.5 });
  v.lines(THIN, [[Z.spigot, top + 1], [Z.spigot, top + 10]]);
  const [fx, fy] = [-41, top + 3];
  v.lines(THIN, [[fx, fy], [fx + 33, fy], [fx + 33, fy + 8], [fx, fy + 8]], { closed: true });
  for (const x of [8, 25]) v.lines(THIN, [[fx + x, fy], [fx + x, fy + 8]]);
  v.lines(THIN, [[fx + 1.7, fy + 2], [fx + 6.3, fy + 2]]);
  v.lines(THIN, [[fx + 4, fy + 2], [fx + 4, fy + 6.2]]);
  v.text([fx + 16.5, fy + 2.4], DIM, '0.02', { align: 0.5 });
  v.text([fx + 29, fy + 2.4], DIM, 'B', { align: 0.5 });
  v.lines(THIN, [[fx + 33, fy + 4], [Z.spigot, fy + 4]]);
  v.arrow([Z.spigot, fy + 4], 0);
  v.text([Z.end / 2, 96], VALUE + 2, words.section, { align: 0.5 });
}

/** Notes, tolerances and title block along the lower edge. @param {View} v @param {PartWords} words @param {boolean} revised */
function lettering(v, words, revised) {
  const { notes, tolerances, block } = words;
  v.text([18, 71], VALUE, notes.heading);
  [...notes.before, ...(revised ? [notes.added] : [])].forEach((note, i) => {
    v.text([18, 60 - i * 11.5], NOTE, `${i + 1}.`);
    v.text([25, 60 - i * 11.5], NOTE, note);
  });

  const [left, width, row, first] = [152, 70, 10, 62];
  v.text([left, first + 3], NOTE, tolerances.heading);
  const rows = [tolerances.columns, ...[['0.5', '6', '0.1'], ['6', '30', '0.2'], ['30', '120', '0.3'], ['120', '400', '0.5']].map(([from, to, limit]) => [`${from}${tolerances.to}${to}`, `±${limit}`])];
  for (let i = 0; i <= rows.length; i++) v.lines(THIN, [[left, first - i * row], [left + width, first - i * row]]);
  for (const x of [0, 40, width]) v.lines(THIN, [[left + x, first], [left + x, first - rows.length * row]]);
  rows.forEach((cells, i) => cells.forEach((cell, j) => v.text([left + [20, 55][j], first - i * row - 6.7], NOTE - 1, cell, { align: 0.5 })));

  const [x0, y0, high] = [232, 10, 17];
  const cells = /** @type {const} */ ([
    ['scale', 0, 0, 36], ['projection', 36, 0, 56], ['sheet', 92, 0, 40], ['revision', 132, 0, 46],
    ['material', 0, 1, 72], ['finish', 72, 1, 106],
    ['name', 0, 2, 106], ['number', 106, 2, 72],
  ]);
  for (const [cell, x, y, wide] of cells) {
    const [label, value] = block[cell];
    const [u, w] = [x0 + x, y0 + y * high];
    if (x > 0) v.lines(THIN, [[u, w], [u, w + high]]);
    v.text([u + 2, w + high - 5], LABEL, label);
    v.text([u + wide / 2, w + 3.2], VALUE, cell === 'revision' ? (revised ? 'B' : 'A') : value, { align: 0.5 });
  }
  for (const y of [1, 2]) v.lines(THIN, [[x0, y0 + y * high], [410, y0 + y * high]]);
  v.lines(THICK, [[x0, y0], [x0, y0 + 3 * high], [410, y0 + 3 * high]]);
  // Third angle: a cone from its narrow end, on the side it is seen from.
  const [px, py] = [x0 + 36 + 20, y0 + 6.2];
  for (const r of [2.2, 4.2]) v.arc(THIN, [px, py], r);
  v.lines(THIN, [[px + 10, py - 2.2], [px + 10, py + 2.2], [px + 20, py + 4.2], [px + 20, py - 4.2]], { closed: true });
  v.lines(THIN, [[px - 5.5, py], [px + 22, py]], { dashes: [3, 0.8, 0.8, 0.8] });
  v.lines(THIN, [[px, py - 5.4], [px, py + 5.4]], { dashes: [3, 0.8, 0.8, 0.8] });
}

/** @param {'ja' | 'en' | 'zh'} language @param {boolean} revised */
function part(language, revised) {
  const words = PART_WORDS[language];
  const c = new Content();
  const sheet = new View(c, 0, 0);
  sheet.lines(THICK, [[10, 10], [410, 10], [410, 287], [10, 287]], { closed: true });
  front(new View(c, 116, 177), words, revised);
  section(new View(c, 292, 177), words, revised);
  // All other surfaces.
  sheet.surface([370, 268], 'Ra 6.3');
  sheet.text([393, 270], VALUE, '(');
  sheet.surface([398.5, 269], '');
  sheet.text([404, 270], VALUE, ')');
  lettering(sheet, words, revised);
  return { ...A3, content: c };
}

/** The drawing as it was, and revised. @param {'ja' | 'en' | 'zh'} language */
export function partPair(language) {
  return { old: [part(language, false)], new: [part(language, true)] };
}
