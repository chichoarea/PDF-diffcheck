import { describe, expect, it } from 'vitest';
import type { Rect } from './geometry';
import { DEFAULT_PARAMS } from './params';
import type { ChangeItem } from './report';
import { roomAround, withRoom } from './room';
import type { StrokeEntity } from './strokes';

const PAGE = { width: 600, height: 400 };
const text = (x: number, y: number, width: number): { bbox: Rect } => ({ bbox: { x, y, width, height: 10 } });
const line = (x0: number, y0: number, x1: number, y1: number): StrokeEntity => ({ kind: 'line', pts: [x0, y0, x1, y1], width: 0.5, color: '#000000' });

const figure = text(100, 50, 30);
/** The rules of a cell round the figure, 25 points high. */
const box = { x: 90, y: 42, width: 70, height: 25 };
const rules = [line(90, 42, 90, 67), line(160, 42, 160, 67), line(90, 42, 160, 42), line(90, 67, 160, 67)];

describe('roomAround', () => {
  const around = (texts: { bbox: Rect }[], strokes: StrokeEntity[] = [], of = figure.bbox) =>
    roomAround(PAGE, texts, strokes, DEFAULT_PARAMS.room)(of).free;

  it('is how wide a note can be on either side of a text, and over and under it', () => {
    expect(around([figure])).toEqual([10, 15, 20].map((height) => ({ height, left: 100, right: 320, above: 320, below: 320 })));
  });

  it('ends at the next text, by how high the note is', () => {
    // One on the same line; one a line further down and to the left; one over it.
    const others = [figure, text(180, 48, 20), text(20, 62, 30), text(140, 30, 40)];
    expect(around(others)).toEqual([
      { height: 10, left: 100, right: 50, above: 80, below: 320 },
      { height: 15, left: 100, right: 50, above: 40, below: 320 },
      { height: 20, left: 50, right: 50, above: 40, below: 320 },
    ]);
  });

  it('ends at the rules of a cell on its sides; one that is a little higher than the cell goes over the rules', () => {
    expect(around([figure], rules)).toEqual([
      { height: 10, left: 10, right: 30, above: 0, below: 0 },
      { height: 15, left: 10, right: 30, above: 0, below: 0 },
      { height: 20, left: 10, right: 30, above: 0, below: 0 },
    ]);
    // A line under the text is not in the way.
    expect(around([figure], [line(100, 60, 130, 60)])[0]).toMatchObject({ left: 100, right: 320 });
  });

  it('ends where a slanted line comes to the note, not where that begins', () => {
    expect(around([figure], [line(200, 200, 350, 50)])[0]!.right).toBe(211.5);
    expect(around([figure], [line(200, 200, 220, 75)])[0]!.right).toBe(320);
  });

  it('is none right beside another text, nor outside the page', () => {
    expect(around([figure, text(130.2, 50, 20), text(60, 50, 39.9)])[0]).toMatchObject({ left: 0.1, right: 0.2 });
    const first = text(4, 4, 30);
    expect(around([first], [], first.bbox)[0]).toEqual({ height: 10, left: 4, right: 320, above: 0, below: 320 });
    // What is written or drawn over the text itself does not count: it is there already.
    expect(around([figure, text(110, 50, 5)], [line(120, 45, 120, 65)])[0]).toMatchObject({ left: 100, right: 320 });
  });
});

describe('withRoom', () => {
  type Item = Parameters<typeof withRoom>[0][number];
  const item = (over: Partial<ChangeItem>): Item => ({ kind: 'changed', target: 'text', oldValue: '910', newValue: '1820', newBox: null, ...over });
  const roomOf = (one: Item, texts: { bbox: Rect }[], strokes: StrokeEntity[] = []) => withRoom([one], PAGE, texts, strokes, DEFAULT_PARAMS.room)[0]!.room;
  const table = { caption: null, part: 'cell' as const, row: ['A'], column: ['B'] };

  it('gives a text that changed the room around it', () => {
    const [room] = roomOf(item({ newBox: figure.bbox }), [figure])!;
    expect(room!.box).toEqual(figure.bbox);
    expect(room!.free[0]).toMatchObject({ height: 10, left: 100, right: 320 });
    // One that only looks different, or is new, has no old value to be written there.
    expect(roomOf(item({ newBox: figure.bbox, newValue: '910' }), [figure])).toBeUndefined();
    expect(roomOf(item({ newBox: figure.bbox, kind: 'added', oldValue: null }), [figure])).toBeUndefined();
  });

  it('gives each place of a note its own: none within a line, beside its number as much as there is', () => {
    const line = text(100, 50, 300);
    const spans = [figure.bbox, { ...figure.bbox, x: 200, width: 40 }].map((at) => ({ page: 0, box: at }));
    const rooms = roomOf(item({ newBox: { ...line.bbox, width: 140 }, newSpans: spans }), [line])!;
    expect(rooms.map((room) => room.box.x)).toEqual([100, 200]);
    expect(rooms[0]!.free[0]).toMatchObject({ left: 100, right: 0 });
    expect(rooms[1]!.free[0]).toMatchObject({ left: 0, right: 0 });
  });

  it('gives each cell the room around its text, and an empty one all of it', () => {
    const cells = item({ target: 'table', newBox: box, newSpans: [{ page: 0, box }], table });
    // On two lines: beside the longer.
    const [two] = roomOf(cells, [text(100, 44, 30), text(100, 55, 40)], rules)!;
    expect(two!.box).toEqual({ x: 100, y: 44, width: 40, height: 21 });
    expect(two!.free[0]).toMatchObject({ left: 10, right: 20 });
    const [empty] = roomOf(cells, [text(200, 50, 30)], rules)!;
    expect(empty!.box).toEqual({ x: 92, y: 44, width: 0, height: 21 });
    expect(empty!.free[0]).toMatchObject({ height: 21, right: 68 });
    // A row put in is no old value.
    expect(roomOf({ ...cells, kind: 'added' }, [], rules)).toBeUndefined();
  });
});
