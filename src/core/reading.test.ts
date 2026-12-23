import { describe, expect, it } from 'vitest';
import type { Rect } from './geometry';
import { inReadingOrder } from './reading';

const box = (x: number, y: number, width: number, height: number): Rect => ({ x, y, width, height });
/** What is told of a line of text at (x, y). */
const line = (name: string, x: number, y: number, width = 60) => ({ name, at: box(x, y, width, 10) });
const read = (items: ReturnType<typeof line>[], parts: Rect[], reach = 60) =>
  inReadingOrder(items, parts, reach)
    .map(({ name }) => name)
    .join(' ');

describe('inReadingOrder', () => {
  // Three columns of notes, 200 pt wide; the second of two notes, one over the other.
  const columns = [box(50, 100, 200, 300), box(300, 100, 200, 120), box(300, 250, 200, 150), box(550, 104, 200, 200)];

  it('reads from the top down, and from left to right, where there are no notes and no tables', () => {
    expect(read([line('c', 300, 200), line('b', 500, 100), line('a', 100, 100)], [])).toBe('a b c');
  });

  it('reads a column of notes to its end before the next one', () => {
    const items = [line('A1', 60, 120), line('A2', 60, 380), line('B1', 310, 110), line('B2', 310, 300), line('C1', 560, 105), line('C2', 560, 250)];
    expect(read([...items].reverse(), columns)).toBe('A1 A2 B1 B2 C1 C2');
  });

  it('with the heading over a column, and a line between its notes', () => {
    const items = [line('A', 60, 390), line('heading of B', 300, 75), line('B1', 310, 200), line('between', 300, 232), line('B2', 310, 255), line('heading of C', 550, 75), line('C', 560, 110)];
    expect(read([...items].reverse(), columns)).toBe('A heading of B B1 between B2 heading of C C');
  });

  it('what stands beside them is read by its height: before them, or after', () => {
    const items = [line('title', 350, 20), line('A', 60, 120), line('label', 800, 150), line('C', 560, 110), line('foot', 60, 600)];
    expect(read([...items].reverse(), columns)).toBe('title A C label foot');
  });

  it('rows of drawings with their notes under them are read row by row', () => {
    const parts = [box(50, 200, 200, 40), box(300, 200, 200, 40), box(50, 500, 200, 40), box(300, 500, 200, 40)];
    const items = [line('a', 60, 205), line('b', 310, 202), line('label of c', 100, 350), line('label of d', 400, 340), line('c', 60, 510), line('d', 310, 505)];
    expect(read([...items].reverse(), parts)).toBe('a b label of d label of c c d');
  });

  it('a note over all the columns is read before them, and one under them after', () => {
    const parts = [box(50, 50, 450, 30), box(50, 100, 200, 200), box(300, 100, 200, 180), box(50, 320, 450, 30)];
    const items = [line('over', 400, 55), line('A', 60, 280), line('B', 310, 110), line('under', 60, 325)];
    expect(read([...items].reverse(), parts)).toBe('over A B under');
  });

  it('a note in a cell of a table is read where the cell is', () => {
    const parts = [box(100, 100, 120, 40), box(50, 60, 400, 200)];
    const items = [line('row 1', 60, 65), line('row 2, right', 300, 100), line('row 2, note', 110, 105), line('row 3', 60, 200)];
    expect(read([...items].reverse(), parts)).toBe('row 1 row 2, right row 2, note row 3');
  });

  it('what is beside the drawings of a page is read with them, not after the notes at its foot', () => {
    // Two details side by side, each with its heading; a table under them; and the notes of the page.
    const parts = [box(155, 115, 75, 10), box(313, 115, 70, 10), box(138, 176, 94, 76), box(271, 177, 191, 235), box(83, 452, 430, 99), box(57, 555, 481, 153)];
    const items = [line('in the left one', 140, 200, 40), line('beside it', 230, 203, 28), line('in the right one', 300, 190, 40), line('beside that', 470, 240, 40), line('table', 90, 460), line('note', 60, 560)];
    expect(read([...items].reverse(), parts)).toBe('in the left one beside it in the right one beside that table note');
  });

  it('a plan and then the notes on the right of it, whichever is higher', () => {
    const notes = [box(700, 100, 200, 150), box(700, 280, 200, 200), box(700, 510, 200, 40)];
    const items = [line('plan 1', 100, 90), line('plan 2', 400, 200), line('plan 3', 100, 400), line('note 1', 710, 110), line('note 2', 710, 300), line('note 3', 710, 520), line('plan 4', 100, 700)];
    expect(read([...items].reverse(), notes)).toBe('plan 1 plan 2 plan 3 note 1 note 2 note 3 plan 4');
    // …and the notes first where they are on the left.
    const mirrored = items.map(({ name, at }) => ({ name, at: { ...at, x: 1000 - at.x - at.width } }));
    expect(read([...mirrored].reverse(), notes.map((part) => ({ ...part, x: 1000 - part.x - part.width })))).toBe('plan 1 note 1 note 2 note 3 plan 2 plan 3 plan 4');
  });

  it('columns whose notes end at the same height are columns still, also under a title and over a table as wide as both', () => {
    const parts = [box(50, 40, 450, 30), box(50, 100, 200, 90), box(300, 100, 200, 90), box(50, 210, 200, 90), box(300, 210, 200, 90), box(50, 330, 450, 80)];
    const items = [line('title', 60, 45), line('A1', 60, 110), line('A2', 60, 220), line('B1', 310, 110), line('B2', 310, 220), line('table', 60, 340)];
    expect(read([...items].reverse(), parts)).toBe('title A1 A2 B1 B2 table');
  });

  it('notes that no straight cut tells apart are read one after the other all the same', () => {
    // A pinwheel: each of the four is beside one and over another.
    const parts = [box(50, 50, 300, 100), box(370, 50, 100, 300), box(170, 370, 300, 100), box(50, 170, 100, 300)];
    const items = [line('top', 60, 60), line('left', 60, 200), line('right', 380, 60), line('foot', 200, 380)];
    expect(read([...items].reverse(), parts)).toBe('top left right foot');
  });

  it('something large round them all is read by its top', () => {
    const frame = { name: 'frame', at: box(10, 10, 800, 580) };
    expect(read([line('B', 310, 110), line('A', 60, 120), frame], columns)).toBe('frame A B');
  });

  it('two notes side by side read left to right, whichever begins a little higher', () => {
    const parts = [box(50, 104, 200, 100), box(300, 100, 200, 100)];
    expect(read([line('B', 310, 101), line('A', 60, 190)], parts)).toBe('A B');
  });
});
