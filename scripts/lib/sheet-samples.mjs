// Pairs of synthetic drawing sheets for the page by page comparison.
//
// schedulePair: tables on a sheet. A member schedule with a row and a column
// put in, a row taken out and a figure changed; a bolt table that only moved;
// a list of revisions with one more line. Everything around them stays.
//
// notesPair: notes on a sheet, broken into lines. A numbered list with a
// clause taken out, one put in, a figure changed and a sentence taken out;
// a note that is only broken into lines otherwise; one that only moved.
//
// replottedPair: the same two sheets printed again with other settings, as a
// CAD program and a PDF printer write them: every line black and on its own,
// on a raster of 0.12 points, the dashes of a dashed line too; the pens wider
// and the dashes longer now, the letters 4 % larger. On the plan a mark moved,
// a label went and a line goes on through where it left a gap. On the sheet of
// tables three rows of a long list have other values.
import { A3, Content, MM } from './pdf-writer.mjs';

/**
 * A ruled table with its title above it; `y` is its upper edge.
 * @param {Content} c
 * @param {{ x: number, y: number, title: string, widths: number[], rows: string[][] }} table
 */
function ruledTable(c, { x, y, title, widths, rows }) {
  const height = 7 * MM;
  const edges = widths.reduce((all, width) => [...all, all.at(-1) + width * MM], [x]);
  c.text(x, y + 2 * MM, 9, title);
  c.lineWidth(0.35);
  for (let n = 0; n <= rows.length; n++) c.line(x, y - n * height, edges.at(-1), y - n * height);
  for (const edge of edges) c.line(edge, y, edge, y - rows.length * height);
  rows.forEach((row, n) => row.forEach((text, column) => c.text(edges[column] + 2 * MM, y - (n + 1) * height + 2.2 * MM, 8, text)));
}

/** The words of the sheet of tables; `members` as C, G, B, V and the post that is put in. */
export const SCHEDULE_WORDS = {
  ja: {
    schedule: '部材リスト', heads: ['符号', '部材', '断面', '数量'], weight: '質量', members: ['柱', '大梁', '小梁', 'ブレース', '間柱'],
    bolts: 'ボルト孔', boltHeads: ['呼び', '孔径', '縁端距離', 'ピッチ'],
    revisions: '改訂履歴', revisionHeads: ['版', '日付', '内容'], said: ['初版', '柱脚詳細を追加', '部材リストを変更'],
  },
  en: {
    schedule: 'MEMBER SCHEDULE', heads: ['MARK', 'MEMBER', 'SECTION', 'QTY'], weight: 'KG/M', members: ['Column', 'Girder', 'Beam', 'Brace', 'Post'],
    bolts: 'BOLT HOLES', boltHeads: ['BOLT', 'HOLE', 'EDGE', 'PITCH'],
    revisions: 'REVISIONS', revisionHeads: ['REV', 'DATE', 'DESCRIPTION'], said: ['First issue', 'Column bases added', 'Member schedule revised'],
  },
  zh: {
    schedule: '构件表', heads: ['编号', '构件', '截面', '数量'], weight: '每米重', members: ['柱', '主梁', '次梁', '支撑', '小柱'],
    bolts: '螺栓孔', boltHeads: ['规格', '孔径', '边距', '间距'],
    revisions: '修订记录', revisionHeads: ['版次', '日期', '内容'], said: ['初版', '增加柱脚详图', '修改构件表'],
  },
};

/** The older sheet and the newer one, and what was changed. */
export function schedulePair(words = SCHEDULE_WORDS.ja) {
  const [column, girder, beam, brace, post] = words.members;
  const SCHEDULE = [
    words.heads,
    ['C1', column, 'H-300x300x10x15', '12'],
    ['C2', column, 'H-250x250x9x14', '8'],
    ['G1', girder, 'H-400x200x8x13', '16'],
    ['G2', girder, 'H-350x175x7x11', '10'],
    ['B1', beam, 'H-200x100x5.5x8', '24'],
    ['V1', brace, 'L-65x65x6', '8'],
  ];
  const BOLTS = [
    words.boltHeads,
    ['M16', '18', '28', '60'],
    ['M20', '22', '34', '60'],
    ['M22', '24', '38', '60'],
  ];
  const REVISIONS = [
    words.revisionHeads,
    ['A', '2025-04-10', words.said[0]],
    ['B', '2025-09-02', words.said[1]],
  ];
  const sheet = ({ revised }) => {
    const c = new Content();
    const { width: W, height: H } = A3;
    const margin = 10 * MM;
    c.lineWidth(1.4).rect(margin, margin, W - 2 * margin, H - 2 * margin);

    // The plan: grid lines with their names, and the members on it.
    const origin = { x: margin + 30 * MM, y: margin + 40 * MM };
    const bay = 27.3 * MM;
    c.lineWidth(0.18).dash([6, 2, 1, 2]);
    for (let i = 0; i <= 6; i++) c.line(origin.x + i * bay, origin.y - 8 * MM, origin.x + i * bay, origin.y + 7 * bay + 8 * MM);
    for (let j = 0; j <= 7; j++) c.line(origin.x - 8 * MM, origin.y + j * bay, origin.x + 6 * bay + 8 * MM, origin.y + j * bay);
    c.dash([]);
    for (let i = 0; i <= 6; i++) c.text(origin.x + i * bay - 4, origin.y - 14 * MM, 8, `X${i + 1}`);
    for (let j = 0; j <= 7; j++) c.text(origin.x - 16 * MM, origin.y + j * bay - 3, 8, `Y${j + 1}`);
    c.lineWidth(0.5);
    for (let j = 0; j <= 7; j++) c.line(origin.x, origin.y + j * bay + 1 * MM, origin.x + 6 * bay, origin.y + j * bay + 1 * MM);
    for (let i = 0; i < 6; i++) c.text(origin.x + (i + 0.4) * bay, origin.y + 2 * bay + 2 * MM, 6, i % 2 ? 'G1' : 'G2');

    // The schedule of the members.
    let rows = SCHEDULE;
    let widths = [18, 26, 46, 18];
    if (revised) {
      const weights = [words.weight, '94.0', '72.4', '49.9', '66.0', '49.6', '21.3'];
      rows = [...rows.slice(0, 3), ['C3', post, 'H-150x150x7x10', '6'], ...rows.slice(3, -1)].map((row, n) => [...row.slice(0, 3), weights[n], row[3]]);
      rows = rows.map((row) => (row[0] === 'G2' ? [...row.slice(0, -1), '12'] : row));
      widths = [18, 26, 46, 18, 18];
    }
    const right = W - margin - 135 * MM;
    ruledTable(c, { x: right, y: H - margin - 16 * MM, title: words.schedule, widths, rows });
    // Bolts: the same table, 12 mm further down.
    ruledTable(c, { x: right, y: H - margin - (revised ? 102 : 90) * MM, title: words.bolts, widths: [20, 20, 26, 20], rows: BOLTS });
    // Revisions: one more.
    const revisions = revised ? [...REVISIONS, ['C', '2026-02-16', words.said[2]]] : REVISIONS;
    ruledTable(c, { x: right, y: margin + 60 * MM, title: words.revisions, widths: [12, 30, 66], rows: revisions });
    return { ...A3, content: c };
  };
  return { old: [sheet({ revised: false })], new: [sheet({ revised: true })] };
}

// Figures are written full width: every letter of these files is drawn one em wide.
const CLAUSES = {
  old: [
    '配管の支持間隔は、特記がなければ２ｍ以内とし、曲がり部の近くには必ず支持を設ける。',
    '屋外の保温は、厚さ２５ｍｍのロックウールとし、溶融亜鉛めっき鋼板で仕上げる。',
    '貫通部の隙間は、モルタルで埋め戻し、表面を平らに仕上げる。',
    '弁の周囲には、操作と取外しができるだけの空間を確保する。なお、現場の状況により工場製品の架台を用いてもよい。',
    '寸法は、現場で確認してから製作する。',
    '塗装の色は、見本を提出して決める。',
  ],
  new: [
    '配管の支持間隔は、特記がなければ２ｍ以内とし、曲がり部の近くには必ず支持を設ける。',
    '屋外の保温は、厚さ４０ｍｍのロックウールとし、溶融亜鉛めっき鋼板で仕上げる。',
    '弁の周囲には、操作と取外しができるだけの空間を確保する。',
    '寸法は、現場で確認してから製作する。',
    '塗装の色は、見本を提出して決める。',
    '防火区画を貫通する配管は、認定を受けた工法で施工し、その記録を提出する。',
  ],
};

/** The older sheet and the newer one, and what was changed. */
export function notesPair() {
  const size = 9;
  /** A text broken into lines of `letters` letters (each as wide as it is high), one under the other from (x, y); where the next text begins. */
  const lines = (c, x, y, letters, text) => {
    const all = text.match(new RegExp(`.{1,${letters}}`, 'gu'));
    all.forEach((line, n) => c.text(x, y - n * 1.5 * size, size, line));
    return y - (all.length * 1.5 + 0.3) * size;
  };
  const sheet = (revised) => {
    const c = new Content();
    const { width: W, height: H } = A3;
    const margin = 10 * MM;
    c.lineWidth(1.4).rect(margin, margin, W - 2 * margin, H - 2 * margin);

    // A run of pipe with its valves and their marks.
    const pipe = { x: margin + 25 * MM, y: H / 2 };
    c.lineWidth(0.5);
    for (const off of [0, 12 * MM, 40 * MM]) c.line(pipe.x, pipe.y + off, pipe.x + 190 * MM, pipe.y + off);
    for (let n = 0; n < 6; n++) {
      const x = pipe.x + (15 + 32 * n) * MM;
      c.line(x, pipe.y, x + 5 * MM, pipe.y + 12 * MM);
      c.line(x + 5 * MM, pipe.y, x, pipe.y + 12 * MM);
      c.text(x, pipe.y + 15 * MM, 7, `V-${n + 1}`);
    }

    const x = W - margin - 150 * MM;
    let y = H - margin - 20 * MM;
    c.text(x, y, 11, '一般事項');
    y -= 2 * size;
    CLAUSES[revised ? 'new' : 'old'].forEach((text, n) => {
      c.text(x, y, size, `(${n + 1})`);
      y = lines(c, x + 2.2 * size, y, 26, text);
    });
    // The same words on either sheet, in a narrower box and in a wider one.
    const free = '本図に記載のない事項は、標準仕様書及び監督職員の指示による。図中の寸法は、特記がなければ仕上がり寸法を示す。';
    lines(c, x, margin + 90 * MM, revised ? 34 : 27, free);
    // …and at another place.
    lines(c, pipe.x, margin + (revised ? 35 : 55) * MM, 30, '弁の番号は、機器表の番号に合わせる。番号を付けない弁は、常時開とし、札を掛けて表示する。');
    return { ...A3, content: c };
  };
  return { old: [sheet(false)], new: [sheet(true)] };
}

/** What the two prints differ in all over. */
const PRINTS = {
  old: { thin: 0.24, wall: 0.375, dimension: 0.36, dash: 5.4, gap: 2.4, letters: 8.16 },
  new: { thin: 0.375, wall: 0.84, dimension: 0.36, dash: 8.4, gap: 3.6, letters: 8.52 },
};

/** Draws as a PDF printer does: every line on its own, its ends on the raster. */
class Print {
  /** @param {{ revised: boolean }} edition */
  constructor({ revised }) {
    this.revised = revised;
    this.settings = PRINTS[revised ? 'new' : 'old'];
    this.c = new Content();
  }
  /** @param {'thin' | 'wall' | 'dimension'} pen */
  line(pen, ...ends) {
    this.c.lineWidth(this.settings[pen]).line(...ends.map((v) => Math.round(v / 0.12) * 0.12));
  }
  /** A line level or upright, dash by dash from its first end. */
  dashed(pen, x0, y0, x1, y1) {
    const { dash, gap } = this.settings;
    const length = Math.hypot(x1 - x0, y1 - y0);
    const [ux, uy] = [(x1 - x0) / length, (y1 - y0) / length];
    for (let at = 0; at < length; at += dash + gap) {
      const to = Math.min(at + dash, length);
      this.line(pen, x0 + ux * at, y0 + uy * at, x0 + ux * to, y0 + uy * to);
    }
  }
  box(pen, x, y, width, height) {
    for (const at of [y, y + height]) this.line(pen, x, at, x + width, at);
    for (const at of [x, x + width]) this.line(pen, at, y, at, y + height);
  }
  text(x, y, string, options) {
    this.c.text(x, y, this.settings.letters, string, options);
  }
  /** A table drawn cell by cell from its upper left corner; returns its lower edge. */
  table(x, y, { widths, row, cells }) {
    const edges = widths.reduce((all, width) => [...all, all.at(-1) + width], [x]);
    const rows = Math.max(...cells.map((cell) => cell.r + (cell.rows ?? 1)));
    for (const { r, c, rows: down = 1, columns = 1, text } of cells) {
      const [top, bottom] = [y - r * row, y - (r + down) * row];
      this.box('thin', edges[c], bottom, edges[c + columns] - edges[c], top - bottom);
      if (text) this.text(edges[c] + 4, (top + bottom) / 2 - 3, text, { mono: true });
    }
    return y - rows * row;
  }
}

/** The plan: dashed centre lines, walls, marks at the openings, labels with their dimensions. */
function replottedPlan(edition) {
  const p = new Print(edition);
  const { revised } = edition;
  const { width: W, height: H } = A3;
  const margin = 10 * MM;
  p.box('dimension', margin, margin, W - 2 * margin, H - 2 * margin);
  const [x, y, bay] = [90 * MM, 60 * MM, 32 * MM];
  const at = (i) => x + i * bay;
  const up = (j) => y + j * bay;
  for (let i = 0; i <= 6; i++) p.dashed('thin', at(i), y - 12 * MM, at(i), up(6) + 12 * MM);
  for (let j = 0; j <= 6; j++) p.dashed('thin', x - 12 * MM, up(j), at(6) + 12 * MM, up(j));
  // The middle one is there twice, once from either end, a hair out of step.
  p.dashed('thin', at(3), up(6) + 12 * MM + 0.12, at(3), y - 12 * MM + 0.12);
  for (let i = 0; i <= 6; i++) p.text(at(i) - 6, y - 18 * MM, `X${i + 1}`);
  for (let j = 0; j <= 6; j++) p.text(x - 20 * MM, up(j) - 3, `Y${j + 1}`);

  // Walls on the centre lines, a piece for each bay: two lines beside each, one along it.
  const walls = [[0, 0, 6, 0], [0, 6, 6, 6], [0, 0, 0, 6], [6, 0, 6, 6], [0, 3, 4, 3], [4, 0, 4, 6]];
  for (const [i0, j0, i1, j1] of walls) {
    const count = Math.max(i1 - i0, j1 - j0);
    for (let k = 0; k < count; k++) {
      const [level, from] = [j0 === j1, k + 0.15];
      for (const off of [-4.2, 0, 4.2]) {
        if (level) p.line('wall', at(i0 + from), up(j0) + off, at(i0 + from + 0.7), up(j0) + off);
        else p.line('wall', at(i0) + off, up(j0 + from), at(i0) + off, up(j0 + from + 0.7));
      }
    }
  }
  // One of these lines was drawn twice; now it is not.
  if (!revised) p.line('wall', at(0.15), up(0) + 4.2, at(0.85), up(0) + 4.2);

  // The marks of the openings: a triangle each. One moved along its wall.
  const marks = [[0.5, 0], [2.5, 0], [4.5, 0], [1.5, 6], [3.5, 6], [5.5, 6]];
  marks.forEach(([i, j], n) => {
    const [mx, my] = [at(i) + (revised && n === 1 ? 14 * MM : 0), up(j) + (j === 0 ? -26 : 14)];
    p.line('dimension', mx - 5, my + 9, mx + 5, my + 9);
    p.line('dimension', mx - 5, my + 9, mx, my);
    p.line('dimension', mx + 5, my + 9, mx, my);
  });

  // The names of the beams; one is gone.
  for (let j = 1; j < 6; j++) for (const i of [1, 5]) if (!(revised && i === 5 && j === 2)) p.text(at(i) + 14, up(j) + 6, `2K${j}${i}-L`);
  // A line that left room for the label on it goes on through it: the same line.
  const beam = up(4) + 30;
  p.text(at(1.5) + 2, beam - 3, 'B-7');
  if (revised) p.line('wall', at(0.4), beam, at(2.6), beam);
  else for (const [from, to] of [[at(0.4), at(1.5)], [at(1.5) + 18, at(2.6)]]) p.line('wall', from, beam, to, beam);
  return { ...A3, content: p.c };
}

/** The posts of the list, floor by floor, row by row of the grid they stand on. */
const POSTS = [
  { floor: '2', xs: ['0', '1.5', '2.5', '5.5'], ys: ['0', '1', '3.5', '5.5', '11'] },
  { floor: '1', xs: ['0', '1', '2.8', '5.5'], ys: ['0', '1', '3.5', '5', '7.3', '11'] },
].flatMap(({ floor, xs, ys }) => ys.flatMap((y) => xs.map((x) => ({ floor, x, y }))));

/** The tables: a list in two halves with its title ruled as its first row, and another table right under it. */
function replottedTables(edition) {
  const p = new Print(edition);
  const { revised } = edition;
  const { width: W, height: H } = A3;
  const margin = 10 * MM;
  p.box('dimension', margin, margin, W - 2 * margin, H - 2 * margin);

  const half = [24, 30, 30, 34, 34, 54, 60, 60];
  const row = 15;
  const perHalf = POSTS.length / 2;
  const cells = [{ r: 0, c: 0, columns: 2 * half.length, text: '柱接合部の判定表　横架材の上端の間は３．２ｍ以下' }];
  for (const side of [0, 1]) {
    const c = side * half.length;
    const head = [[0, 2, 1, '階'], [1, 1, 2, '柱位置'], [3, 1, 2, '出隅柱'], [5, 2, 1, 'N'], [6, 1, 2, '仕様']];
    for (const [column, rows, columns, text] of head) cells.push({ r: 1, c: c + column, rows, columns, text });
    ['X', 'Y', '2F', '1F'].forEach((text, n) => cells.push({ r: 2, c: c + 1 + n, text }));
    ['柱頭', '柱脚'].forEach((text, n) => cells.push({ r: 2, c: c + 6 + n, text }));
    const posts = POSTS.slice(side * perHalf, (side + 1) * perHalf);
    posts.forEach((post, n) => {
      const r = 3 + n;
      if (n === 0 || posts[n - 1].floor !== post.floor) cells.push({ r, c, rows: posts.filter(({ floor }) => floor === post.floor).length, text: post.floor });
      const place = `${post.floor} ${post.x} ${post.y}`;
      const corner = post.x === '0' || (revised && ['2 2.5 11', '1 1 5'].includes(place));
      const force = -((side * perHalf + n) * 7 % 30) / 10;
      // One text for three cells, spaces between.
      const values = [corner ? 'x' : '-', corner ? '-' : 'x', (corner && post.x !== '0' ? force + 1 : force).toFixed(2)];
      cells.push({ r, c: c + 1, text: post.x }, { r, c: c + 2, text: post.y }, { r, c: c + 3, text: values.map((value) => value.padEnd(7)).join('') }, { r, c: c + 4 }, { r, c: c + 5 });
      const fixing = revised && place === '1 2.8 0' ? '(ぬ)' : ['(い)', '(ろ)', '(は)', '(に)'][(side + n) % 4];
      cells.push({ r, c: c + 6, text: fixing }, { r, c: c + 7, text: fixing });
    });
  }
  // The list is a little smaller now, and what is under it stands apart from it.
  const scale = revised ? 0.99 : 1;
  const left = margin + 40;
  const bottom = p.table(left, H - margin - 30, { widths: [...half, ...half].map((width) => width * scale), row: row * scale, cells });

  const zones = [
    ['2', 'X', '0-3.5', '0.50', '3.64'],
    ['2', 'X', '3.5-7.3', '0.50', '1.82'],
    ['2', 'Y', '0-1.5', '1.30', '2.73'],
    ['1', 'X', '0-4', '2.80', '5.46'],
    ['1', 'Y', '0-0.5', '2.80', '0.91'],
    ['1', 'Y', '0.5-2', '0.00', '1.82'],
  ];
  const floors = [{ r: 0, c: 0, columns: 5, text: '床倍率計算表' }, ...['階', '方向', '通り', '倍率', '長さ'].map((text, c) => ({ r: 1, c, text }))];
  zones.forEach((zone, n) => {
    const same = (column) => zones.filter((other) => other.slice(0, column + 1).join() === zone.slice(0, column + 1).join()).length;
    zone.forEach((text, c) => {
      if (c < 2 && n > 0 && zones[n - 1].slice(0, c + 1).join() === zone.slice(0, c + 1).join()) return;
      floors.push({ r: n + 2, c, rows: c < 2 ? same(c) : 1, text });
    });
  });
  p.table(left, bottom - (revised ? 9 : 0), { widths: [40, 50, 90, 90, 90], row, cells: floors });
  return { ...A3, content: p.c };
}

/** The older print and the newer one, and what was changed. */
export function replottedPair() {
  const sheets = (revised) => [replottedPlan({ revised }), replottedTables({ revised })];
  return { old: sheets(false), new: sheets(true) };
}
