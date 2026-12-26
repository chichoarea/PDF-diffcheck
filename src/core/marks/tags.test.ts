import { describe, expect, it } from 'vitest';
import { DEFAULT_PARAMS } from '../params';
import type { MarkSheet } from './legend';
import { tagsChanged } from './tags';
import { changesOf, circle, filled, line, sheetOf, square, triangle, words } from './testMarks';

const params = DEFAULT_PARAMS.marks;
type Drawn = Partial<MarkSheet>;

/** A tag as it is drawn on plans: a ring with a line across, the kind above it and the number below. */
const divided = (kind: string, number: string, x = 300, y = 200): Drawn => ({ lines: [...circle(x, y, 10), line(x - 10, y, x + 10, y)], texts: [words(kind, x - 4, y - 5, 7), words(number, x - 2, y + 5, 7)] });
const boxed = (text: string, x = 300, y = 200): Drawn => ({ lines: [line(x - 14, y - 6, x + 14, y - 6), line(x - 14, y + 6, x + 14, y + 6), line(x - 14, y - 6, x - 14, y + 6), line(x + 14, y - 6, x + 14, y + 6)], texts: [words(text, x - 10, y, 7)] });
const revision = (text: string, x = 300, y = 200): Drawn => ({ lines: triangle(x, y, 7), texts: [words(text, x - 2, y + 2.5, 6)] });

function told(was: readonly Drawn[], now: readonly Drawn[]) {
  const changes = changesOf(sheetOf(...was), sheetOf(...now));
  const { tags, strokes, fills } = tagsChanged(changes, params);
  return { tags: tags.map(({ texts, lines }) => [texts.map(({ kind, text }) => `${kind} ${text}`).join(', '), lines.was.length, lines.now.length]), left: strokes.length + fills.old.length + fills.new.length };
}

describe('tagsChanged', () => {
  it('takes the outline round a text that was put in, taken out or moved for part of it', () => {
    expect(told([], [boxed('AC-1')])).toEqual({ tags: [['added AC-1', 0, 4]], left: 0 });
    expect(told([revision('1')], [])).toEqual({ tags: [['removed 1', 3, 0]], left: 0 });
    // Its box is higher than the letter, and reaches over the side of the △.
    expect(told([], [{ ...revision('1'), texts: [words('1', 298, 203, 10)] }])).toEqual({ tags: [['added 1', 0, 3]], left: 0 });
    expect(told([boxed('AC-1')], [boxed('AC-1', 360)])).toEqual({ tags: [['moved AC-1', 4, 4]], left: 0 });
  });

  it('takes all that is written in one outline as one, from above to below', () => {
    expect(told([], [divided('AW', '1')])).toEqual({ tags: [['added AW, added 1', 0, 5]], left: 0 });
    expect(told([divided('AW', '1')], [divided('AW', '1', 300, 240)])).toEqual({ tags: [['moved AW, moved 1', 5, 5]], left: 0 });
  });

  it('leaves what is joined to it: the leader of a tag is a line of its own', () => {
    expect(told([], [divided('AW', '1'), { lines: [line(310, 200, 350, 200), line(350, 200, 350, 260)] }])).toEqual({ tags: [['added AW, added 1', 0, 5]], left: 2 });
  });

  it('takes a filled one, too', () => {
    expect(told([], [{ fills: [filled(circle(300, 200, 6))], texts: [words('3', 298, 200, 6)] }])).toEqual({ tags: [['added 3', 0, 0]], left: 0 });
  });

  it('is nothing where the outline stayed, or only it is new', () => {
    expect(told([divided('AW', '1')], [divided('AW', '2')])).toEqual({ tags: [], left: 0 });
    expect(told([{ lines: boxed('').lines! }], [boxed('AC-1')])).toEqual({ tags: [], left: 0 });
    expect(told([{ texts: boxed('AC-1').texts! }], [boxed('AC-1')])).toEqual({ tags: [], left: 4 });
  });

  it('takes no lines that go by, or stand round more than the text', () => {
    // Between two walls, and in a room.
    expect(told([], [{ texts: [words('倉庫', 300, 200, 7)], lines: [line(290, 100, 290, 300), line(320, 100, 320, 300)] }])).toEqual({ tags: [], left: 2 });
    expect(told([], [{ texts: [words('倉庫', 293, 200, 7)], lines: square(300, 200, 40) }])).toEqual({ tags: [], left: 4 });
  });

  it('takes the other one apart where one tag was put in the place of another', () => {
    const { tags, left } = told([divided('AW', '1')], [boxed('AC-1')]);
    expect(left).toBe(0);
    expect(tags.flatMap(([, was]) => was).reduce((a, b) => Number(a) + Number(b), 0)).toBe(5);
    expect(tags.flatMap(([, , now]) => now).reduce((a, b) => Number(a) + Number(b), 0)).toBe(4);
  });
});
