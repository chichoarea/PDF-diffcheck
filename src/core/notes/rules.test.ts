import { describe, expect, it } from 'vitest';
import type { RawText } from '../engine';
import { DEFAULT_PARAMS } from '../params';
import type { VisibleStroke } from '../visibility';
import { blocksOf, piecesOf } from './lines';
import { rulesOf } from './rules';

const params = DEFAULT_PARAMS.notes;

const line = (...pts: [number, number, number, number]): VisibleStroke => ({ kind: 'line', pts, width: 0.5, color: '#000000' });
const box = (x: number, y: number, width: number, height: number): VisibleStroke[] => [
  line(x, y, x + width, y),
  line(x, y + height, x + width, y + height),
  line(x, y, x, y + height),
  line(x + width, y, x + width, y + height),
];

/** A text of 10 points, a character as wide as it is high, that begins at (x, y); turned by quarters. */
const raw = (str: string, x: number, y: number, angle = 0): RawText => {
  const length = 10 * [...str].length;
  const bbox = {
    0: { x, y: y - 8, width: length, height: 10 },
    90: { x: x - 2, y, width: 10, height: length },
    180: { x: x - length, y: y - 2, width: length, height: 10 },
    [-90]: { x: x - 8, y: y - length, width: 10, height: length },
  }[angle]!;
  return { str, x, y, bbox, angle, size: 10, invisible: false, order: 0, layerOn: true, clip: -1 };
};

const LINES = ['桝には、必要に応じて鉄筋を入れる', '桝の上面を舗装面に合わせる'];
/** The lines of a sheet as they follow one another, each group on its own. */
const groups = (texts: RawText[], strokes: VisibleStroke[]) => {
  const rules = rulesOf(strokes, 0.5);
  return blocksOf(piecesOf(texts, 0, params, rules), params, rules).map((block) => block.map((piece) => piece.text));
};
const stacked = [raw(LINES[0]!, 100, 100), raw(LINES[1]!, 100, 116)];

describe('the lines drawn between texts', () => {
  it('part what stands in a box from what stands over it', () => {
    expect(groups(stacked, [])).toEqual([LINES]);
    expect(groups(stacked, box(95, 105, 200, 16))).toEqual([[LINES[0]], [LINES[1]]]);
    // A box narrower than the text over it, and a rule right across the sheet.
    expect(groups(stacked, box(95, 105, 140, 16))).toEqual([[LINES[0]], [LINES[1]]]);
    expect(groups(stacked, [line(20, 105, 500, 105)])).toEqual([[LINES[0]], [LINES[1]]]);
  });

  it('leave a note whole that has a box around it, or a line under some of its words', () => {
    expect(groups(stacked, box(90, 85, 200, 45))).toEqual([LINES]);
    expect(groups(stacked, [line(100, 103, 260, 103)])).toEqual([LINES]);
    expect(groups(stacked, [line(140, 103, 200, 103)])).toEqual([LINES]);
    // The line under a whole line of a note goes on over the last, shorter one.
    expect(groups([stacked[0]!, raw(LINES[1]!, 110, 116)], [line(100, 103, 260, 103)])).toEqual([LINES]);
    // A leader that passes by.
    expect(groups(stacked, [line(240, 105, 400, 105), line(150, 90, 150, 140)])).toEqual([LINES]);
  });

  it('part two texts on one line', () => {
    const cells = [raw('管径', 100, 100), raw('備考', 126, 100)];
    expect(groups(cells, [])).toEqual([['管径備考']]);
    expect(groups(cells, [line(123, 80, 123, 120)])).toEqual([['管径'], ['備考']]);
    // A tick between them is no rule.
    expect(groups(cells, [line(123, 98, 123, 108)])).toEqual([['管径備考']]);
  });

  it.each([
    [0, [0, 16], line(95, 105, 400, 105)],
    [90, [-16, 0], line(95, 80, 95, 400)],
    [180, [0, -16], line(400, 95, -200, 95)],
    [-90, [16, 0], line(105, 400, 105, -200)],
  ] as const)('part lines that read at %d degrees', (angle, [dx, dy], rule) => {
    const texts = [raw(LINES[0]!, 100, 100, angle), raw(LINES[1]!, 100 + dx, 100 + dy, angle)];
    expect(groups(texts, [])).toEqual([LINES]);
    expect(groups(texts, [rule])).toEqual([[LINES[0]], [LINES[1]]]);
  });
});
