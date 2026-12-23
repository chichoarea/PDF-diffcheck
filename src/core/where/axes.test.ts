import { describe, expect, it } from 'vitest';
import { DEFAULT_PARAMS } from '../params';
import { along, axesOf, axisName, fieldOf, fieldsOf, rowsOf, type Axes } from './axes';
import { linesAround, type Drawing } from './drawing';
import { frame, grid, line, named, ring, sheet, table, word } from './testSheet';

const params = DEFAULT_PARAMS.where;
const names = (prefix: string, from: number, to: number) => Array.from({ length: Math.abs(to - from) + 1 }, (_, n) => `${prefix}${from + Math.sign(to - from) * n}`);

/** The axes read of a sheet, its lines as far as they go. */
function read(drawing: Drawing): Axes[] {
  const rows = rowsOf(drawing, linesAround(drawing.lines));
  return axesOf(rows, drawing.size, fieldsOf(rows, drawing.size), () => null);
}
const named2 = (axes: Axes) => [axes.across, axes.down].map((row) => row?.marks.map((mark) => mark.name).join(' ') ?? null);

describe('axisName', () => {
  it('knows the names axes have, and which comes after which', () => {
    const family = (text: string) => axisName(text)?.family ?? null;
    expect(['X0', 'X12', 'x3', "X3'", 'X3a', 'X3.5'].map(family)).toEqual(Array(6).fill('X#'));
    expect(['1', '12', "7'", '7A', '7.5', '③'].map(family)).toEqual(Array(6).fill('#'));
    expect(['A', 'B', 'AA', "C'", 'B.7'].map(family)).toEqual(Array(5).fill('A'));
    expect([family('い'), family('ロ'), family('三'), family('1-3'), family('1-B'), family('X2通り')]).toEqual(['い', 'イ', '一', '1-#', '1-A', 'X#']);
    expect(['910', '3,640', '1.25', 'φ13', '洋室', 'A-A', 'M12-50'].map(family)).toEqual(Array(7).fill(null));
  });
});

describe('axesOf', () => {
  it('reads the axes of a plan off their names in circles', () => {
    const [axes, ...more] = read(sheet(grid(names('X', 0, 6), names('Y', 4, 0), 200, 200)));
    expect(more).toEqual([]);
    expect(named2(axes!)).toEqual(['X0 X1 X2 X3 X4 X5 X6', 'Y4 Y3 Y2 Y1 Y0']);
    expect(axes!.box).toEqual({ x: 200, y: 200, width: 360, height: 240 });
  });

  it('reads them without circles, off the lines they stand at, and with names between two', () => {
    const [axes] = read(sheet(grid(names('', 1, 5), ['D', 'C', 'B', 'A'], 200, 200, 80, false)));
    expect(named2(axes!)).toEqual(['1 2 3 4 5', 'D C B A']);
    const [other] = read(sheet(grid(['GA', 'GA.8', 'GB', 'GB.3', 'GC'], ['い', 'ろ', 'は'], 200, 200)));
    expect(named2(other!)).toEqual(['GA GA.8 GB GB.3 GC', 'い ろ は']);
  });

  it('keeps the axes of two plans on one sheet apart', () => {
    const all = read(sheet(grid(names('X', 0, 4), names('Y', 3, 0), 120, 200), grid(names('X', 0, 4), names('Y', 3, 0), 620, 200)));
    expect(all.map((axes) => axes.box.x).sort()).toEqual([120, 620]);
    expect(all.every((axes) => axes.across && axes.down)).toBe(true);
  });

  it('reads one row of them, as over an elevation, if it goes over a good part of the sheet', () => {
    const over = (bay: number) => {
      const { words, lines } = grid(names('', 1, 5), ['A'], 200, 200, bay);
      return sheet({ words: words.filter(({ text }) => text !== 'A'), lines: lines.filter(({ pts }) => pts[0]! > 180) });
    };
    expect(read(over(90)).map(named2)).toEqual([['1 2 3 4 5', null]]);
    // Three connectors of a circuit, numbered.
    expect(read(over(40))).toEqual([]);
  });

  it('keeps those of one elevation apart from those of another over it', () => {
    const row = (from: string[], x: number, y: number, bay = 110) => {
      const { words, lines } = grid(from, ['い'], x, y, bay);
      return { words: words.filter(({ text }) => text !== 'い'), lines: lines.filter(({ pts }) => pts[0]! > x - 20) };
    };
    const all = read(sheet(row(names('', 1, 8), 200, 200), row(['A', 'B', 'C', 'D'], 150, 400), row(['D', 'C', 'B', 'A'], 700, 400)));
    expect(all.map(named2)).toEqual([['1 2 3 4 5 6 7 8', null], ['A B C D', null], ['D C B A', null]]);
    // The same row under it once more is of the same elevation.
    expect(read(sheet(row(names('', 1, 8), 200, 200), row(names('', 1, 8), 200, 330)))).toHaveLength(1);
  });

  it('takes no parts of an area for axes, numbered in circles one over the other and side by side', () => {
    const marks = [
      ['1', 300, 400], ['2', 300, 300], ['3', 300, 200], ['1', 500, 470], ['2', 700, 470], ['A1', 900, 400], ['A2', 900, 300], ['A3', 900, 200],
    ] as const;
    const area = sheet(...marks.map(([text, x, y]) => ({ words: [named(text, x, y, 7)], lines: [...ring(x, y, 7), ...frame(x - 90, y - 45, 180, 90)] })));
    expect(read(area)).toEqual([]);
  });

  it('takes no figures for axes: dimensions, a list, the numbers of a table', () => {
    const dimensions = names('', 0, 4).map((_, n) => named('910', 200 + 60 * n, 150));
    const list = names('', 1, 6).map((name, n) => word(name, 700, 200 + 14 * n));
    const numbered = table(200, 300, [30, 100], names('', 1, 6).map((name) => [name, 'ボルト']));
    expect(read(sheet({ words: [...dimensions, ...list], lines: [line(180, 160, 500, 160)] }, numbered))).toEqual([]);
  });
});

describe('along', () => {
  const [axes] = read(sheet(grid(names('X', 0, 4), names('Y', 3, 0), 200, 200, 100)));
  const across = (from: number, to = from) => along(axes!.across!, from, to, params).names;

  it('is the axis something is on, or the two it is between', () => {
    expect(across(300)).toEqual(['X1']);
    expect(across(306)).toEqual(['X1']);
    expect(across(294)).toEqual(['X1']);
    expect(across(315)).toEqual(['X1', 'X2']);
    expect(across(345)).toEqual(['X1', 'X2']);
  });

  it('…on it, that is, with about as much of it on the one side as on the other; not beside it, though it touches it', () => {
    expect(across(285, 325)).toEqual(['X1']);
    // A window from the middle of a wall to the column, a door that opens from it.
    expect(across(259, 302)).toEqual(['X0', 'X1']);
    expect(across(302, 328)).toEqual(['X1', 'X2']);
    expect(across(269, 293)).toEqual(['X0', 'X1']);
  });

  it('…a text also where it is written right beside it, as the size of a beam is', () => {
    const written = (from: number, height: number) => along(axes!.across!, from, from + height, params, 1.5 * height).names;
    expect(written(305, 7)).toEqual(['X1']);
    expect(written(315, 7)).toEqual(['X1', 'X2']);
    // A large one is not beside it for that.
    expect(written(310, 40)).toEqual(['X1', 'X2']);
  });

  it('is told in the order of their names, whichever way they run', () => {
    expect(along(axes!.down!, 250, 250, params).names).toEqual(['Y2', 'Y3']);
    expect(along(axes!.down!, 210, 390, params).names).toEqual(['Y1', 'Y3']);
  });

  it('is beyond the last axis for what is further out than on it: a balcony, the dimensions beside a plan', () => {
    expect([across(193), across(607)]).toEqual([['X0'], ['X4']]);
    expect([across(188), across(150), across(100)]).toEqual([['', 'X0'], ['', 'X0'], ['', 'X0']]);
    expect([across(612), across(680)]).toEqual([['X4', ''], ['X4', '']]);
    // They count from below: over the last of them is beyond it, too.
    expect([along(axes!.down!, 150, 150, params).names, along(axes!.down!, 560, 560, params).names]).toEqual([['Y3', ''], ['', 'Y0']]);
  });

  it('gives the bays it is in, or that are at either side of the axis it is on', () => {
    const span = (from: number, to = from) => along(axes!.across!, from, to, params).span;
    expect([span(350), span(295, 505), span(400)]).toEqual([[300, 400], [300, 500], [300, 500]]);
    expect([span(200), span(150), span(650)]).toEqual([[-Infinity, 300], [-Infinity, 200], [600, Infinity]]);
  });

  it('is from where to where for what goes over several', () => {
    expect(across(295, 505)).toEqual(['X1', 'X3']);
    expect(across(120, 505)).toEqual(['X0', 'X3']);
    // What goes a little over an axis at its end goes to that axis.
    expect(across(385, 525)).toEqual(['X2', 'X3']);
  });

  it('is what of a thing is within the axes: of a line from the plan to a note beside it, not of one that only touches it', () => {
    expect(across(450, 900)).toEqual(['X2', 'X4']);
    expect(across(580, 900)).toEqual(['X4', '']);
    // A line that goes on at both sides of the plan goes over all of it.
    expect(across(-900, 1900)).toEqual(['X0', 'X4']);
  });
});

describe('fieldsOf', () => {
  const [w, h] = [1190, 842];
  const along8 = names('', 1, 8), down6 = ['A', 'B', 'C', 'D', 'E', 'F'];
  const bordered = (columns = along8, rows = down6, shift = 0) => ({
    words: [
      ...columns.flatMap((name, n) => [14, h - 14].map((y) => named(name, 20 + shift * n * n + ((w - 40) * (n + 0.5)) / columns.length, y, 7))),
      ...rows.flatMap((name, n) => [14, w - 14].map((x) => named(name, x, 20 + ((h - 40) * (n + 0.5)) / rows.length, 7))),
    ],
    lines: frame(20, 20, w - 40, h - 40),
  });

  it('are those a sheet is divided into along its frame, letters one way and numbers the other', () => {
    const drawing = sheet(bordered());
    const fields = fieldsOf(rowsOf(drawing, linesAround(drawing.lines)), drawing.size)!;
    expect([fields.across, fields.down].map((row) => row.marks.map((mark) => mark.name).join(''))).toEqual(['12345678', 'ABCDEF']);
    // Their names are no axes, and those of a plan on the sheet are still.
    expect(read(drawing)).toEqual([]);
    expect(read(sheet(bordered(), grid(names('X', 0, 4), names('Y', 3, 0), 400, 300))).map(named2)).toEqual([['X0 X1 X2 X3 X4', 'Y3 Y2 Y1 Y0']]);
  });

  it('are told from the first to the last something is in, not only those it is mostly in', () => {
    const drawing = sheet(bordered());
    const fields = fieldsOf(rowsOf(drawing, linesAround(drawing.lines)), drawing.size)!;
    const [column, row] = [(w - 40) / 8, (h - 40) / 6];
    const within = (x0: number, y0: number, x1: number, y1: number) => fieldOf(
      fields, { x: 20 + x0 * column, y: 20 + y0 * row, width: (x1 - x0) * column, height: (y1 - y0) * row },
    );
    const over = (...at: Parameters<typeof within>) => within(...at).names;
    expect(over(2.4, 1.3, 2.6, 1.6)).toEqual(['B3']);
    expect(over(1.5, 0.6, 5.3, 4.5)).toEqual(['A2', 'E6']);
    // Not for what only goes over the edge of one.
    expect(over(1.95, 1.05, 4.05, 3.02)).toEqual(['B3', 'C4']);
    // And as far as these go.
    const { box } = within(1.5, 0.6, 5.3, 4.5);
    expect([
      (box.x - 20) / column, (box.y - 20) / row, box.width / column, box.height / row,
    ].map((value) => value.toFixed(2).replace('-0.00', '0.00'))).toEqual(['1.00', '0.00', '5.00', '5.00']);
  });

  it('are none where the names are those of a plan, or stand at uneven distances', () => {
    const plan = sheet(grid(names('', 1, 6), ['D', 'C', 'B', 'A'], 200, 200));
    expect(fieldsOf(rowsOf(plan, linesAround(plan.lines)), plan.size)).toBeNull();
    const uneven = sheet(bordered(along8, down6, 2));
    expect(fieldsOf(rowsOf(uneven, linesAround(uneven.lines)), uneven.size)).toBeNull();
  });
});

it('a circle is one if it goes most of the way round, whatever it is made of', async () => {
  const { ringAround } = await import('./drawing');
  const around = (lines: { pts: readonly number[] }[]) => ringAround({ x: 100, y: 100 }, lines, [6, 30]);
  expect(around(ring(100, 100, 10))).toBeCloseTo(10, -1);
  expect(around(ring(100, 100, 10).slice(0, 13))).not.toBeNull();
  expect(around(ring(100, 100, 10).slice(0, 8))).toBeNull();
  expect(around(ring(104, 100, 10))).toBeNull();
  expect(around(frame(90, 90, 20, 20))).not.toBeNull();
});
