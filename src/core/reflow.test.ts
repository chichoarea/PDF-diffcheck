import { describe, expect, it } from 'vitest';
import { inReadingOrder, reflowOf } from './reflow';
import type { ChangeItem } from './report';

const at = (text: string, x: number, y: number, height = 10) => ({ text, bbox: { x, y, width: text.length * 6, height } });
/** A text broken into lines of `width` characters, set from the top of a page. */
const lines = (text: string, width: number) =>
  Array.from({ length: Math.ceil(text.length / width) }, (_, n) => text.slice(n * width, (n + 1) * width));

// Only what reflowOf reads.
const box = (line: number) => ({ x: 50, y: 100 + line * 14, width: 300, height: 10 });
const changed = (oldValue: string, newValue: string, line: number, page = 0) =>
  ({ page, kind: 'changed', target: 'text', oldValue, newValue, oldBox: box(line), newBox: box(line) }) as ChangeItem;
const removed = (oldValue: string, line: number, page = 0) =>
  ({ page, kind: 'removed', target: 'text', oldValue, newValue: null, oldBox: box(line), newBox: null }) as ChangeItem;
const added = (newValue: string, line: number, page = 0) =>
  ({ page, kind: 'added', target: 'text', oldValue: null, newValue, oldBox: null, newBox: box(line) }) as ChangeItem;
/** Two versions of a page compared line against line, as page by page does it. */
const compared = (older: string[], newer: string[], page = 0) => [
  ...older.slice(0, newer.length).map((line, n) => changed(line, newer[n]!, n, page)),
  ...older.slice(newer.length).map((line, n) => removed(line, newer.length + n, page)),
  ...newer.slice(older.length).map((line, n) => added(line, older.length + n, page)),
];

describe('inReadingOrder', () => {
  it('reads line by line from the top, and each line from the left', () => {
    const texts = [at('d', 300, 120), at('a', 50, 100), at('c', 50, 120), at('b', 300, 100)];
    expect(inReadingOrder(texts).map((text) => text.text)).toEqual(['a', 'b', 'c', 'd']);
  });

  it('takes texts of another size that stand on the same line as that line', () => {
    // A small label after a large word: it stands a little lower, and is read after it.
    const texts = [at('label', 200, 103, 7), at('Word', 50, 100), at('next', 50, 114)];
    expect(inReadingOrder(texts).map((text) => text.text)).toEqual(['Word', 'label', 'next']);
  });
});

/** How many letters some texts have, their spaces aside. */
const lettersOf = (...texts: string[]) => texts.join('').replace(/\s+/gu, '').length;

describe('reflowOf', () => {
  const text =
    'The contractor shall examine the drawings before the work begins and shall report every discrepancy to the engineer ' +
    'without delay. No work shall begin on a part of the site until the engineer has confirmed the levels given for it. ' +
    'Materials are stored under cover and off the ground, and are used in the order in which they were delivered.';

  it('finds the lines of a text that was broken into lines differently in the new text', () => {
    // Not one line is the line it was, and every one of them stands in the new text.
    const all = lettersOf(text);
    expect(reflowOf(compared(lines(text, 40), lines(text, 33)), 8)).toEqual(new Map([[0, { letters: all, same: all }]]));
  });

  it('…but for the line that was itself changed', () => {
    const now = text.replace('without delay', 'within three working days');
    const older = lines(text, 40);
    // The lines before the change are the lines they were: they are not among those that differ.
    const from = older.findIndex((line) => !now.includes(line));
    const items = compared(older.slice(from), lines(now, 40).slice(from));
    const letters = lettersOf(...older.slice(from));
    expect(reflowOf(items, 8)).toEqual(new Map([[0, { letters, same: letters - lettersOf(older[from]!) }]]));
  });

  it('does not mind where the spaces are: a line that ends elsewhere joins its words differently', () => {
    const items = compared(['shall report every dis', 'crepancy to the engineer'], ['shall report every', 'discrepancy to the engineer']);
    expect(reflowOf(items, 8).get(0)).toEqual({ letters: 40, same: 40 });
  });

  it('finds the lines that were pushed on to the next page there, and those pulled back on the one before', () => {
    const items = [
      removed('The last line of the first page.', 40, 0),
      added('The last line of the first page.', 0, 1),
      removed('The first line of the third page.', 0, 2),
      added('The first line of the third page.', 40, 1),
      // Not next to it: that is another text that says the same.
      removed('A line that stands on a page far away.', 3, 5),
      added('A line that stands on a page far away.', 3, 9),
    ];
    expect(reflowOf(items, 8)).toEqual(
      new Map([
        [0, { letters: 26, same: 26 }],
        [2, { letters: 27, same: 27 }],
        [5, { letters: 30, same: 0 }],
      ]),
    );
  });

  it('finds as much of a paragraph that is gone as went over to the next page', () => {
    const [stays, goes] = ['受注者は、施工に先立ち、図面を確認する。', 'なお、相違があるときは、速やかに監督職員に報告し、その指示を受ける。'];
    const items = [removed(`${stays}${goes}`, 40, 0), added(goes, 0, 1), added('数量は、別表による。', 1, 1)];
    expect(reflowOf(items, 8).get(0)).toEqual({ letters: lettersOf(stays, goes), same: lettersOf(goes) });
  });

  it('counts the same change on several pages on each of them, as it was before it was one item', () => {
    const edition = { ...changed('Revised in April 2022', 'Revised in April 2025', 0), repeats: [1, 2] };
    expect(reflowOf([edition], 8)).toEqual(
      new Map([
        [0, { letters: 18, same: 0 }],
        [1, { letters: 18, same: 0 }],
        [2, { letters: 18, same: 0 }],
      ]),
    );
  });

  it('finds none where each text was changed where it stands: the prices of a form', () => {
    const items = Array.from({ length: 12 }, (_, n) => changed(`${n + 1},200 yen each`, `${n + 1},260 yen each`, n));
    expect(reflowOf(items, 8).get(0)).toMatchObject({ same: 0 });
  });

  it('leaves out texts too short to tell (they stand in any text by chance), and text that only moved or looks different', () => {
    const items = [
      changed('1,200', '11,200', 0),
      changed('120', '1,120', 1),
      { ...changed('This line only moved down.', 'This line only moved down.', 2), kind: 'moved' } as ChangeItem,
      changed('This line is only set smaller.', 'This line is only set smaller.', 3),
    ];
    expect(reflowOf(items, 8).size).toBe(0);
  });
});
