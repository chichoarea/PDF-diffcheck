import { describe, expect, it } from 'vitest';
import { DEFAULT_PARAMS } from '../params';
import type { StrokeEntity } from '../strokes';
import { marksChanged } from './changed';
import { readSheet } from './placed';
import type { MarkSheet } from './legend';
import { changesOf, circle, crossed, diamond, filled, hook, line, loose, markTable, plainLegend, sheetOf, square, triangle, upended, words } from './testMarks';

const params = DEFAULT_PARAMS.marks;

/** A mark on the sheet: its lines, what is written in it and beside it, what it is filled with. */
type Drawn = Partial<MarkSheet>;
type Draw = (x: number, y: number, r?: number) => Drawn;
const ringed = (letter: string, mark = circle): Draw => (x, y, r = 5) => ({ lines: mark(x, y, r), texts: [words(letter, x - 0.28 * 1.2 * r, y, 1.2 * r)] });
const bars: Draw = (x, y, r = 5) => ({ lines: [...circle(x, y, r), line(x - r / 3, y - r / 2, x - r / 3, y + r / 2), line(x + r / 3, y - r / 2, x + r / 3, y + r / 2)] });
const rings: Draw = (x, y, r = 5) => ({ lines: [...circle(x, y, r), ...circle(x, y, r / 2)] });
const plain: Draw = (x, y, r = 5) => ({ lines: circle(x, y, r) });
const dotted: Draw = (x, y, r = 5) => ({ lines: circle(x, y, r), fills: [filled(circle(x, y, 0.4 * r))] });
const disc: Draw = (x, y, r = 5) => ({ fills: [filled(circle(x, y, r))] });
const wedge: Draw = (x, y, r = 5) => ({ fills: [filled(upended(x, y, r))] });
const turnedWedge: Draw = (x, y, r = 5) => ({ fills: [filled(triangle(x, y, r))] });
const smoke = ringed('S');
const heat = ringed('H');
const switched: Draw = (x, y, r = 5) => ({ lines: hook(x, y, r) });
const socket: Draw = (x, y, r = 5) => ({ lines: [...circle(x, y, r), line(x - r, y, x + r, y)] });
const wet: Draw = (x, y, r = 5) => sheetOf(socket(x, y, r), { texts: [words('WP', x + r + 1, y, 5)] });
const cross: Draw = (x, y, r = 5) => ({ lines: loose(x, y, r) });

/** What the legend of the sheets says of each, one below the other. */
const SAID: [Draw, string][] = [[smoke, '煙感知器'], [heat, '熱感知器'], [bars, '2口コンセント'], [rings, 'ダウンライト'], [dotted, 'スポットライト'], [disc, '庭園灯'], [wedge, 'スピーカ'], [switched, 'スイッチ'], [cross, '電話用端子'], [plain, '引掛シーリング']];
const LEGEND = sheetOf(...SAID.map(([draw, text], n) => sheetOf(draw(60, 100 + 16 * n, 4), { texts: [words(text, 76, 100 + 16 * n)] })));
/** Each of them twice more in the drawing, a little larger than in the legend. */
const PLAN = sheetOf(...SAID.flatMap(([draw], n) => [draw(300, 100 + 40 * n), draw(360, 100 + 40 * n)]));

/** What is told of the marks between two sheets, and what of the lines and the texts is left. */
function told(was: readonly Drawn[], now: readonly Drawn[], around: Drawn = sheetOf(LEGEND, PLAN)) {
  const [old, next] = [sheetOf(around, ...was), sheetOf(around, ...now)];
  const changes = changesOf(old, next);
  const { marks, strokes, fills } = marksChanged(changes, { old: readSheet(old, params), new: readSheet(next, params) }, params);
  const taken = new Set(marks.flatMap(({ texts }) => texts));
  return { marks: marks.map(({ kind, known }) => ({ kind, ...known })), left: { lines: strokes.length, texts: changes.texts.filter((text) => !taken.has(text)).length, fills: fills.old.length + fills.new.length } };
}
const NOTHING = { lines: 0, texts: 0, fills: 0 };
const [X, Y] = [700, 300];

describe('marksChanged', () => {
  it('tells of a mark with a letter in it as one', () => {
    expect(told([], [smoke(X, Y)])).toEqual({ marks: [{ kind: 'added', mark: { old: null, new: ['煙感知器'] } }], left: NOTHING });
    expect(told([smoke(X, Y)], [])).toEqual({ marks: [{ kind: 'removed', mark: { old: ['煙感知器'], new: null } }], left: NOTHING });
    expect(told([smoke(X, Y)], [smoke(X + 60, Y)])).toEqual({ marks: [{ kind: 'moved', mark: { old: ['煙感知器'], new: ['煙感知器'] }, shift: [60, 0] }], left: NOTHING });
  });

  it('knows that another letter makes it another mark', () => {
    expect(told([smoke(X, Y)], [heat(X, Y)])).toEqual({ marks: [{ kind: 'changed', mark: { old: ['煙感知器'], new: ['熱感知器'] } }], left: NOTHING });
    // A letter the legend does not have: only the text changed.
    expect(told([smoke(X, Y)], [ringed('T')(X, Y)])).toEqual({ marks: [], left: { lines: 0, texts: 1, fills: 0 } });
  });

  it('takes what a mark is filled with for part of it', () => {
    expect(told([], [dotted(X, Y)])).toEqual({ marks: [{ kind: 'added', mark: { old: null, new: ['スポットライト'] } }], left: NOTHING });
    expect(told([dotted(X, Y)], [plain(X, Y)])).toEqual({ marks: [{ kind: 'changed', mark: { old: ['スポットライト'], new: ['引掛シーリング'] } }], left: NOTHING });
  });

  it('knows a mark that has no lines and is only filled', () => {
    expect(told([], [disc(X, Y)])).toEqual({ marks: [{ kind: 'added', mark: { old: null, new: ['庭園灯'] } }], left: NOTHING });
    expect(told([wedge(X, Y)], [wedge(X, Y + 30)])).toEqual({ marks: [{ kind: 'moved', mark: { old: ['スピーカ'], new: ['スピーカ'] }, shift: [0, 30] }], left: NOTHING });
    expect(told([disc(X, Y)], [wedge(X, Y)])).toEqual({ marks: [{ kind: 'changed', mark: { old: ['庭園灯'], new: ['スピーカ'] } }], left: NOTHING });
    expect(told([wedge(X, Y)], [turnedWedge(X, Y)])).toEqual({ marks: [{ kind: 'changed', mark: { old: ['スピーカ'], new: ['スピーカ'] }, turn: 180 }], left: NOTHING });
  });

  it('knows a mark whose lines do not touch one another', () => {
    expect(told([], [cross(X, Y)])).toEqual({ marks: [{ kind: 'added', mark: { old: null, new: ['電話用端子'] } }], left: NOTHING });
  });

  it('knows the marks of what was drawn in one go, and leaves the wiring between them', () => {
    const wires = { lines: [line(X + 5, Y, X + 45, Y), line(X + 55, Y, X + 95, Y), line(X + 100, Y + 5, X + 100, Y + 60)] };
    const { marks, left } = told([], [bars(X, Y), smoke(X + 50, Y), bars(X + 100, Y), wires]);
    expect(marks).toEqual([{ kind: 'added', mark: { old: null, new: ['2口コンセント'] } }, { kind: 'added', mark: { old: null, new: ['煙感知器'] } }, { kind: 'added', mark: { old: null, new: ['2口コンセント'] } }]);
    expect(left).toEqual({ lines: 3, texts: 0, fills: 0 });
  });

  it('knows two marks that changed places, though they have a ring in common', () => {
    const { marks, left } = told([rings(X, Y), bars(X + 80, Y)], [bars(X, Y), rings(X + 80, Y)]);
    expect(left).toEqual(NOTHING);
    expect(marks).toHaveLength(2);
    expect(marks).toEqual(expect.arrayContaining([
      { kind: 'moved', mark: { old: ['ダウンライト'], new: ['ダウンライト'] }, shift: [80, 0] },
      { kind: 'moved', mark: { old: ['2口コンセント'], new: ['2口コンセント'] }, shift: [-80, 0] },
    ]));
  });

  it('takes no part of a mark for another one', () => {
    // The inner ring of a mark the legend does not have is not the plain ring it has.
    const target: Draw = (x, y) => ({ lines: [...circle(x, y, 5), ...circle(x, y, 2.5), line(x, y - 5, x, y - 2.5)] });
    const around = sheetOf(LEGEND, PLAN, target(500, 100), target(540, 100), target(580, 100));
    const without: Draw = (x, y) => ({ lines: target(x, y).lines!.filter((_, n) => n < 4 || n > 7) });
    expect(told([without(X, Y)], [target(X, Y)], around)).toEqual({ marks: [], left: { lines: 4, texts: 0, fills: 0 } });
  });

  it('says that a mark was turned, and that it was turned over', () => {
    expect(told([bars(X, Y)], [{ lines: [...circle(X, Y, 5), line(X - 2.5, Y - 5 / 3, X + 2.5, Y - 5 / 3), line(X - 2.5, Y + 5 / 3, X + 2.5, Y + 5 / 3)] }])).toEqual({ marks: [{ kind: 'changed', mark: { old: ['2口コンセント'], new: ['2口コンセント'] }, turn: 90 }], left: NOTHING });
    // Turned as a drafter does, by a corner of it: it stands a little off.
    const [turnedOnce] = [hook(X, Y, 5).map((one): StrokeEntity => ({ ...one, pts: one.pts.map((_, n) => (n % 2 === 0 ? X - (one.pts[n + 1]! - Y) + 0.4 : Y + (one.pts[n - 1]! - X) + 0.3)) }))];
    expect(told([switched(X, Y)], [{ lines: turnedOnce }])).toEqual({ marks: [{ kind: 'changed', mark: { old: ['スイッチ'], new: ['スイッチ'] }, turn: 90 }], left: NOTHING });
    const mirrored = { lines: hook(X, Y, 5).map((one): StrokeEntity => {
      const pts = one.pts.map((v, n) => (n % 2 === 0 ? 2 * X - v : v));
      return { ...one, pts: one.kind === 'line' && pts[0]! > pts[2]! ? [pts[2]!, pts[3]!, pts[0]!, pts[1]!] : pts };
    }) };
    expect(told([switched(X, Y)], [mirrored])).toEqual({ marks: [{ kind: 'changed', mark: { old: ['スイッチ'], new: ['スイッチ'] }, turn: 0, flipped: true }], left: NOTHING });
    expect(told([], [mirrored])).toEqual({ marks: [{ kind: 'added', mark: { old: null, new: ['スイッチ'] } }], left: NOTHING });
  });

  it('tells marks apart by the letters beside them, and takes those with them', () => {
    const table = markTable(40, 100, [
      { mark: (x, y, r) => [...socket(x, y, r).lines!], cells: ['コンセント', ''] },
      { mark: (x, y, r) => [...socket(x, y, r).lines!], cells: ['防水コンセント', ''] },
      { mark: triangle, cells: ['点検口', ''] },
    ]);
    const around = sheetOf({ ...table, texts: [...table.texts.filter(({ text }) => text !== ''), words('WP', 52, 118, 3)] }, socket(400, 300), socket(440, 300));
    expect(told([], [wet(X, Y)], around)).toEqual({ marks: [{ kind: 'added', mark: { old: null, new: ['防水コンセント'] } }], left: NOTHING });
    expect(told([socket(X, Y)], [wet(X, Y)], around)).toEqual({ marks: [{ kind: 'changed', mark: { old: ['コンセント'], new: ['防水コンセント'] } }], left: NOTHING });
    // The number of a circuit beside it is none of its own: it is told by itself.
    expect(told([], [socket(X, Y), { texts: [words('c12', X + 6, Y, 5)] }], around)).toEqual({ marks: [{ kind: 'added', mark: { old: null, new: ['コンセント'] } }], left: { lines: 0, texts: 1, fills: 0 } });
  });

  it('knows marks that are drawn with lines of no width, as thin as the printer can', () => {
    const thin = ({ lines = [], ...rest }: Drawn): Drawn => ({ ...rest, lines: lines.map((one) => ({ ...one, width: 0 })) });
    expect(told([], [thin(bars(X, Y))], thin(sheetOf(LEGEND, PLAN)))).toEqual({ marks: [{ kind: 'added', mark: { old: null, new: ['2口コンセント'] } }], left: NOTHING });
  });

  it('knows one that went elsewhere while the legend puts it in other words', () => {
    const [was, now] = ['煙感知器 2種', '煙感知器 3種'].map((text, n) => sheetOf(PLAN, { ...LEGEND, texts: LEGEND.texts.map((one) => (one.text === '煙感知器' ? words(text, 76, 100) : one)) }, smoke(X + 60 * n, Y))) as [MarkSheet, MarkSheet];
    const { marks } = marksChanged(changesOf(was, now), { old: readSheet(was, params), new: readSheet(now, params) }, params);
    expect(marks.map(({ kind, known }) => ({ kind, ...known }))).toEqual([{ kind: 'moved', mark: { old: ['煙感知器 2種'], new: ['煙感知器 3種'] }, shift: [60, 0] }]);
  });

  it('knows one that went where it stands on other lines, by the lines that are new there', () => {
    const wall = { lines: [line(X + 20, Y - 40, X + 20, Y + 40), line(X + 20, Y - 3, X + 60, Y - 3), line(X + 20, Y + 3, X + 60, Y + 3)], texts: [words('BP cde', X + 38, Y + 2, 5)] };
    const around = sheetOf(LEGEND, PLAN, wall);
    expect(told([], [bars(X + 40, Y)], around).marks).toEqual([]);
    expect(told([bars(X, Y)], [bars(X + 40, Y)], around).marks).toEqual([{ kind: 'moved', mark: { old: ['2口コンセント'], new: ['2口コンセント'] }, shift: [40, 0] }]);
    // …and where another of its kind is put in elsewhere.
    expect(told([bars(X, Y), rings(X, Y - 90)], [bars(X + 40, Y), bars(X, Y - 90)], around).marks.map(({ kind, mark }) => [kind, mark?.old, mark?.new])).toEqual([['moved', ['2口コンセント'], ['2口コンセント']], ['changed', ['ダウンライト'], ['2口コンセント']]]);
    // Less of it than all is no more than lines.
    expect(told([bars(X, Y)], [{ lines: bars(X + 40, Y).lines!.slice(0, -1) }], around).marks).toEqual([{ kind: 'removed', mark: { old: ['2口コンセント'], new: null } }]);
  });

  it('says that one is drawn another way, where the legend has two of one name, as it is and as it is new', () => {
    const legend = markTable(60, 100, [{ mark: diamond, cells: ['HYDRANT'] }, { mark: crossed, cells: ['HYDRANT'] }, { mark: triangle, cells: ['VALVE'] }], [16, 90]);
    const around = sheetOf(PLAN, legend, { lines: [...diamond(500, 300, 3), ...crossed(540, 300, 3), ...triangle(580, 300, 3)] });
    const known = (was: StrokeEntity[], now: StrokeEntity[]) => told([{ lines: was }], [{ lines: now }], around).marks;
    expect(known(diamond(X, Y, 3), crossed(X, Y, 3))).toEqual([{ kind: 'changed', mark: { old: ['HYDRANT'], new: ['HYDRANT'] } }]);
    expect(known(diamond(X, Y, 3), triangle(X, Y, 3))).toEqual([{ kind: 'changed', mark: { old: ['HYDRANT'], new: ['VALVE'] } }]);
  });

  it('knows a mark that is a character, but not the sign before the item of a list', () => {
    const signs = (x: number, y: number, sign = '◎') => ({ texts: [words(sign, x - 3, y)] });
    const legend = sheetOf({ texts: [words('◎', 60, 400), words('床コンセント', 76, 400), words('●', 60, 414), words('スイッチ', 76, 414), words('▲', 60, 428), words('換気扇', 76, 428)] });
    const around = sheetOf(PLAN, legend);
    const said = (was: Partial<MarkSheet>[], now: Partial<MarkSheet>[]) => told(was, now, around).marks.map(({ kind, mark }) => `${kind} ${mark!.old ?? ''}→${mark!.new ?? ''}`);
    expect(said([], [signs(700, 300)])).toEqual(['added →床コンセント']);
    expect(said([signs(700, 300)], [])).toEqual(['removed 床コンセント→']);
    expect(said([signs(700, 300)], [signs(700, 300, '●')])).toEqual(['changed 床コンセント→スイッチ']);
    expect(said([signs(700, 300)], [signs(722, 300)])).toEqual(['moved 床コンセント→床コンセント']);
    expect(said([], [signs(700, 300), { texts: [words('施工は図示による。', 706, 300)] }])).toEqual([]);
  });

  it('sees no mark put in where the legend itself has a new one: it is explained there, and stands nowhere', () => {
    const [last, ...rest] = [...SAID].reverse();
    const before = sheetOf(...rest.reverse().map(([draw, text], n) => sheetOf(draw(60, 100 + 16 * n, 4), { texts: [words(text, 76, 100 + 16 * n)] })), PLAN);
    expect(told([], [last![0](60, 100 + 16 * rest.length, 4), { texts: [words(last![1], 76, 100 + 16 * rest.length)] }], before).marks).toEqual([]);
  });

  it('takes the little ring of a switch the legend does not have for no lamp', () => {
    const around = sheetOf(LEGEND, PLAN, ...[500, 540, 580].map((x) => ({ lines: [...circle(x, 100, 1.6), line(x, 100 - 1.6, x + 5, 92)] })));
    expect(told([], [{ lines: [...circle(X, Y, 1.6), line(X, Y - 1.6, X + 5, Y - 8)] }], around).marks).toEqual([]);
  });

  it('takes the two lines of a wall through a ring for no part of it', () => {
    const wall = { lines: [line(X - 5 / 3, 200, X - 5 / 3, 400), line(X + 5 / 3, 200, X + 5 / 3, 400)] };
    expect(told([wall], [wall, plain(X, Y)]).marks).toEqual([{ kind: 'added', mark: { old: null, new: ['引掛シーリング'] } }]);
  });

  it('leaves alone what stayed, and a mark of which only some lines are new', () => {
    // A wall drawn anew beside a mark, and right through where it stands.
    const wall = (x: number) => ({ lines: [line(x, 200, x, 400, { width: 0.2 })] });
    expect(told([smoke(X, Y), wall(X + 7)], [smoke(X, Y), wall(X + 9)]).marks).toEqual([]);
    const around = sheetOf(markTable(40, 100, [{ mark: diamond, cells: ['引寄せ金物', ''] }, { mark: crossed, cells: ['柱脚金物', ''] }]), { lines: [...diamond(400, 300, 5), ...crossed(460, 300, 5)] });
    // The two diagonals make a post of a box that the sheet does not explain.
    expect(told([{ lines: square(X, Y, 5) }], [{ lines: crossed(X, Y, 5) }], around)).toEqual({ marks: [], left: { lines: 2, texts: 0, fills: 0 } });
  });

  describe('in a table of posts', () => {
    const TABLE = markTable(40, 100, [
      { mark: diamond, cells: ['引寄せ金物S', '6.2kN以上'] },
      { mark: crossed, cells: ['柱脚金物', '15.0kN以上'] },
    ]);
    /** The same marks on other posts of the plan, as large as they are drawn there. */
    const POSTS = sheetOf(TABLE, { lines: [...diamond(400, 300, 5), ...diamond(460, 300, 5), ...crossed(520, 300, 5), ...crossed(580, 300, 5)] });
    const known = (was: readonly StrokeEntity[], now: readonly StrokeEntity[], around: Drawn = POSTS) => told([{ lines: was }], [{ lines: now }], around).marks;
    const [TENSION, FOOT] = [['引寄せ金物S', '6.2kN以上'], ['柱脚金物', '15.0kN以上']];

    it('says what a mark was and what it is, by every cell of its row', () => {
      expect(known(diamond(X, Y, 5), crossed(X, Y, 5))).toEqual([{ kind: 'changed', mark: { old: TENSION, new: FOOT } }]);
      expect(known(diamond(X, Y, 5), diamond(X, Y + 12, 5))).toEqual([{ kind: 'moved', mark: { old: TENSION, new: TENSION }, shift: [0, 12] }]);
    });

    it('says that other lines inside of it changed, too, as the post a mark is drawn round', () => {
      const post = (r: number) => square(X, Y, r, { width: 0.2 });
      expect(known([...diamond(X, Y, 5), ...post(2)], [...crossed(X, Y, 5), ...post(1.2)])).toEqual([{ kind: 'changed', mark: { old: TENSION, new: FOOT }, rest: true }]);
      // Drawn with the pen of the mark they are part of it, and it is another one.
      expect(known([...diamond(X, Y, 5), ...square(X, Y, 1.5)], [])).toEqual([]);
    });

    it('takes a mark for the one of the table only where it is drawn with the pen the others are drawn with', () => {
      const [thin, bold] = [{ width: 0.2 }, { width: 1.2 }];
      const others = sheetOf(TABLE, { lines: [...diamond(400, 300, 5, bold), ...diamond(450, 300, 5, bold), ...crossed(500, 300, 4, bold), ...crossed(520, 300, 4, thin), ...crossed(540, 300, 4, thin)] });
      expect(known([], crossed(X, Y, 4, bold), others)).toEqual([{ kind: 'added', mark: { old: null, new: FOOT } }]);
      // The posts of that sheet are drawn so.
      expect(known([], crossed(X, Y, 4, thin), others)).toEqual([]);
    });

    it('sees no mark in what is only full of lines, nor in one the sheet does not explain', () => {
      // The outlines of bold letters, a line wherever one looks.
      const letters = Array.from({ length: 21 }, (_, n) => [line(690 + n, 295, 690 + n, 305), line(690, 295 + n / 2, 710, 295 + n / 2)]).flat();
      expect(known([], letters)).toEqual([]);
      expect(known(triangle(X, Y, 5), [])).toEqual([]);
    });
  });

  it('sees no empty ring where a number is written in it, though the text goes on beside it', () => {
    const table = markTable(40, 100, [{ mark: circle, cells: ['本杭', ''] }, { mark: crossed, cells: ['試験杭', ''] }]);
    const around = sheetOf({ ...table, texts: table.texts.filter(({ text }) => text !== '') }, ...[400, 420, 440].map((x) => ({ lines: circle(x, 300, 3) })));
    expect(told([], [{ lines: circle(X, Y, 3) }], around).marks).toEqual([{ kind: 'added', mark: { old: null, new: ['本杭'] } }]);
    expect(told([], [{ lines: circle(X, Y, 3), texts: [words('5.発生材の処理', X - 2, Y, 5)] }], around).marks).toEqual([]);
  });

  it('knows a mark by its form, however many lines it is drawn with', () => {
    // As a plotter writes a ring: short lines from dot to dot, and never the same dots.
    const dots = (x: number, y: number, r: number, parts: number) => {
      const at = (n: number) => [x + r * Math.cos((2 * Math.PI * n) / parts), y + r * Math.sin((2 * Math.PI * n) / parts)].map((v) => 0.24 * Math.round(v / 0.24)) as [number, number];
      return [...Array.from({ length: parts }, (_, n) => line(...at(n), ...at(n + 1))), line(x - r, y, x + r, y)];
    };
    const legend = plainLegend(60, 100, [{ mark: (x, y) => dots(x, y, 3.7, 40), text: 'コンセント' }, { mark: triangle, text: '点検口' }]);
    expect(told([], [{ lines: dots(700.1, 300.07, 4.1, 48) }], legend).marks).toEqual([{ kind: 'added', mark: { old: null, new: ['コンセント'] } }]);
  });

  it('knows a mark that is turned along its wall, unless the sheet has another for it', () => {
    const left = [line(X - 3, Y, X + 3, Y - 3), line(X + 3, Y - 3, X + 3, Y + 3), line(X - 3, Y, X + 3, Y + 3)];
    const board = { mark: triangle, text: '構造用合板' };
    const known = (rows: Parameters<typeof plainLegend>[2]) => told([], [{ lines: left }], sheetOf(plainLegend(60, 100, rows), { lines: [...triangle(400, 300, 3), ...upended(500, 300, 3)] })).marks;
    expect(known([board, { mark: diamond, text: '金物' }])).toEqual([{ kind: 'added', mark: { old: null, new: ['構造用合板'] } }]);
    expect(known([board, { mark: upended, text: '水上' }])).toEqual([]);
  });

  it('takes a plain shape for a mark at another size only where the other marks are drawn at that', () => {
    const legend = plainLegend(60, 100, [{ mark: square, text: '柱' }, { mark: triangle, text: 'コンセント' }]);
    const known = (...others: StrokeEntity[][]) => told([], [{ lines: square(X, Y, 9) }], sheetOf(legend, ...others.map((lines) => ({ lines })))).marks;
    expect(known()).toEqual([]);
    // However many there are: the ends of so many pipes.
    expect(known(square(400, 300, 9), square(500, 300, 9), square(600, 300, 9))).toEqual([]);
    const large = [triangle(400, 400, 9), triangle(500, 400, 9), triangle(600, 400, 9)];
    expect(known(square(400, 300, 9), square(500, 300, 9), ...large)).toEqual([{ kind: 'added', mark: { old: null, new: ['柱'] } }]);
    // Those inside of others are parts of them.
    expect(known([...square(400, 300, 9), ...square(400, 300, 14)], [...square(500, 300, 9), ...square(500, 300, 14)], ...large.slice(0, 1))).toEqual([]);
  });

  it('does not take a mark with a letter in it for the one without', () => {
    const around = sheetOf(plainLegend(60, 100, [{ mark: circle, text: '照明' }, { mark: triangle, text: 'コンセント' }]), plain(400, 300, 4), plain(500, 300, 4));
    expect(told([], [plain(X, Y, 4)], around).marks).toEqual([{ kind: 'added', mark: { old: null, new: ['照明'] } }]);
    expect(told([], [ringed('3')(X, Y, 4)], around).marks).toEqual([]);
  });
});
