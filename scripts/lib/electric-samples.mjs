// The lighting and power plan of an office floor, made up, and revised in the
// ways such plans are: a light of another kind, a socket more, an outlet less,
// a sign put elsewhere, another circuit, more load, a room renamed. What each
// symbol is stands in the legend on the sheet, there a little smaller and with
// a finer pen. The building is drawn thin, the services over it with a thicker
// pen, and the wiring stops short of what it joins, as CAD people draw it.
import { A3, Content } from './pdf-writer.mjs';

/** @typedef {'light' | 'down' | 'emergency' | 'exit' | 'socket' | 'data' | 'smoke' | 'switch' | 'board'} Symbol */
/** @typedef {'office1' | 'office2' | 'meeting' | 'visitors' | 'corridor' | 'store' | 'changing' | 'pantry' | 'women' | 'men' | 'stair' | 'riser'} Room */
/**
 * `symbols`: what each is and its rating; `circuits`: its number, what it
 * feeds, its load. `across`, `up`: the names of the axes.
 * @typedef {{
 *   figure: [string, string], legend: string, heads: string[], symbols: Record<Symbol, [string, string]>, rooms: Record<Room, string>,
 *   across: string[], up: string[], panel: string, circuitHeads: string[], circuits: [string, string, string][],
 *   notes: string[], block: [string, string][],
 * }} ElectricWords
 */

/** @type {Record<'ja' | 'en' | 'zh', ElectricWords>} */
export const ELECTRIC_WORDS = {
  ja: {
    figure: ['3階 電灯・コンセント設備平面図', 'S=1:100'],
    legend: '凡例',
    heads: ['記号', '名称', '仕様'],
    symbols: {
      light: ['LEDベースライト', '40W'],
      down: ['ダウンライト', 'LED 13W'],
      emergency: ['非常灯', '電池内蔵形'],
      exit: ['避難口誘導灯', 'B級'],
      socket: ['2口コンセント', '15A 125V'],
      data: ['情報コンセント', 'Cat6'],
      smoke: ['煙感知器', '光電式2種'],
      switch: ['埋込スイッチ', '1P 15A'],
      board: ['分電盤', 'L-3'],
    },
    rooms: { office1: '事務室1', office2: '事務室2', meeting: '会議室', visitors: '応接室', corridor: '廊下', store: '倉庫', changing: '更衣室', pantry: '給湯室', women: '女子便所', men: '男子便所', stair: '階段', riser: 'EPS' },
    across: ['X1', 'X2', 'X3', 'X4', 'X5'],
    up: ['Y1', 'Y2', 'Y3', 'Y4'],
    panel: '分電盤 L-3 回路表',
    circuitHeads: ['回路', '負荷名称', '容量'],
    circuits: [
      ['L1', '事務室1 照明', '600VA'], ['L2', '事務室2 照明', '480VA'], ['L3', '会議室・応接室 照明', '360VA'], ['L4', '廊下・便所 照明', '320VA'],
      ['C1', '事務室1 コンセント', '1,500VA'], ['C2', '事務室1 床コンセント', '900VA'], ['C3', '事務室2 コンセント', '1,350VA'], ['C4', '会議室 コンセント', '900VA'], ['C5', '応接室 コンセント', '600VA'], ['C6', '給湯室 コンセント', '1,200VA'],
    ],
    notes: ['特記', '配線は特記なき限り EM-EEF 2.0-3C', 'スイッチの取付高さは FL+1,200', 'コンセントの取付高さは FL+300', '天井高さは特記なき限り 2,700'],
    block: [['工事名称', '港町オフィスビル 改修工事'], ['図面名称', '3階 電灯・コンセント設備図'], ['図面番号', 'E-05'], ['縮尺', '1:100'], ['改訂', 'A']],
  },
  en: {
    figure: ['LEVEL 3 LIGHTING AND POWER PLAN', 'SCALE 1:100'],
    legend: 'LEGEND',
    heads: ['SYMBOL', 'DESCRIPTION', 'RATING'],
    symbols: {
      light: ['LED batten', '40 W'],
      down: ['LED downlight', '13 W'],
      emergency: ['Emergency light', 'Battery, 3 h'],
      exit: ['Exit sign', 'Maintained'],
      socket: ['Twin socket outlet', '13 A'],
      data: ['Data outlet', 'Cat 6'],
      smoke: ['Smoke detector', 'Optical'],
      switch: ['Light switch', '10 A'],
      board: ['Distribution board', 'DB-3'],
    },
    rooms: { office1: 'OFFICE 1', office2: 'OFFICE 2', meeting: 'MEETING', visitors: 'BOARDROOM', corridor: 'CORRIDOR', store: 'STORE', changing: 'CHANGING', pantry: 'KITCHEN', women: 'WC (F)', men: 'WC (M)', stair: 'STAIR', riser: 'RISER' },
    across: ['1', '2', '3', '4', '5'],
    up: ['A', 'B', 'C', 'D'],
    panel: 'DISTRIBUTION BOARD DB-3',
    circuitHeads: ['CCT', 'SERVES', 'LOAD'],
    circuits: [
      ['L1', 'Office 1 lighting', '600 VA'], ['L2', 'Office 2 lighting', '480 VA'], ['L3', 'Meeting, boardroom ltg', '360 VA'], ['L4', 'Corridor, WC lighting', '320 VA'],
      ['P1', 'Office 1 sockets', '1500 VA'], ['P2', 'Office 1 floor boxes', '900 VA'], ['P3', 'Office 2 sockets', '1350 VA'], ['P4', 'Meeting sockets', '900 VA'], ['P5', 'Boardroom sockets', '600 VA'], ['P6', 'Kitchen sockets', '1200 VA'],
    ],
    notes: ['NOTES', 'Wiring in LSF cable unless noted', 'Switches 1200 mm above floor', 'Sockets 300 mm above floor', 'Ceiling height 2700 mm unless noted'],
    block: [['PROJECT', 'Harbour office refurbishment'], ['TITLE', 'Lighting and power, level 3'], ['DRAWING', 'E-105'], ['SCALE', '1:100'], ['REV', 'A']],
  },
  zh: {
    figure: ['三层照明插座平面图', '1:100'],
    legend: '图例',
    heads: ['符号', '名称', '规格'],
    symbols: {
      light: ['LED格栅灯', '40W'],
      down: ['LED筒灯', '13W'],
      emergency: ['应急照明灯', '自带蓄电池'],
      exit: ['安全出口标志灯', '3W'],
      socket: ['单相五孔插座', '250V 10A'],
      data: ['信息插座', '六类'],
      smoke: ['感烟探测器', '点型光电式'],
      switch: ['单联单控开关', '250V 10A'],
      board: ['照明配电箱', 'AL3'],
    },
    rooms: { office1: '办公室1', office2: '办公室2', meeting: '会议室', visitors: '接待室', corridor: '走廊', store: '储藏室', changing: '更衣室', pantry: '茶水间', women: '女卫生间', men: '男卫生间', stair: '楼梯间', riser: '强电井' },
    across: ['1', '2', '3', '4', '5'],
    up: ['A', 'B', 'C', 'D'],
    panel: '配电箱 AL3 回路表',
    circuitHeads: ['回路', '用途', '负荷'],
    circuits: [
      ['WL1', '办公室1 照明', '600W'], ['WL2', '办公室2 照明', '480W'], ['WL3', '会议室、接待室照明', '360W'], ['WL4', '走廊、卫生间照明', '320W'],
      ['WX1', '办公室1 插座', '1500W'], ['WX2', '办公室1 地面插座', '900W'], ['WX3', '办公室2 插座', '1350W'], ['WX4', '会议室 插座', '900W'], ['WX5', '接待室 插座', '600W'], ['WX6', '茶水间 插座', '1200W'],
    ],
    notes: ['说明', '照明线路穿 JDG20 管在吊顶内敷设', '开关底边距地 1.3m', '插座底边距地 0.3m', '未注明的吊顶高度为 2.7m'],
    block: [['工程名称', '港湾办公楼改造工程'], ['图名', '三层照明插座平面图'], ['图号', '电施-05'], ['比例', '1:100'], ['版本', 'A']],
  },
};

/** How wide Helvetica sets a letter, of its size; only as exact as a sample needs. */
const wide = (/** @type {string} */ letter) => (/[mMW]/.test(letter) ? 0.85 : /[A-HK-VX-Z+]/.test(letter) ? 0.68 : /[Iiljt.,:;'()fr\- ]/.test(letter) ? 0.29 : 0.55);
const widthOf = (/** @type {string} */ string) => [...string].reduce((sum, letter) => sum + (letter > '~' ? 1 : wide(letter)), 0);

const [THIN, WALL, WIRE, MARK, FRAME] = [0.24, 0.48, 0.48, 0.96, 1.2];
/** In the legend the symbols are so much smaller, and their pen is finer. */
const [SMALLER, FINER] = [0.85, 0.72];
/** Points on paper to a millimetre of the building at 1:100, and where its first axes cross. */
const K = 72 / 25.4 / 100;
const [LEFT, FOOT] = [130, 128];
const AXES = { across: [0, 6500, 13000, 19500, 26000], up: [0, 8100, 11100, 19200] };
/** Half a column, an outer wall and a partition. */
const [COLUMN, OUTER, INNER] = [350, 100, 50];
/** The wiring stops so far from what it joins (points). */
const SHORT = 3.5;

/** @typedef {{ from: number, wide: number, door?: { hand: 1 | -1, side: 1 | -1 } }} Opening */

/** @param {ElectricWords} words @param {'ja' | 'en' | 'zh'} language @param {boolean} revised */
function electricSheet(words, language, revised) {
  const c = new Content();
  const { width: W, height: H } = A3;
  const X = (/** @type {number} */ mm) => LEFT + mm * K;
  const Y = (/** @type {number} */ mm) => FOOT + mm * K;
  const line = (/** @type {number} */ pen, /** @type {number[]} */ ...[x0, y0, x1, y1]) => c.lineWidth(pen).line(x0, y0, x1, y1);
  const path = (/** @type {number} */ pen, /** @type {number[][]} */ points) => points.slice(1).forEach(([x, y], n) => line(pen, points[n][0], points[n][1], x, y));
  const box = (/** @type {number} */ pen, /** @type {number[]} */ ...[x, y, w, h]) => path(pen, [[x, y], [x + w, y], [x + w, y + h], [x, y + h], [x, y]]);
  const oval = (/** @type {number} */ pen, /** @type {number[]} */ ...[x, y, a, b = a]) => {
    const [p, q] = [a * 0.5523, b * 0.5523];
    c.lineWidth(pen);
    c.curve(x + a, y, x + a, y + q, x + p, y + b, x, y + b).curve(x, y + b, x - p, y + b, x - a, y + q, x - a, y);
    c.curve(x - a, y, x - a, y - q, x - p, y - b, x, y - b).curve(x, y - b, x + p, y - b, x + a, y - q, x + a, y);
  };
  /** Both kinds of letters on one line, each run of them in its own font. */
  const text = (/** @type {number} */ x, /** @type {number} */ y, /** @type {number} */ size, /** @type {string} */ string) => {
    for (const run of string.match(/[ -~]+|[^ -~]+/g) ?? []) {
      c.text(x, y, size, run);
      x += size * widthOf(run);
    }
  };
  const middle = (/** @type {number} */ x, /** @type {number} */ y, /** @type {number} */ size, /** @type {string} */ string) => text(x - (size * widthOf(string)) / 2, y, size, string);

  // --- The symbols, each round its middle; `k`: how large, `pen`: how thick. ---
  /** @type {Record<Symbol, (x: number, y: number, k: number, pen: number) => void>} */
  const symbols = {
    light: (x, y, k, pen) => { box(pen, x - 18 * k, y - 4.5 * k, 36 * k, 9 * k); oval(pen, x, y, 4.5 * k); },
    down: (x, y, k, pen) => { oval(pen, x, y, 6.5 * k); oval(pen, x, y, 3 * k); },
    emergency: (x, y, k, pen) => {
      const r = 6.5 * k;
      box(pen, x - r, y - r, 2 * r, 2 * r);
      line(pen, x - r, y - r, x + r, y + r);
      line(pen, x - r, y + r, x + r, y - r);
    },
    exit: (x, y, k, pen) => {
      box(pen, x - 11 * k, y - 5.5 * k, 22 * k, 11 * k);
      line(pen, x - 7 * k, y, x + 11 * k, y);
      path(pen, [[x - 3.5 * k, y + 3 * k], [x - 7 * k, y], [x - 3.5 * k, y - 3 * k]]);
    },
    socket: (x, y, k, pen) => { oval(pen, x, y, 6 * k); for (const dx of [-2.2, 2.2]) line(pen, x + dx * k, y - 3.2 * k, x + dx * k, y + 3.2 * k); },
    data: (x, y, k, pen) => {
      path(pen, [[x - 7 * k, y - 5.5 * k], [x + 7 * k, y - 5.5 * k], [x, y + 6.5 * k], [x - 7 * k, y - 5.5 * k]]);
      line(pen, x, y - 5.5 * k, x, y + 0.5 * k);
    },
    // In China the sign for smoke is a zigzag, elsewhere an S.
    smoke: (x, y, k, pen) => {
      box(pen, x - 6.8 * k, y - 6.8 * k, 13.6 * k, 13.6 * k);
      if (language === 'zh') path(pen, [[2.6, 6.8], [-2.6, 1.2], [2.6, -1.2], [-2.6, -6.8]].map(([dx, dy]) => [x + dx * k, y + dy * k]));
      else c.text(x - 3.6 * k, y - 3.9 * k, 10.8 * k, 'S');
    },
    switch: (x, y, k, pen) => { oval(pen, x - 3 * k, y - 4 * k, 2.8 * k); path(pen, [[x - 1.3 * k, y - 1.8 * k], [x + 3.6 * k, y + 6.6 * k], [x + 6.6 * k, y + 4.6 * k]]); },
    board: (x, y, k, pen) => {
      const [a, b] = [13 * k, 6.5 * k];
      c.raw(`q 0 0 0 rg ${(x - a).toFixed(3)} ${(y - b).toFixed(3)} m ${(x + a).toFixed(3)} ${(y - b).toFixed(3)} l ${(x + a).toFixed(3)} ${(y + b).toFixed(3)} l h f Q`);
      box(pen, x - a, y - b, 2 * a, 2 * b);
      line(pen, x - a, y - b, x + a, y + b);
    },
  };
  /** Where the wiring to a symbol ends, to its side and above it. */
  const REACH = /** @type {Partial<Record<Symbol, number[]>>} */ ({ light: [18, 4.5] });
  const put = (/** @type {Symbol} */ symbol, /** @type {number[][]} */ ...places) => places.forEach(([x, y]) => symbols[symbol](X(x), Y(y), 1, MARK));

  // --- The building. ---
  /** A wall along x or y, `at` across, with its openings. @param {'x' | 'y'} along @param {number} at @param {number} from @param {number} to @param {number} half @param {Opening[]} [openings] */
  const wall = (along, at, from, to, half, openings = []) => {
    const draw = (/** @type {number} */ pen, /** @type {number[]} */ ...[u0, v0, u1, v1]) => (along === 'x' ? line(pen, X(u0), Y(at + v0), X(u1), Y(at + v1)) : line(pen, X(at + v0), Y(u0), X(at + v1), Y(u1)));
    const ends = [from, ...openings.flatMap((one) => [one.from, one.from + one.wide]), to];
    for (let n = 0; n < ends.length; n += 2) for (const face of [-half, half]) draw(WALL, ends[n], face, ends[n + 1], face);
    for (const { from: a, wide: width, door } of openings) {
      const b = a + width;
      for (const jamb of [a, b]) draw(WALL, jamb, -half, jamb, half);
      if (!door) {
        // The sill on either side, the panes, and a mullion in the middle of a wide one.
        for (const v of [-half, -20, 20, half]) draw(THIN, a, v, b, v);
        if (width > 2500) draw(THIN, a + width / 2, -half, a + width / 2, half);
        continue;
      }
      const [hinge, closed] = door.hand === 1 ? [a, b] : [b, a];
      const [out, q] = [closed - hinge, 0.5523];
      draw(THIN, hinge, 0, hinge, door.side * width);
      const points = [[closed, 0], [closed, door.side * width * q], [hinge + out * q, door.side * width], [hinge, door.side * width]].flatMap(([u, v]) => (along === 'x' ? [X(u), Y(at + v)] : [X(at + v), Y(u)]));
      c.lineWidth(THIN).curve(.../** @type {Parameters<Content['curve']>} */ (/** @type {unknown} */ (points)));
    }
  };
  const door = (/** @type {number} */ from, /** @type {1 | -1} */ hand, /** @type {1 | -1} */ side, wide = 900) => ({ from, wide, door: { hand, side } });
  const pane = (/** @type {number} */ from, /** @type {number} */ wide) => ({ from, wide });
  const [x1, x2, x3, x4, x5] = AXES.across;
  const [y1, y2, y3, y4] = AXES.up;
  /** Between two columns. @param {'x' | 'y'} along @param {number} at @param {number} from @param {number} to @param {number} half @param {Opening[]} [openings] */
  const bay = (along, at, from, to, half, openings) => wall(along, at, from + COLUMN, to - COLUMN, half, openings);

  for (const [from, to] of [[x1, x2], [x2, x3], [x3, x4], [x4, x5]]) bay('x', y1, from, to, OUTER, [pane(from + 850, 4800)]);
  bay('x', y4, x1, x2, OUTER, [pane(850, 4800)]);
  bay('x', y4, x2, x3, OUTER, [pane(7100, 2300), pane(10700, 1400)]);
  bay('x', y4, x3, x4, OUTER, [pane(13600, 1000), pane(16900, 900)]);
  bay('x', y4, x4, x5, OUTER, [pane(20100, 900), pane(22400, 2600)]);
  for (const at of [x1, x5]) {
    bay('y', at, y1, y2, OUTER, [pane(1650, 4800)]);
    bay('y', at, y2, y3, OUTER, [pane(y2 + 750, 1500)]);
    bay('y', at, y3, y4, OUTER, at === x1 ? [pane(y3 + 1650, 4800)] : []);
  }
  bay('x', y2, x1, x2, INNER, [door(4100, 1, -1)]);
  bay('x', y2, x2, x3, INNER, [door(11300, -1, -1)]);
  bay('x', y2, x3, x4, INNER, [door(13700, 1, -1)]);
  bay('x', y2, x4, x5, INNER, [door(20200, 1, -1)]);
  bay('x', y3, x1, x2, INNER, [door(2300, 1, 1)]);
  bay('x', y3, x2, x3, INNER, [door(7900, 1, 1), door(9980, 1, -1, 800), door(11700, -1, 1, 850)]);
  bay('x', y3, x3, x4, INNER, [door(13700, 1, 1, 800), door(17000, -1, 1)]);
  bay('x', y3, x4, x5, INNER, [door(20200, -1, 1), door(22900, 1, 1, 1000)]);
  for (const at of [x3, x4]) bay('y', at, y1, y2, INNER);
  bay('y', x3, y3, y4, INNER);
  for (const at of [9750, 15200, 18100, 21300]) wall('y', at, y3 + INNER, y4 - OUTER, INNER);
  // The riser, cut out of the room behind it.
  for (const v of [-INNER, INNER]) path(WALL, [[X(11000 + v), Y(y3 + INNER)], [X(11000 + v), Y(12900 + v)], [X(9800), Y(12900 + v)]]);
  for (const x of AXES.across) for (const y of AXES.up) {
    c.mask(X(x - COLUMN), Y(y - COLUMN), 2 * COLUMN * K, 2 * COLUMN * K, [0.82, 0.82, 0.82]);
    box(WALL, X(x - COLUMN), Y(y - COLUMN), 2 * COLUMN * K, 2 * COLUMN * K);
  }
  // Closets with a bowl each, basins, urinals, the sink of the pantry.
  const thinBox = (/** @type {number[]} */ ...[x, y, w, h]) => box(THIN, X(x), Y(y), w * K, h * K);
  const closet = (/** @type {number} */ x, /** @type {number} */ y, /** @type {1 | -1} */ way) => {
    line(THIN, X(x), Y(y), X(x + way * 1400), Y(y));
    line(THIN, X(x + way * 1400), Y(y), X(x + way * 1400), Y(y + 350));
    thinBox(way === 1 ? x + 60 : x - 260, y + 300, 200, 500);
    oval(THIN, X(x + way * 540), Y(y + 550), 270 * K, 190 * K);
  };
  for (const n of [0, 1, 2, 3]) closet(15250, 18000 - n * 1100, 1);
  for (const n of [0, 1]) closet(21250, 17750 - n * 1100, -1);
  for (const n of [0, 1, 2]) { thinBox(18150, 17500 - n * 1000, 130, 420); oval(THIN, X(18410), Y(17710 - n * 1000), 130 * K, 170 * K); }
  for (const [x, y] of [[15250, 12300], [20750, 12700]]) {
    thinBox(x, y, 500, 1900);
    for (const n of [0, 1]) oval(THIN, X(x + 250), Y(y + 500 + n * 900), 170 * K, 260 * K);
  }
  thinBox(13400, 18250, 1700, 600);
  thinBox(13550, 18350, 700, 400);
  for (const x of [14500, 14850]) oval(THIN, X(x), Y(18550), 130 * K);
  // Two flights, and the way up.
  for (let y = 13000; y <= 17080; y += 340) for (const x of [21350, 23800]) line(THIN, X(x), Y(y), X(x + 2100), Y(y));
  for (const x of [23450, 23800]) line(THIN, X(x), Y(13000), X(x), Y(17080));
  line(THIN, X(23450), Y(13000), X(23800), Y(13000));
  line(THIN, X(23450), Y(17080), X(23800), Y(17080));
  line(THIN, X(25900), Y(13000), X(25900), Y(17080));
  oval(THIN, X(22400), Y(13000) - 6, 2);
  path(THIN, [[X(22400), Y(13000) - 4], [X(22400), Y(17600)], [X(24850), Y(17600)], [X(24850), Y(12700)]]);
  path(THIN, [[X(24850) - 2.5, Y(12700) + 7], [X(24850), Y(12700)], [X(24850) + 2.5, Y(12700) + 7]]);

  // --- The axes, their names, the dimensions. ---
  const far = { across: Y(y4) + 24, up: X(x1) - 24 };
  const length = (/** @type {number} */ mm) => (language === 'ja' ? mm.toLocaleString('en-US') : String(mm));
  const tick = (/** @type {number} */ x, /** @type {number} */ y) => line(WALL, x - 2.5, y - 2.5, x + 2.5, y + 2.5);
  AXES.across.forEach((mm, n) => {
    line(THIN, X(mm), Y(y4 + COLUMN) + 4, X(mm), far.across + 40);
    oval(WALL, X(mm), far.across + 53, 13);
    middle(X(mm), far.across + 49, 11, words.across[n]);
    for (const y of [0, 22]) if (y === 0 || n % 4 === 0) tick(X(mm), far.across + y);
    if (n > 0) middle(X(mm - 3250), far.across + 3.5, 9, length(6500));
  });
  for (const y of [0, 22]) line(THIN, X(x1), far.across + y, X(x5), far.across + y);
  middle(X(16250), far.across + 25.5, 9, length(x5));
  AXES.up.forEach((mm, n) => {
    line(THIN, X(x1 - COLUMN) - 4, Y(mm), far.up - 40, Y(mm));
    oval(WALL, far.up - 53, Y(mm), 13);
    middle(far.up - 53, Y(mm) - 4, 11, words.up[n]);
    for (const x of [0, 22]) if (x === 0 || n % 3 === 0) tick(far.up - x, Y(mm));
    if (n > 0) c.text(far.up - 3.5, Y((mm + AXES.up[n - 1]) / 2) - 4.5 * widthOf(length(mm - AXES.up[n - 1])), 9, length(mm - AXES.up[n - 1]), { angle: 90 });
  });
  for (const x of [0, 22]) line(THIN, far.up - x, Y(y1), far.up - x, Y(y4));
  c.text(far.up - 25.5, Y(y4 / 2) - 4.5 * widthOf(length(y4)), 9, length(y4), { angle: 90 });

  // --- The services. ---
  /** From one symbol to the next, straight, along x or y. @param {Symbol} symbol @param {number[]} a @param {number[]} b */
  const wire = (symbol, a, b) => {
    const [side, above] = REACH[symbol] ?? [6.5, 6.5];
    const [p, q] = [[X(a[0]), Y(a[1])], [X(b[0]), Y(b[1])]];
    const isLevel = a[1] === b[1];
    const off = (isLevel ? side : above) + SHORT;
    if (isLevel) line(WIRE, p[0] + off, p[1], q[0] - off, q[1]);
    else line(WIRE, p[0], p[1] + off, q[0], q[1] - off);
  };
  /** Sockets are fed below the floor: dashed. */
  const below = (/** @type {number[]} */ a, /** @type {number[]} */ b) => {
    c.dash([4, 2.2]);
    wire('socket', a, b);
    c.dash([]);
  };
  /** A bow between two points of the paper, off to one side by `by`. */
  const bow = (/** @type {number[]} */ ...[ax, ay, bx, by, off]) => {
    const [dx, dy] = [bx - ax, by - ay];
    const long = Math.hypot(dx, dy);
    const [ox, oy] = [(-dy / long) * off * 1.33, (dx / long) * off * 1.33];
    c.lineWidth(WIRE).curve(ax, ay, ax + dx * 0.25 + ox, ay + dy * 0.25 + oy, ax + dx * 0.75 + ox, ay + dy * 0.75 + oy, bx, by);
  };
  /** To the distribution board: an arrow, and the number of the circuit beside it. @param {number} x @param {number} from @param {number} to @param {string} circuit @param {1 | -1} side */
  const home = (x, from, to, circuit, side) => {
    const [a, b] = [Y(from) + (to > from ? 1 : -1) * (6.5 + SHORT), Y(to)];
    const way = Math.sign(b - a);
    line(WIRE, X(x), a, X(x), b);
    path(WIRE, [[X(x) - 2.2, b - way * 6], [X(x), b], [X(x) + 2.2, b - way * 6]]);
    text(side === 1 ? X(x) + 5 : X(x) - 5 - 9 * widthOf(circuit), (a + b) / 2 - 3, 9, circuit);
  };
  const [l1, l2, l3, l4, c1, c2, c3, c4, c5, c6] = words.circuits.map(([number]) => number);
  /** Lights in rows, each row wired through, and the rows at one end and then the other. @param {Symbol} symbol @param {number[]} across @param {number[]} up */
  const rows = (symbol, across, up) => {
    up.forEach((y, j) => {
      put(symbol, ...across.map((x) => [x, y]));
      across.slice(1).forEach((x, n) => wire(symbol, [across[n], y], [x, y]));
      if (j > 0) { const x = j % 2 === 1 ? across[0] : across[across.length - 1]; wire(symbol, [x, up[j - 1]], [x, y]); }
    });
  };
  const label = (/** @type {number} */ x, /** @type {number} */ y, /** @type {Room} */ room, height = 2700) => {
    middle(X(x), Y(y) + 1, 11, words.rooms[room]);
    if (height) middle(X(x), Y(y) - 11, 8, `CH ${length(height)}`);
  };

  // The large office.
  rows('light', [1500, 4000, 6500, 9000, 11500], [1700, 4100, 6500]);
  home(9000, 6500, 7850, l1, 1);
  put('switch', [5450, 7450], [10750, 7450]);
  for (const [from, to] of [[5450, 6500], [10750, 11500]]) bow(X(from) + 9, Y(7450) - 2, X(to), Y(6500) + 9, 4);
  put('smoke', [2750, 2900], [10250, 2900]);
  label(6500, 2900, 'office1');
  put('emergency', [2750, 5300], [7750, 5300]);
  const south = [2000, 4500, 8500, 11000];
  put('socket', ...south.map((x) => [x, 480]), [480, 2900], [480, 5300], [12600, 2900], [12600, 5300], [4900, 5300], [9900, 5300]);
  south.slice(1).forEach((x, n) => below([south[n], 480], [x, 480]));
  below([480, 2900], [480, 5300]);
  below([12600, 2900], [12600, 5300]);
  text(X(3250) - 6, Y(480) + 4, 9, c1);
  text(X(9750) - 6, Y(480) + 4, 9, c1);
  for (const x of [4900, 9900]) text(X(x) - 11 - 9 * widthOf(c2), Y(5300) - 3, 9, c2);
  put('data', [5650, 5300], ...(revised ? [] : [[10650, 5300]]));

  // The small one.
  rows('light', [1400, 3700, 6000, 8300], [12900, 15300, 17700]);
  home(6000, 12900, 11500, l2, -1);
  put('switch', [3650, 11750], [7400, 11750]);
  for (const [from, to] of [[3650, 3700], [7400, 8050]]) bow(X(from) + 2, Y(11750) + 10, X(to), Y(12900) - 8, 3);
  put('smoke', [2550, 16500]);
  label(4850, 16500, 'office2');
  put('emergency', [7150, 16500], [4850, 14100]);
  put('socket', [480, 14100], [480, 16500], [9350, 14100], [9350, 16500], [1900, 18720], [4300, 18720], [8200, 18720], [2350, 14100], [6900, 14100]);
  below([480, 14100], [480, 16500]);
  below([9350, 14100], [9350, 16500]);
  below([1900, 18720], [4300, 18720]);
  text(X(3100) - 6, Y(18720) - 11, 9, c3);
  put('data', [3100, 14100], [7650, 14100]);

  // The two rooms for visitors.
  rows('light', [14800, 17700], [1700]);
  put('light', [14800, 4100], [14800, 6500], [17700, 4100], [17700, 6500]);
  for (const x of [14800, 17700]) for (const y of [1700, 4100]) wire('light', [x, y], [x, y + 2400]);
  home(17700, 6500, 7850, l3, 1);
  put('switch', [15300, 7450]);
  bow(X(15300) - 6, Y(7450) - 9, X(14800) + 2, Y(6500) + 8, -3);
  label(16250, 5400, 'meeting');
  put('smoke', [16250, 2900]);
  put('emergency', [16250, 6900]);
  put('socket', [14800, 480], [17700, 480], [13400, 2900], [13400, 5300], [19100, 2900], ...(revised ? [[16250, 4100]] : []));
  below([14800, 480], [17700, 480]);
  text(X(16250) - 6, Y(480) + 4, 9, c4);
  put('data', [19100, 5300]);

  rows('down', [20900, 22750, 24600], [1700, 4100, 6500]);
  home(22750, 6500, 7850, l3, 1);
  put('switch', [21600, 7450]);
  bow(X(21600) - 6, Y(7450) - 9, X(20900) + 6, Y(6500) + 9, -3);
  label(22750, 2900, 'visitors');
  put('smoke', [23675, 5300]);
  put('emergency', [21825, 5300]);
  put('socket', [20900, 480], [24600, 480], [25520, 2900], [25520, 5300]);
  below([20900, 480], [24600, 480]);
  below([25520, 2900], [25520, 5300]);
  text(X(22750) - 6, Y(480) + 4, 9, revised ? c5 : c4);
  put('data', [19950, 2900]);

  // The corridor: every third light goes on when the power fails, but for one that was forgotten.
  const along = Array.from({ length: 11 }, (_, n) => 1300 + 2300 * n);
  along.forEach((x, n) => {
    put(n % 3 === 1 && (n !== 7 || revised) ? 'emergency' : 'down', [x, 9600]);
    if (n > 0) wire('down', [along[n - 1], 9600], [x, 9600]);
  });
  home(8200, 9600, 10900, l4, -1);
  put('switch', [9350, 10600], [20900, 10600]);
  for (const [from, to] of [[9350, 10500], [20900, 22000]]) bow(X(from), Y(10600) - 10, X(to) - 10, Y(9600) + 6, -4);
  put('smoke', [2450, 8750], [16250, 8750]);
  // The sign belongs over the door to the stair.
  put('exit', [revised ? 23400 : 24600, 10550], [1000, 10550]);
  middle(X(9350), Y(8750) - 4, 11, words.rooms.corridor);

  // The rooms behind it.
  put('board', [10375, 12450]);
  middle(X(10375), Y(11650), 8, words.rooms.riser);
  put('light', [11375, 14600], [11375, 17600]);
  bow(X(11375) + 21.5, Y(14600), X(11375) + 21.5, Y(17600), -15);
  middle(X(11375), Y(16100) - 4, 11, words.rooms[revised ? 'changing' : 'store']);
  put('smoke', [11375, 18600]);
  put('switch', [11380, 11800]);
  bow(X(11380) + 2, Y(11800) + 10, X(11380) + 2, Y(14600) - 8, -5);
  put('socket', [12600, 13400]);
  put('down', [14100, 13600], [14100, 17000]);
  middle(X(14100), Y(15300) - 3, 9, words.rooms.pantry);
  bow(X(14100) + 10, Y(13600), X(14100) + 10, Y(17000), -12);
  put('socket', [13450, 16200]);
  text(X(13450) + 10, Y(16200) - 3, 9, c6);
  put('switch', [14850, 11800]);
  bow(X(14850), Y(11800) + 10, X(14100) + 8, Y(13600) - 6, -4);
  const women = [12900, 15050, 17200];
  put('down', ...women.map((y) => [17400, y]), ...women.map((y) => [19350, y]));
  for (const x of [17400, 19350]) women.slice(1).forEach((y, n) => wire('down', [x, women[n]], [x, y]));
  middle(X(16600), Y(13350), 9, words.rooms.women);
  middle(X(20200), Y(15500), 9, words.rooms.men);
  middle(X(22100), Y(12200), 11, words.rooms.stair);
  put('switch', [16600, 11750], [18600, 11750]);
  for (const [from, to] of [[16600, 17400], [18600, 19350]]) bow(X(from), Y(11750) + 10, X(to) - 10, Y(12900), 3);
  put('light', [23650, 18200]);
  put('smoke', [25300, 18200]);
  put('emergency', [25200, 12000]);

  // --- The right side: the legend, the circuits, the notes, the title block. ---
  const right = W - 26;
  c.lineWidth(FRAME).rect(26, 26, W - 52, H - 52);
  line(WALL, 892, 26, 892, H - 26);
  /** A ruled table from its upper left corner. @param {number} top @param {number[]} columns @param {number} head @param {number} row @param {number} count */
  const rules = (top, columns, head, row, count) => {
    const foot = top - head - row * count;
    for (const y of [top, ...Array.from({ length: count + 1 }, (_, n) => top - head - row * n)]) line(WALL, columns[0], y, columns[columns.length - 1], y);
    for (const x of columns) line(WALL, x, top, x, foot);
  };
  text(900, 792, 13, words.legend);
  const legend = [900, 956, 1066, right - 8];
  rules(784, legend, 20, 26, 9);
  words.heads.forEach((head, n) => (n === 0 ? middle(928, 770.5, 9, head) : text(legend[n] + 7, 770.5, 9, head)));
  /** @type {Symbol[]} */ (['light', 'down', 'emergency', 'exit', 'socket', 'data', 'smoke', 'switch', 'board']).forEach((symbol, n) => {
    const y = 751 - 26 * n;
    symbols[symbol](928, y, SMALLER, MARK * FINER);
    words.symbols[symbol].forEach((word, i) => text(legend[i + 1] + 7, y - 3.5, 10, word));
  });

  text(900, 507, 12, words.panel);
  const circuits = [900, 942, 1088, right - 8];
  rules(499, circuits, 18, 18, 10);
  words.circuitHeads.forEach((head, n) => text(circuits[n] + 7, 486.5, 9, head));
  words.circuits.forEach((cells, n) => {
    const y = 468 - 18 * n;
    text(circuits[0] + 7, y, 10, cells[0]);
    text(circuits[1] + 7, y, 10, cells[1]);
    // With one more socket, more load.
    const load = revised && n === 7 ? cells[2].replace('900', language === 'ja' ? '1,050' : '1050') : cells[2];
    text(circuits[3] - 7 - 10 * widthOf(load), y, 10, load);
  });

  const [title, ...notes] = words.notes;
  text(900, 278, 12, title);
  notes.forEach((note, n) => {
    text(900, 260 - 17 * n, 10, `${n + 1}.`);
    text(914, 260 - 17 * n, 10, note);
  });

  words.block.forEach(([name, value], n) => {
    const y = 26 + 34 * (words.block.length - 1 - n);
    line(WALL, 892, y + 34, right, y + 34);
    text(900, y + 13, 9, name);
    text(966, y + 12, 12, revised && n === 4 ? 'B' : value);
  });
  line(WALL, 958, 26, 958, 26 + 34 * words.block.length);

  // The figure's name under it, a line under that, and the scale.
  const half = (18 * widthOf(words.figure[0])) / 2;
  middle(X(x5 / 2), 78, 18, words.figure[0]);
  line(MARK, X(x5 / 2) - half - 10, 70, X(x5 / 2) + half + 10, 70);
  middle(X(x5 / 2), 52, 12, words.figure[1]);
  return { ...A3, content: c };
}

/**
 * The plan before and after it was revised.
 * @param {'ja' | 'en' | 'zh'} language
 */
export function electricPair(language) {
  const words = ELECTRIC_WORDS[language];
  return { old: [electricSheet(words, language, false)], new: [electricSheet(words, language, true)] };
}
