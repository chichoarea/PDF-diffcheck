// Sheets of several kinds, each as it was and revised in one or two spots, to
// see what the place of a change is called on them (src/core/where):
//
// plans: two plans of a house side by side, their axes in circles, the title
// under each. details: four details in the American way, titled under the
// drawing. circuit: a frame with fields, 1 to 8 and A to E. rooms: a plan
// without axes, only the names of the rooms. notes: two columns of notes,
// headings over numbered clauses. drawn: a plan whose letters AutoCAD drew as
// lines, and noted beside them. bare: a shape and not a word.
//
// And two of several pages, to see what each sheet is called on its own
// paper (src/core/where/sheets.ts): set, drawings with a strip of titles down
// the right side; book, pages with their number at the foot.
import { A3, Content } from './pdf-writer.mjs';

const { width: W, height: H } = A3;

/** What is drawn on a sheet, measured from its upper left corner; its texts are centred. */
class Sheet {
  c = new Content().lineWidth(0.5);
  notes = [];
  line = (x0, y0, x1, y1) => this.c.line(x0, H - y0, x1, H - y1) && this;
  box = (x, y, w, h) => this.c.rect(x, H - y - h, w, h) && this;
  text = (x, y, size, string, options) => this.c.text(x, H - y - 0.35 * size, size, string, options) && this;
  named = (x, y, size, string) => this.text(x - [...string].reduce((sum, letter) => sum + (letter > '~' ? 0.5 : 0.28) * size, 0), y, size, string);
  circle(x, y, r) {
    const k = 0.5523 * r;
    const [cx, cy] = [x, H - y];
    this.c.curve(cx + r, cy, cx + r, cy + k, cx + k, cy + r, cx, cy + r).curve(cx, cy + r, cx - k, cy + r, cx - r, cy + k, cx - r, cy);
    this.c.curve(cx - r, cy, cx - r, cy - k, cx - k, cy - r, cx, cy - r).curve(cx, cy - r, cx + k, cy - r, cx + r, cy - k, cx + r, cy);
    return this;
  }
  /** A word that is drawn as lines, letters of two strokes, and noted as AutoCAD does it. */
  drawn(x, y, size, string) {
    const width = 0.7 * size;
    [...string].forEach((_, i) => {
      const left = x - (string.length * width) / 2 + i * width;
      this.line(left + 0.1 * width, y + size / 2, left + 0.5 * width, y - size / 2).line(left + 0.5 * width, y - size / 2, left + 0.9 * width, y + size / 2);
    });
    this.notes.push({
      title: 'AutoCAD SHX Text',
      says: string,
      box: [x - (string.length * width) / 2, H - y - size / 2, x + (string.length * width) / 2, H - y + size / 2],
    });
    return this;
  }
  /** Lines of axes with their names over them and at their left; a bay is `bay` wide. */
  axes(across, down, x, y, bay, name = (px, py, text) => this.circle(px, py, 9).named(px, py, 9, text)) {
    const [right, bottom] = [x + (across.length - 1) * bay, y + (down.length - 1) * bay];
    across.forEach((text, i) => (this.line(x + i * bay, y - 30, x + i * bay, bottom + 12), name(x + i * bay, y - 39, text)));
    down.forEach((text, i) => (this.line(x - 30, y + i * bay, right + 12, y + i * bay), name(x - 39, y + i * bay, text)));
    return this;
  }
  /** What a drawing office puts in the lower right corner. */
  titleBlock(rows) {
    rows.forEach(([label, value], i) => {
      const y = H - 40 - 18 * (rows.length - i);
      this.box(W - 240, y, 60, 18).box(W - 180, y, 150, 18).text(W - 235, y + 9, 7, label).text(W - 175, y + 9, 8, value);
    });
    return this;
  }
  get page() {
    return { width: W, height: H, content: this.c, ...(this.notes.length > 0 ? { notes: this.notes } : {}) };
  }
}

function plans(isNew) {
  const sheet = new Sheet();
  for (const [title, x] of [['1階構造図', 110], ['2階構造図', 660]]) {
    sheet.axes(['X0', 'X1', 'X2', 'X3'], ['Y2', 'Y1', 'Y0'], x, 160, 120);
    // The walls, and beams with their sizes.
    sheet.box(x - 4, 156, 368, 248).box(x + 4, 164, 352, 232);
    sheet.line(x + 120, 280, x + 360, 280).line(x + 120, 284, x + 360, 284);
    sheet.named(x + 60, 148, 7, '150x450').named(x + 300, 270, 7, title === '2階構造図' && isNew ? '105x360' : '105x300');
    sheet.named(x + 180, 460, 14, title).named(x + 180, 478, 8, 'S=1:100');
  }
  // A post that stands on the first floor now, between X1 and X2 on Y0.
  if (isNew) sheet.box(110 + 176, 396, 8, 8).line(110 + 176, 396, 110 + 184, 404).line(110 + 176, 404, 110 + 184, 396);
  return sheet.titleBlock([['図面名称', '構造図'], ['縮尺', '1:100'], ['図面番号', 'S-03'], ['日付', isNew ? '2026.12.01' : '2026.09.14']]).page;
}

function details(isNew) {
  const sheet = new Sheet();
  const each = [
    ['1', 'BASE PLATE DETAIL', '3/4" DIA. ANCHOR'], ['2', 'STAIR STRINGER', 'MC12x10.6'], ['3', 'RAILING POST', isNew ? '5/8" DIA. BOLT' : '1/2" DIA. BOLT'],
    ['4', 'DECK EDGE', 'L4x3x1/4 CONT.'],
  ];
  each.forEach(([number, title, callout], i) => {
    const [x, y] = [90 + (i % 2) * 520, 60 + Math.floor(i / 2) * 330];
    sheet.box(x + 60, y + 20, 180, 150).box(x + 100, y + 60, 40, 110).line(x + 60, y + 100, x + 240, y + 100).line(x + 140, y + 60, x + 240, y + 20);
    sheet.line(x + 200, y + 60, x + 280, y + 45).text(x + 284, y + 45, 8, callout);
    sheet.circle(x + 20, y + 215, 13).named(x + 20, y + 215, 13, number).text(x + 44, y + 209, 13, title).line(x + 40, y + 219, x + 240, y + 219);
    sheet.text(x + 44, y + 228, 7, 'SCALE: 1 1/2" = 1\'-0"');
  });
  // A stiffener on the stringer.
  if (isNew) sheet.line(90 + 520 + 160, 60 + 110, 90 + 520 + 230, 60 + 160).line(90 + 520 + 160, 60 + 114, 90 + 520 + 230, 60 + 164);
  return sheet.titleBlock([['DRAWN BY', 'KM'], ['SCALE', 'AS NOTED'], ['SHEET NO.', 'S-501'], ['PROJECT NO.', '26-104']]).page;
}

function circuit(isNew) {
  const sheet = new Sheet().box(20, 20, W - 40, H - 40).box(40, 40, W - 80, H - 80);
  const [fw, fh] = [(W - 80) / 8, (H - 80) / 5];
  for (let i = 0; i < 8; i++) {
    for (const y of [30, H - 30]) {
      sheet.named(40 + (i + 0.5) * fw, y, 9, String(i + 1));
      if (i > 0) sheet.line(40 + i * fw, y - 10, 40 + i * fw, y + 10);
    }
  }
  for (let i = 0; i < 5; i++) {
    for (const x of [30, W - 30]) {
      sheet.named(x, 40 + (i + 0.5) * fh, 9, 'ABCDE'[i]);
      if (i > 0) sheet.line(x - 10, 40 + i * fh, x + 10, 40 + i * fh);
    }
  }
  let number = 0;
  for (let row = 0; row < 3; row++) {
    for (let column = 0; column < 6; column++) {
      const [x, y] = [110 + column * 160, 120 + row * 170];
      number++;
      sheet.box(x, y, 40, 14).line(x - 60, y + 7, x, y + 7).line(x + 40, y + 7, x + 100, y + 7);
      sheet.text(x + 2, y - 8, 8, `R${number}`).text(x + 2, y + 23, 8, number === 9 && isNew ? '22k' : '10k');
    }
  }
  if (isNew) sheet.line(110 + 4 * 160 + 70, 127, 110 + 4 * 160 + 70, 290);
  return sheet.page;
}

function rooms(isNew) {
  const sheet = new Sheet().box(200, 150, 640, 420);
  const names = [
    ['玄関', 200, 150, 160, 140], ['トイレ', 360, 150, 100, 140], ['浴室', 460, 150, 180, 140], ['洗面室', 640, 150, 200, 140], ['居間', 200, 290, 380, 280],
    ['台所', 580, 290, 260, 280],
  ];
  for (const [name, x, y, w, h] of names) sheet.box(x, y, w, h).named(x + w / 2, y + h / 2, 10, name);
  // The door of the lavatory hangs on the other side.
  if (isNew) sheet.line(380, 290, 380, 250).line(380, 250, 420, 290);
  else sheet.line(420, 290, 420, 250).line(420, 250, 380, 290);
  return sheet.page;
}

function notes(isNew) {
  const sheet = new Sheet();
  const columns = [
    [
      '*設計概要', '1. 本図の寸法は特記なき限りmmとする。', '2. 図に記載なき事項は標準仕様書による。', '*コンクリート工事', '1. 設計基準強度は24N/mm2とする。',
      '2. スランプは18cm以下とし、空気量は', `   ${isNew ? '5.0' : '4.5'}%とする。打込み前に監督員の確認を受ける。`, '3. かぶり厚さは標準図による。',
    ],
    [
      '*鉄筋工事', '1. 鉄筋の種別はSD345とする。', '2. 継手は重ね継手とし、長さは40dとする。', '*鉄骨工事', '1. 鋼材はSS400とする。', '2. 溶接棒は低水素系とする。',
      '3. 高力ボルトはF10Tとする。',
    ],
  ];
  columns.forEach((lines, i) => {
    let y = 80;
    for (const text of lines) {
      if (text.startsWith('*')) sheet.text(90 + i * 480, (y += 34), 14, text.slice(1));
      else sheet.text(90 + i * 480 + (text.startsWith(' ') ? 16 : 0), (y += 20), 10, text.trim());
    }
  });
  return sheet.page;
}

function drawn(isNew) {
  const sheet = new Sheet();
  sheet.axes(['1', '2', '3', '4', '5'], ['C', 'B', 'A'], 200, 160, 150, (x, y, text) => sheet.circle(x, y, 9).drawn(x, y, 9, text));
  sheet.box(196, 156, 608, 308).line(350, 310, 800, 310).line(350, 314, 800, 314);
  if (isNew) sheet.line(500, 314, 500, 464).line(504, 314, 504, 464);
  return sheet.page;
}

function bare(isNew) {
  const sheet = new Sheet().box(200, 150, 640, 420).circle(520, 360, 120).circle(520, 360, 60).line(200, 360, 840, 360).line(520, 150, 520, 570);
  if (isNew) sheet.circle(815, 200, 14);
  return sheet.page;
}

/**
 * A set of four sheets in the American way: a strip down the right side with
 * the project, the title of the sheet and its number, neither of these under
 * a word that says what it is. The new set has a wall more on the second sheet.
 */
function set(isNew) {
  const sheets = [
    ['A-101', ['FIRST FLOOR', 'PLAN']],
    ['A-102', ['SECOND FLOOR', 'PLAN']],
    ['A-201', ['BUILDING', 'ELEVATIONS']],
    ['A-301', ['WALL SECTIONS']],
  ];
  return sheets.map(([number, title], i) => {
    const sheet = new Sheet().box(30, 30, W - 60, H - 60).line(W - 190, 30, W - 190, H - 30);
    sheet.box(120 + 40 * i, 140, 520, 380).line(120 + 40 * i, 330, 640 + 40 * i, 330).text(140 + 40 * i, 160, 8, `ROOM ${i + 1}01`);
    if (isNew && i === 1) sheet.line(400, 140, 400, 330).line(404, 140, 404, 330);
    for (const y of [150, 560, 640, 730]) sheet.line(W - 190, y, W - 30, y);
    sheet.text(W - 180, 60, 11, 'HILLSIDE HOUSE').text(W - 180, 78, 8, '12 RIDGE ROAD');
    // Small words say what the office fills in; none says which is the title and which the number.
    [['PROJECT NO.', '26-104'], ['DATE', isNew ? '12.01.2026' : '09.14.2026'], ['DRAWN BY', 'KM']].forEach(([label, value], at) => {
      sheet.text(W - 180, 574 + 24 * at, 6, label).text(W - 110, 574 + 24 * at, 8, value);
      if (at > 0) sheet.line(W - 190, 562 + 24 * at, W - 30, 562 + 24 * at);
    });
    title.forEach((line, at) => sheet.text(W - 180, 665 + 18 * at, 13, line));
    return sheet.text(W - 180, 770, 26, number).page;
  });
}

/**
 * Five pages out of a book: lines of text, and at the foot of each the number
 * it has in the book, which is not the one it has in the file. The new one
 * says something else in a line of its third page.
 */
function book(isNew) {
  return [12, 13, 14, 15, 16].map((printed, i) => {
    const sheet = new Sheet();
    sheet.text(120, 90, 16, `${i + 3}. Section ${'ABCDE'[i]}`);
    for (let line = 0; line < 24; line++) {
      const changed = isNew && i === 2 && line === 7;
      sheet.text(120, 130 + 22 * line, 10, changed ? 'The contractor shall submit the samples within 14 days.' : `Line ${line + 1} of section ${'ABCDE'[i]} says what is to be done, and by whom it is to be done.`);
    }
    return sheet.named(W / 2, H - 50, 10, `- ${printed} -`).page;
  });
}

/** For every kind of sheet the older one and the newer one, as pages for buildPdf. */
export function placePairs() {
  const kinds = { plans, details, circuit, rooms, notes, drawn, bare };
  const one = Object.entries(kinds).map(([name, draw]) => [name, { old: [draw(false)], new: [draw(true)] }]);
  // …and of several pages: a set of drawings, pages of a book.
  const several = Object.entries({ set, book }).map(([name, draw]) => [name, { old: draw(false), new: draw(true) }]);
  return Object.fromEntries([...one, ...several]);
}
