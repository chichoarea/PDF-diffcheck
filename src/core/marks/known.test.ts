import { describe, expect, it } from 'vitest';
import { DEFAULT_PARAMS } from '../params';
import type { StrokeEntity } from '../strokes';
import { knownOf, readSheet, type NoteThere } from './known';
import type { MarkSheet } from './legend';
import { circle, crossed, diamond, line, markTable, plainLegend, sheetOf, square, triangle, upended, words } from './testMarks';

const params = DEFAULT_PARAMS.marks;
const TABLE = markTable(40, 100, [
  { mark: diamond, cells: ['引寄せ金物S', '6.2kN以上'] },
  { mark: crossed, cells: ['柱脚金物', '15.0kN以上'] },
]);
/** The same marks on other posts of the plan, as large as they are drawn there. */
const elsewhere = [...diamond(400, 300, 5), ...diamond(460, 300, 5), ...crossed(520, 300, 5), ...crossed(580, 300, 5)];

/** Both sheets, and on the new one some lines more. */
const sheetsOf = (old: MarkSheet, now: MarkSheet, more: readonly StrokeEntity[] = []) => ({ old: readSheet(old, params), new: readSheet(sheetOf(now, { lines: more }), params) });

const ptsOf = (lines: readonly StrokeEntity[]) => lines.map(({ pts }) => pts);
const told = (was: readonly StrokeEntity[], now: readonly StrokeEntity[], more: { old?: StrokeEntity[]; new?: StrokeEntity[]; notes?: NoteThere[]; kind?: 'moved' } = {}) =>
  knownOf(
    { kind: more.kind ?? (was.length === 0 ? 'added' : now.length === 0 ? 'removed' : 'changed'), was: ptsOf(was), now: ptsOf(now) },
    {
      old: readSheet(sheetOf(TABLE, { lines: [...elsewhere, ...was, ...(more.old ?? [])] }), params),
      new: readSheet(sheetOf(TABLE, { lines: [...elsewhere, ...now, ...(more.new ?? [])] }), params),
    },
    more.notes ?? [],
    params,
  );

describe('knownOf', () => {
  it('says what a mark was and what it is, by the words the sheet has beside it', () => {
    expect(told(diamond(700, 300, 5), crossed(700, 300, 5))).toEqual({ mark: { old: ['引寄せ金物S', '6.2kN以上'], new: ['柱脚金物', '15.0kN以上'] } });
    expect(told([], crossed(700, 300, 5))).toEqual({ mark: { old: null, new: ['柱脚金物', '15.0kN以上'] } });
    expect(told(diamond(700, 300, 5), [])).toEqual({ mark: { old: ['引寄せ金物S', '6.2kN以上'], new: null } });
  });

  it('says that other lines inside of it changed, too, as the post a mark is drawn round', () => {
    const post = (r: number) => square(700, 300, r, { width: 0.2 });
    expect(told([...diamond(700, 300, 5), ...post(1.5)], [...crossed(700, 300, 5), ...post(1.2)])).toEqual({
      mark: { old: ['引寄せ金物S', '6.2kN以上'], new: ['柱脚金物', '15.0kN以上'] },
      rest: true,
    });
    // Drawn with the pen of the mark they are part of it, and it is another one.
    expect(told([...diamond(700, 300, 5), ...square(700, 300, 1.5)], crossed(700, 300, 5))).toBeUndefined();
  });

  it('takes a mark for the one of the table only where it is drawn with the pen the others are drawn with', () => {
    const [thin, bold] = [{ width: 0.2 }, { width: 1.2 }];
    const others = { lines: [...diamond(400, 300, 5, bold), ...diamond(450, 300, 5, bold), ...crossed(500, 300, 4, bold), ...crossed(520, 300, 4, thin), ...crossed(540, 300, 4, thin)] };
    const known = (pen: { width: number }) => knownOf({ kind: 'added', was: [], now: ptsOf(crossed(700, 300, 4, pen)) }, sheetsOf(sheetOf(TABLE, others), sheetOf(TABLE, others), crossed(700, 300, 4, pen)), [], params);
    expect(known(bold)).toEqual({ mark: { old: null, new: ['柱脚金物', '15.0kN以上'] } });
    // The posts of that sheet are drawn so.
    expect(known(thin)).toBeUndefined();
  });

  it('sees no empty ring where a number is written in it, though the text goes on beside it', () => {
    const table = markTable(40, 100, [{ mark: circle, cells: ['本杭', ''] }, { mark: crossed, cells: ['試験杭', ''] }]);
    const rings = [400, 420, 440].flatMap((x) => circle(x, 300, 3));
    const known = (texts: ReturnType<typeof words>[]) => {
      const sheet = sheetOf({ ...table, texts: table.texts.filter(({ text }) => text !== '') }, { lines: rings, texts });
      return knownOf({ kind: 'added', was: [], now: ptsOf(circle(700, 300, 3)) }, sheetsOf(sheet, sheet, circle(700, 300, 3)), [], params);
    };
    expect(known([])).toEqual({ mark: { old: null, new: ['本杭'] } });
    expect(known([words('5.発生材の処理', 698, 300, 5)])).toBeUndefined();
  });

  it('sees no mark in what is only full of lines', () => {
    // The outlines of bold letters, a line wherever one looks.
    const letters = Array.from({ length: 21 }, (_, n) => [line(690 + n, 295, 690 + n, 305), line(690, 295 + n / 2, 710, 295 + n / 2)]).flat();
    expect(told([], letters)).toBeUndefined();
  });

  it('knows a mark by its form, however many lines it is drawn with', () => {
    // As a plotter writes a ring: short lines from dot to dot, and never the same dots.
    const dotted = (x: number, y: number, r: number, parts: number) => {
      const at = (n: number) => [x + r * Math.cos((2 * Math.PI * n) / parts), y + r * Math.sin((2 * Math.PI * n) / parts)].map((v) => 0.24 * Math.round(v / 0.24)) as [number, number];
      return [...Array.from({ length: parts }, (_, n) => line(...at(n), ...at(n + 1))), line(x - r, y, x + r, y)];
    };
    const legend = plainLegend(60, 100, [{ mark: (x, y) => dotted(x, y, 3.7, 40), text: 'コンセント' }, { mark: triangle, text: '点検口' }]);
    const now = dotted(700.1, 300.07, 4.1, 48);
    const known = knownOf({ kind: 'added', was: [], now: ptsOf(now) }, sheetsOf(legend, legend, now), [], params);
    expect(known).toEqual({ mark: { old: null, new: ['コンセント'] } });
  });

  it('knows a mark that is turned along its wall, unless the sheet has another for it', () => {
    const left = (x: number, y: number, r = 3) => [line(x - r, y, x + r, y - r), line(x + r, y - r, x + r, y + r), line(x - r, y, x + r, y + r)];
    const others = [...triangle(400, 300, 3), ...upended(500, 300, 3)];
    const board = { mark: triangle, text: '構造用合板' };
    const known = (rows: Parameters<typeof plainLegend>[2]) => {
      const legend = plainLegend(60, 100, rows);
      return knownOf({ kind: 'added', was: [], now: ptsOf(left(700, 300)) }, sheetsOf(sheetOf(legend, { lines: others }), sheetOf(legend, { lines: others }), left(700, 300)), [], params);
    };
    expect(known([board, { mark: diamond, text: '金物' }])).toEqual({ mark: { old: null, new: ['構造用合板'] } });
    expect(known([board, { mark: upended, text: '水上' }])).toBeUndefined();
  });

  it('tells marks apart by the letters beside them', () => {
    const socket = (x: number, y: number, r: number) => [...circle(x, y, r), line(x - r, y, x + r, y)];
    const table = markTable(40, 100, [
      { mark: socket, cells: ['コンセント', ''] },
      { mark: socket, cells: ['防水コンセント', ''] },
      { mark: triangle, cells: ['点検口', ''] },
    ]);
    const legend = { ...table, texts: [...table.texts.filter(({ text }) => text !== ''), words('WP', 52, 118, 3)] };
    const known = (tags: ReturnType<typeof words>[]) => knownOf({ kind: 'added', was: [], now: ptsOf(socket(700, 300, 3)) }, sheetsOf(legend, sheetOf(legend, { texts: tags }), socket(700, 300, 3)), [], params);
    expect(known([])).toEqual({ mark: { old: null, new: ['コンセント'] } });
    expect(known([words('WP', 704, 297, 3)])).toEqual({ mark: { old: null, new: ['防水コンセント'] } });
    // Other letters: neither of the two.
    expect(known([words('H', 704, 297, 3)])).toBeUndefined();
  });

  it('says that the same lines are drawn with another pen', () => {
    const run = [line(600, 300, 660, 300), line(660, 300, 660, 340)];
    const pen = (change: Partial<StrokeEntity>) => {
      const now = run.map((one) => ({ ...one, ...change }));
      return knownOf({ kind: 'changed', was: ptsOf(run), now: ptsOf(now) }, { old: readSheet(sheetOf({ lines: run }), params), new: readSheet(sheetOf({ lines: now }), params) }, [], params);
    };
    expect(pen({ dashes: [0, 0.4, 0.6, 1] })).toEqual({ pen: { dashed: true } });
    expect(pen({ width: 1 })).toEqual({ pen: { width: [0.5, 1] } });
    expect(pen({ color: '#ff0000' })).toEqual({ pen: { colour: true } });
  });

  it('says how far a mark went that still covers some of itself', () => {
    const [was, now] = [triangle(700, 300, 3), triangle(698, 300, 3)];
    // Of the side along the wall only the end that is bare now is told.
    const pieces = { was: [...ptsOf(was).slice(1), [701, 303, 703, 303]], now: [...ptsOf(now).slice(1), [695, 303, 697, 303]] };
    expect(knownOf({ kind: 'changed', ...pieces }, { old: readSheet(sheetOf({ lines: was }), params), new: readSheet(sheetOf({ lines: now }), params) }, [], params)).toEqual({ shift: [-2, 0] });
  });

  it('knows a mark of which only some lines are new', () => {
    // The two diagonals make a post of a box that the sheet does not explain.
    const box = square(700, 300, 5);
    const crossing = crossed(700, 300, 5).slice(4);
    expect(told([], crossing, { old: box, new: box })).toBeUndefined();
  });

  it('says nothing of a mark the sheet does not explain, nor where more changed around it', () => {
    expect(told(triangle(700, 300, 5), [])).toBeUndefined();
    expect(told(diamond(700, 300, 5), triangle(700, 300, 5))).toBeUndefined();
    expect(told(diamond(700, 300, 5), [...crossed(700, 300, 5), line(705, 300, 760, 300)])).toBeUndefined();
  });

  it('takes a plain shape for a mark only where the sheet has more of it at that size', () => {
    const sheet = plainLegend(60, 100, [{ mark: square, text: '柱' }, { mark: triangle, text: 'コンセント' }]);
    const now = square(700, 300, 9);
    const known = (others: StrokeEntity[]) =>
      knownOf({ kind: 'added', was: [], now: ptsOf(now) }, sheetsOf(sheetOf(sheet, { lines: others }), sheetOf(sheet, { lines: others }), now), [], params);
    expect(known([])).toBeUndefined();
    expect(known([...square(400, 300, 9), ...square(500, 300, 9)])).toEqual({ mark: { old: null, new: ['柱'] } });
  });

  it('does not take a mark with a letter in it for the one without', () => {
    const sheet = plainLegend(60, 100, [{ mark: circle, text: '照明' }, { mark: triangle, text: 'コンセント' }]);
    const now = circle(700, 300, 4);
    const others = [...circle(400, 300, 4), ...circle(500, 300, 4)];
    const known = (texts: ReturnType<typeof words>[]) =>
      knownOf({ kind: 'added', was: [], now: ptsOf(now) }, sheetsOf(sheetOf(sheet, { lines: others }), sheetOf(sheet, { lines: others, texts }), now), [], params);
    expect(known([])).toEqual({ mark: { old: null, new: ['照明'] } });
    expect(known([words('3', 698.5, 300, 5)])).toBeUndefined();
  });

  it('says how far the same lines went, and which mark they are where the sheet says it', () => {
    expect(told(triangle(700, 300, 3), triangle(692, 300, 3))).toEqual({ shift: [-8, 0] });
    expect(told(diamond(700, 300, 5), diamond(700, 312, 5))).toEqual({ shift: [0, 12], mark: { old: ['引寄せ金物S', '6.2kN以上'], new: ['引寄せ金物S', '6.2kN以上'] } });
    // Larger, or with a line more, it is not the same.
    expect(told(triangle(700, 300, 3), triangle(692, 300, 3.5))).toBeUndefined();
    expect(told(triangle(700, 300, 3), [...triangle(692, 300, 3), line(689, 310, 695, 310)])).toBeUndefined();
    // Two lines are too few to tell one thing by, but for what the comparison found moved as it was.
    expect(told([line(700, 300, 720, 300)], [line(700, 306, 720, 306)])).toBeUndefined();
    expect(told([line(700, 300, 720, 300)], [line(700, 306, 720, 306)], { kind: 'moved' })).toEqual({ shift: [0, 6] });
  });

  const note = (kind: NoteThere['kind'], old: [number, number] | null, now: [number, number] | null): NoteThere => {
    const at = (place: [number, number] | null) => place && words('火打2本以上', place[0], place[1]).bbox;
    return { kind, text: '火打2本以上', old: at(old), new: at(now), size: 6 };
  };
  /** From the thing it speaks of to a shelf beside the note. */
  const leader = (x: number, y: number) => [line(600, 400, x - 14, y), line(x - 14, y, x - 1, y)];

  it('says that a leader went with its note', () => {
    const notes = [note('moved', [700, 300], [740, 330])];
    expect(told(leader(700, 300), leader(740, 330), { notes })).toEqual({ leader: { note: '火打2本以上', kind: 'moved' } });
    // Where only one end of it is told by itself, that belongs to it all the same.
    expect(told(leader(700, 300).slice(1), [], { notes })).toEqual({ leader: { note: '火打2本以上', kind: 'moved' } });
    expect(told([], leader(740, 330).slice(1), { notes })).toEqual({ leader: { note: '火打2本以上', kind: 'moved' } });
    expect(told([], leader(740, 330), { notes: [note('added', null, [740, 330])] })).toEqual({ leader: { note: '火打2本以上', kind: 'added' } });
  });

  it('names the notes of two leaders from the top down, whichever line comes first', () => {
    const upper = note('added', null, [740, 330]);
    const lower = { ...note('added', null, [740, 360]), text: '梁せい105以上' };
    const lines = [...leader(740, 360).slice(1), ...leader(740, 330).slice(1)];
    for (const some of [lines, [...lines].reverse()]) {
      expect(told([], some, { notes: [lower, upper] })).toEqual({ leader: { note: '火打2本以上、梁せい105以上', kind: 'added' } });
    }
  });

  it('takes no wall beside a label for a leader', () => {
    const notes = [note('added', null, [740, 330])];
    const wall = [line(600, 328, 739, 328), line(600, 332, 739, 332)];
    expect(told([], wall, { notes })).toBeUndefined();
    expect(told([], [line(600, 400, 700, 400)], { notes })).toBeUndefined();
    // More changed than the leader.
    expect(told([], [...leader(740, 330), line(400, 400, 420, 420)], { notes })).toBeUndefined();
  });
});
