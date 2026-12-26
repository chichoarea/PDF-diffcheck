import { describe, expect, it } from 'vitest';
import type { ChangeItem, PageReport } from '../core/report';
import { cropMarks, largestFirst, markClass, markersFor, mergeOverlapping, pickMarker, referenceBox, type Marker } from './markers';

const page = (transform = { scale: 1, dx: 0, dy: 0 }): PageReport => ({
  index: 0,
  old: 0,
  new: 0,
  oldSize: { width: 1000, height: 800 },
  newSize: { width: 1000, height: 800 },
  transform,
  registration: { scaleX: transform.scale, scaleY: transform.scale, dx: transform.dx, dy: transform.dy },
  alignment: { method: 'identity', anchors: 9, inliers: 9 },
  textCount: { old: 1, new: 1 },
  strokeCount: { old: 0, new: 0 },
  hidden: { old: { texts: 0, strokes: 0 }, new: { texts: 0, strokes: 0 } },
  residual: null,
});

/** A page with a figure at the bottom that was compared by itself: 100 down and half as large again. */
const withFigure = (): PageReport => ({
  ...page(),
  apart: [{ registration: { scaleX: 1.5, scaleY: 1.5, dx: 0, dy: 100 }, old: [box(0, 200, 400, 200)], new: [box(0, 400, 600, 300)] }],
});

const box = (x: number, y: number, width = 30, height = 10) => ({ x, y, width, height });

const item = (over: Partial<ChangeItem>): ChangeItem => ({
  id: 'p1-1',
  page: 0,
  kind: 'changed',
  target: 'text',
  count: 1,
  oldValue: '910',
  newValue: '1820',
  oldBox: box(100, 100),
  newBox: box(100, 100, 40),
  oldAttrs: null,
  newAttrs: null,
  review: { status: 'unreviewed', note: '' },
  ...over,
});

const show = { showMoved: false };

describe('markersFor', () => {
  it('marks a change on the new side with the old value beside it', () => {
    const [m] = markersFor([item({})], page(), 'new', show);
    expect(m).toMatchObject({ id: 'p1-1', kind: 'changed', box: box(100, 100, 40), label: '910' });
  });

  it('…and with where that has room, and what of it differs, for where all of it has none', () => {
    const room = { box: box(100, 100, 40), free: [] };
    const part = (oldValue: string, newValue: string) => `${oldValue}/${newValue}`;
    const [m] = markersFor([item({ room: [room] })], page(), 'new', { ...show, part });
    expect(m).toMatchObject({ label: '910', short: '910/1820', room });
    // Nothing of it differs that is less than all of it.
    expect(markersFor([item({ room: [room] })], page(), 'new', { ...show, part: () => null })[0]).not.toHaveProperty('short');
    expect(markersFor([item({ room: [room] })], page(), 'old', { ...show, part })[0]).not.toHaveProperty('room');
  });

  it('marks a change on the old side at the old box, without a label', () => {
    const [m] = markersFor([item({})], page(), 'old', show);
    expect(m!.box).toEqual(box(100, 100));
    expect(m!.label).toBeNull();
  });

  // A mark a little further along its wall, a symbol in the place of another: one change (see groupStrokeChanges).
  it('frames lines that took the place of others together with where those were', () => {
    const mark = item({ target: 'stroke', oldValue: null, newValue: null, count: 3, oldCount: 3, oldBox: box(100, 100, 4, 4), newBox: box(108, 101, 4, 4) });
    expect(markersFor([mark], page(), 'new', show)).toEqual([
      { id: 'p1-1', kind: 'changed', box: box(100, 100, 12, 5), label: null, link: null, ghost: null },
    ]);
    // On each page where they are on that page.
    const shifted = page({ scale: 1, dx: 10, dy: 0 });
    expect(markersFor([mark], shifted, 'new', show)[0]!.box).toEqual(box(108, 100, 6, 5));
    expect(markersFor([mark], shifted, 'old', show)[0]!.box).toEqual(box(98, 100, 6, 5));
    expect(referenceBox(mark, page())).toEqual(box(100, 100, 12, 5));
    // The two places of a text that changed are told apart as before.
    expect(markersFor([item({ newBox: box(108, 101, 40) })], page(), 'new', show)[0]!.box).toEqual(box(108, 101, 40));
  });

  // Three of those who tried it could not tell from the pictures alone where in them the change is.
  it('frames the lines of an item in the pictures of the bar, on both sides', () => {
    const lines = (over: Partial<ChangeItem>) => item({ target: 'stroke', oldValue: null, newValue: null, ...over });
    const added = lines({ kind: 'added', oldBox: null, newBox: box(100, 100) });
    expect(cropMarks(added, page(), 'new')).toMatchObject([{ kind: 'added', box: box(100, 100) }]);
    expect(cropMarks(added, page(), 'old')).toMatchObject([{ kind: 'added', box: box(100, 100) }]);
    const moved = lines({ kind: 'moved', oldBox: box(100, 100), newBox: box(150, 100) });
    expect(cropMarks(moved, page(), 'old')).toMatchObject([{ kind: 'moved', box: box(100, 100) }]);
  });

  it('carries a box across as the pages were compared: each direction scaled on its own', () => {
    // The new sheet was plotted 1 % wider and 2 % lower, and the drawing
    // shifted; one scale is only the nearest it comes for showing the pages.
    const replotted: PageReport = {
      ...page({ scale: 0.995, dx: 0, dy: 0 }),
      registration: { scaleX: 1.01, scaleY: 0.98, dx: -5, dy: 8 },
    };
    const removed = item({ kind: 'removed', newValue: null, newBox: null, oldBox: box(500, 400) });
    const onNew = markersFor([removed], replotted, 'new', show)[0]!.box;
    expect(onNew.x).toBeCloseTo(500);
    expect(onNew.y).toBeCloseTo(400);
    expect(onNew.width).toBeCloseTo(30.3);
    expect(onNew.height).toBeCloseTo(9.8);
    const added = item({ kind: 'added', oldValue: null, oldBox: null, newBox: box(500, 400, 30.3, 9.8) });
    const onOld = markersFor([added], replotted, 'old', show)[0]!.box;
    expect(onOld.x).toBeCloseTo(500);
    expect(onOld.y).toBeCloseTo(400);
    expect(onOld.width).toBeCloseTo(30);
    expect(onOld.height).toBeCloseTo(10);
  });

  it('shows a removal on the new page where it used to be', () => {
    const removed = item({ kind: 'removed', newValue: null, newBox: null, oldBox: box(200, 300) });
    const shifted = page({ scale: 1, dx: 20, dy: 10 });
    expect(markersFor([removed], shifted, 'new', show)[0]!.box).toEqual(box(220, 310));
    expect(markersFor([removed], shifted, 'old', show)[0]!.box).toEqual(box(200, 300));
  });

  it('shows an addition on the old page where it will be', () => {
    const added = item({ kind: 'added', oldValue: null, oldBox: null, newBox: box(220, 310) });
    const shifted = page({ scale: 2, dx: 20, dy: 10 });
    const [m] = markersFor([added], shifted, 'old', show);
    expect(m!.box).toEqual({ x: 100, y: 150, width: 15, height: 5 });
  });

  it('says of what only one version has that it is not there, on the page of the other', () => {
    const added = item({ kind: 'added', oldValue: null, oldBox: null });
    const removed = item({ kind: 'removed', newValue: null, newBox: null });
    const absent = (of: ChangeItem, side: 'old' | 'new') => markersFor([of], page(), side, { showMoved: true }).map((m) => m.absent ?? false);
    expect(absent(added, 'old')).toEqual([true]);
    expect(absent(removed, 'new')).toEqual([true]);
    expect(absent(added, 'new')).toEqual([false]);
    expect(absent(removed, 'old')).toEqual([false]);
    // What changed or moved is in both.
    for (const side of ['old', 'new'] as const) {
      expect(absent(item({}), side)).toEqual([false]);
      expect(absent(item({ kind: 'moved' }), side)).toEqual([false]);
      expect(absent(item({ kind: 'unexplained' }), side)).toEqual([false]);
    }
  });

  it('says of lines that go round much of the page that they do, for they have not all that is in there', () => {
    const lines = (newBox: ChangeItem['newBox'], over: Partial<ChangeItem> = {}) =>
      markersFor([item({ kind: 'added', target: 'stroke', oldValue: null, oldBox: null, newBox, ...over })], page(), 'new', show)[0];
    expect(lines(box(10, 10, 980, 780))).toMatchObject({ round: true });
    expect(lines(box(10, 10, 100, 80))).not.toHaveProperty('round');
    // Long, but with nothing in it.
    expect(lines(box(10, 10, 980, 4))).not.toHaveProperty('round');
    expect(lines(box(10, 10, 980, 780), { kind: 'changed' })).toMatchObject({ round: true });
    // New text is all there is in its box, however large; of what only changed or moved, most may be as it was.
    expect(lines(box(10, 10, 980, 780), { target: 'text' })).not.toHaveProperty('round');
    expect(lines(box(10, 10, 980, 780), { target: 'text', kind: 'changed' })).toMatchObject({ round: true });
  });

  it('draws over what is there, goes round the place of what is not, and puts a caret between words', () => {
    const base = { id: 'a', kind: 'changed', box: box(0, 0), label: null, link: null, ghost: null } as const;
    expect(markClass(base)).toBe('marker-wash');
    expect(markClass({ ...base, round: true })).toBe('marker-wash is-round');
    expect(markClass({ ...base, flowing: true })).toBe('marker-wash is-flowing');
    expect(markClass({ ...base, cell: true })).toBe('marker-wash is-flowing');
    expect(markClass({ ...base, absent: true })).toBe('marker-place');
    expect(markClass({ ...base, caret: true })).toBe('marker-caret');
  });

  it('draws the small ones last, or a large one would hide them', () => {
    const of = (id: string, width: number) => ({ id, kind: 'changed', box: box(0, 0, width), label: null, link: null, ghost: null }) as const;
    expect(largestFirst([of('b', 20), of('a', 300), of('c', 5)]).map(({ id }) => id)).toEqual(['a', 'b', 'c']);
  });

  it('marks the same change on several pages on each of them, and on no other', () => {
    const repeated = item({ repeats: [2] });
    const on = (index: number) => ({ ...page(), index, old: index, new: index });
    expect(markersFor([repeated], on(2), 'new', show)).toHaveLength(1);
    expect(markersFor([repeated], on(0), 'old', show)).toHaveLength(1);
    expect(markersFor([repeated], on(1), 'new', show)).toEqual([]);
  });

  it('hides moved-only items unless asked for', () => {
    const moved = item({ kind: 'moved', newValue: '910', newBox: box(400, 100) });
    expect(markersFor([moved], page(), 'new', show)).toEqual([]);
  });

  it('draws a moved item at its place on this side with a link from the other place', () => {
    const moved = item({ kind: 'moved', newValue: '910', oldBox: box(100, 100), newBox: box(400, 200) });
    const [onNew] = markersFor([moved], page(), 'new', { showMoved: true });
    expect(onNew!.box).toEqual(box(400, 200));
    // From the edge of the one to that of the other, not across what they say.
    expect(onNew!.link).toEqual({ from: { x: 130, y: 110 }, to: { x: 400, y: 200 } });
    expect(onNew!.ghost).toEqual(box(100, 100));
    const [onOld] = markersFor([moved], page(), 'old', { showMoved: true });
    expect(onOld!.box).toEqual(box(100, 100));
    expect(onOld!.ghost).toEqual(box(400, 200));
    // Moved by less than its own size: the two outlines say it all.
    const [near] = markersFor([{ ...moved, newBox: box(110, 104) }], page(), 'new', { showMoved: true });
    expect([near!.ghost, near!.link]).toEqual([box(100, 100), null]);
  });

  describe('of a table', () => {
    const span = (at: ReturnType<typeof box>) => ({ page: 0, box: at });
    const cells = item({
      target: 'table',
      count: 2,
      parts: [
        { oldValue: '10', newValue: '12' },
        { oldValue: null, newValue: 'M20' },
      ],
      oldBox: box(100, 100, 200, 20),
      newBox: box(100, 140, 200, 20),
      oldSpans: [span(box(100, 100, 50, 20)), span(box(250, 100, 50, 20))],
      newSpans: [span(box(100, 140, 50, 20)), span(box(250, 140, 50, 20))],
      table: { caption: null, part: 'cell', row: ['G2'], column: [] },
    });
    const row = item({
      target: 'table',
      kind: 'added',
      oldValue: null,
      newValue: 'C3 | 6',
      oldBox: null,
      newBox: box(100, 140, 300, 20),
      oldSpans: [span(box(100, 120, 200, 0))],
      newSpans: [span(box(100, 140, 300, 20))],
      table: { caption: null, part: 'row', row: ['C3'], column: [] },
    });

    it('marks each cell that changed, with what it had', () => {
      // Right above the frame is another cell: the label must not lie over what it says.
      expect(markersFor([cells], page(), 'new', show).map(({ box, label, kind, cell }) => [box, label, kind, cell])).toEqual([
        [box(100, 140, 50, 20), '10', 'changed', true],
        [box(250, 140, 50, 20), null, 'changed', true],
      ]);
      expect(markersFor([cells], page(), 'old', show).map(({ box, label }) => [box, label])).toEqual([
        [box(100, 100, 50, 20), null],
        [box(250, 100, 50, 20), null],
      ]);
      const room = [100, 250].map((x) => ({ box: box(x + 5, 145, 10), free: [] }));
      expect(markersFor([{ ...cells, room }], page(), 'new', show).map((marker) => marker.room)).toEqual([room[0], undefined]);
    });

    it('marks where a row or a column would stand in the other file, not where it is in its own', () => {
      expect(markersFor([row], page(), 'new', show).map((marker) => marker.box)).toEqual([box(100, 140, 300, 20)]);
      expect(markersFor([row], page(), 'old', show)).toEqual([
        { id: 'p1-1', kind: 'added', box: box(100, 120, 200, 0), label: null, link: null, ghost: null, absent: true },
      ]);
      const column = { ...row, oldSpans: [span(box(180, 100, 0, 80))], table: { ...row.table!, part: 'column' as const } };
      expect(markersFor([column], page(), 'old', show)).toMatchObject([{ box: box(180, 100, 0, 80), caret: true }]);
    });

    it('draws a line to where a table went, but not for one laid out otherwise where it was', () => {
      const table = { caption: 'ボルト', part: 'table' as const, row: [], column: [] };
      const moved = item({ target: 'table', kind: 'moved', oldBox: box(100, 100, 200, 80), newBox: box(400, 300, 200, 80), table });
      const [marker] = markersFor([moved], page(), 'new', { showMoved: true });
      expect(marker).toMatchObject({ box: box(400, 300, 200, 80), ghost: box(100, 100, 200, 80), link: { to: { x: 440, y: 300 } } });
      const relaid = { ...moved, newBox: box(100, 100, 240, 80), table: { ...table, relaid: true as const } };
      expect(markersFor([relaid], page(), 'new', { showMoved: true })).toMatchObject([
        { box: box(100, 100, 240, 80), ghost: box(100, 100, 200, 80), link: null },
      ]);
    });

    it('is marked in the pictures of the bar too, but for a whole table, which fills them', () => {
      expect(cropMarks(cells, page(), 'old').map((marker) => marker.box)).toEqual([box(100, 100, 50, 20), box(250, 100, 50, 20)]);
      expect(cropMarks(row, page(), 'old').map((marker) => marker.box)).toEqual([box(100, 120, 200, 0)]);
      expect(cropMarks(item({ target: 'table', table: { caption: null, part: 'table', row: [], column: [] } }), page(), 'new')).toEqual([]);
    });

    it('is gone to where it is, or would stand, on the new page', () => {
      expect(referenceBox(row, page())).toEqual(box(100, 140, 300, 20));
      const removed = { ...row, kind: 'removed' as const, oldBox: row.newBox, newBox: null, oldSpans: row.newSpans!, newSpans: row.oldSpans! };
      expect(referenceBox(removed, page())).toEqual(box(100, 120, 200, 0));
      // A page the new file does not have: where it is on the old one.
      expect(referenceBox(removed, { ...page(), new: null, newSize: null })).toEqual(box(100, 140, 300, 20));
    });
  });

  describe('of a note', () => {
    const span = (at: ReturnType<typeof box>) => ({ page: 0, box: at });
    const added = item({
      kind: 'added',
      oldValue: null,
      newValue: '(オ)舗装面に設置する場合は、桝の上面を舗装面に合わせる。蓋は特記による。',
      oldBox: null,
      newBox: box(50, 200, 330, 42),
      oldSpans: [span(box(210, 184, 0))],
      newSpans: [span(box(50, 200, 330)), span(box(80, 216, 300)), span(box(80, 232, 90))],
    });
    const several = item({
      oldValue: '25mm',
      newValue: '40mm',
      count: 3,
      parts: [
        { oldValue: 'なお', newValue: null },
        { oldValue: '25mm', newValue: '40mm', span: 0 },
        { oldValue: null, newValue: '鋼板', span: 1 },
        { oldValue: '2か所', newValue: '4か所', span: 2 },
      ],
      oldSpans: [span(box(90, 100, 20)), span(box(100, 100, 40)), span(box(80, 116, 30))],
      newSpans: [span(box(100, 100, 40)), span(box(200, 100, 20)), span(box(80, 116, 30))],
    });

    it('frames what was put in, line under line in one, and marks where it is not', () => {
      expect(markersFor([added], page(), 'new', show).map((marker) => marker.box)).toEqual([box(50, 200, 330, 26), box(80, 232, 90)]);
      expect(markersFor([added], page(), 'old', show)).toEqual([
        { id: 'p1-1', kind: 'added', box: box(210, 184, 0), label: null, link: null, ghost: null, caret: true },
      ]);
      const removed = { ...added, kind: 'removed' as const, oldBox: added.newBox, newBox: null, oldSpans: added.newSpans!, newSpans: added.oldSpans! };
      expect(markersFor([removed], page(), 'new', show)).toMatchObject([{ kind: 'removed', box: box(210, 184, 0), caret: true, label: null }]);
      expect(referenceBox(removed, page())).toEqual(box(210, 184, 0));
    });

    it('does not take in what stands before a sentence on its first line', () => {
      const inLine = { ...added, newSpans: [span(box(200, 200, 180)), span(box(80, 216, 300))] };
      expect(markersFor([inLine], page(), 'new', show).map((marker) => marker.box)).toEqual([box(200, 200, 180), box(80, 216, 300)]);
    });

    it('says at each place what was there', () => {
      const room = [100, 200, 80].map((x) => ({ box: box(x, 100), free: [] }));
      const marks = markersFor([{ ...several, room }], page(), 'new', show);
      expect(marks.map(({ box: at, label, room: free }) => [at.x, label, free])).toEqual([
        [100, '25mm', room[0]],
        [200, null, undefined],
        [80, '2か所', room[2]],
      ]);
      expect(markersFor([several], page(), 'old', show).map(({ box: at, label }) => [at.x, label])).toEqual([[90, null], [100, null], [80, null]]);
      // One change over two lines: at the first of them.
      const long = item({ oldSpans: [span(box(100, 100))], newSpans: [span(box(300, 100, 80)), span(box(80, 116, 60))] });
      expect(markersFor([long], page(), 'new', show).map((marker) => marker.label)).toEqual(['910', null]);
    });

    it('frames each number of a list by itself, with the one it was, though they stand right under one another', () => {
      const at = [100, 114, 128].map((y) => span(box(50, y, 12)));
      const numbers = item({
        oldValue: '(4)–(6)',
        newValue: '(3)–(5)',
        count: 3,
        renumbered: true,
        parts: [4, 5, 6].map((n, k) => ({ oldValue: `(${n})`, newValue: `(${n - 1})`, span: k })),
        oldSpans: at,
        newSpans: at,
      });
      expect(markersFor([numbers], page(), 'new', show).map(({ box: { y }, label }) => [y, label])).toEqual([[100, '(4)'], [114, '(5)'], [128, '(6)']]);
      expect(markersFor([numbers], page(), 'old', show).map(({ box: { y } }) => y)).toEqual([100, 114, 128]);
      // Words that begin on a line right under others that changed: a place of their own too.
      const words = item({
        count: 2,
        parts: [{ oldValue: 'a', newValue: 'b', span: 0 }, { oldValue: 'c', newValue: 'd', span: 2 }],
        newSpans: [span(box(50, 100, 200)), span(box(50, 114, 200)), span(box(50, 128, 200))],
      });
      expect(markersFor([words], page(), 'new', show).map(({ box: { y, height }, label }) => [y, height, label])).toEqual([[100, 24, 'a'], [128, 10, 'c']]);
    });

    it('marks what changed in one that moved, inside all of it', () => {
      const all = (y: number) => [span(box(50, y, 330)), span(box(50, y + 14, 330))];
      const went = item({
        sentence: true,
        oldValue: '… 125は最小1/150 …',
        newValue: '… 125は最小1/125 …',
        oldBox: box(50, 100, 330, 24),
        newBox: box(50, 300, 330, 24),
        oldSpans: all(100),
        newSpans: all(300),
        parts: [
          { oldValue: '1/150', newValue: '1/125', oldSpans: [span(box(90, 100))], newSpans: [span(box(90, 300))] },
          { oldValue: null, newValue: '原則として', oldSpans: [span(box(120, 114, 0))], newSpans: [span(box(120, 314))] },
        ],
      });
      const room = [90, 120].map((x) => ({ box: box(x, 300), free: [] }));
      expect(markersFor([{ ...went, room }], page(), 'new', show)).toEqual([
        { id: 'p1-1', kind: 'moved', box: box(50, 300, 330, 24), label: null, link: null, ghost: null },
        { id: 'p1-1', kind: 'changed', box: box(90, 300), label: '1/150', room: room[0], link: null, ghost: null },
        { id: 'p1-1', kind: 'added', box: box(120, 314), label: null, link: null, ghost: null },
      ]);
      expect(markersFor([went], page(), 'old', show)).toEqual([
        { id: 'p1-1', kind: 'moved', box: box(50, 100, 330, 24), label: null, link: null, ghost: null },
        { id: 'p1-1', kind: 'changed', box: box(90, 100), label: null, link: null, ghost: null },
        { id: 'p1-1', kind: 'added', box: box(120, 114, 0), label: null, link: null, ghost: null, caret: true },
      ]);
    });

    it('draws no line to a note that is only broken into lines otherwise', () => {
      const moved = item({ kind: 'moved', newValue: '910', oldBox: box(50, 100, 300, 40), newBox: box(50, 100, 260, 60) });
      const [apart] = markersFor([{ ...moved, newBox: box(50, 300, 260, 60) }], page(), 'new', { showMoved: true });
      expect(apart!.link).not.toBeNull();
      const [relaid] = markersFor([{ ...moved, newBox: box(50, 300, 260, 60), relaid: true }], page(), 'new', { showMoved: true });
      expect(relaid).toMatchObject({ link: null, ghost: box(50, 100, 300, 40) });
    });

    it('has its places marked in the pictures of the bar', () => {
      expect(cropMarks(several, page(), 'new').map((marker) => marker.box.x)).toEqual([100, 200, 80]);
      expect(cropMarks(added, page(), 'old')).toMatchObject([{ caret: true }]);
    });
  });

  // In the bar's picture it stands among what is around it: which of the words is it?
  it('marks a label in the picture of it, where it is, and nothing where it is not', () => {
    const label = item({ kind: 'added', oldValue: null, newValue: 'HDG', oldBox: null, newBox: box(100, 100) });
    expect(cropMarks(label, page(), 'new')).toMatchObject([{ kind: 'added', box: box(100, 100) }]);
    expect(cropMarks(label, page(), 'old')).toEqual([]);
    expect(cropMarks(item({}), page(), 'old').map((marker) => marker.box)).toEqual([box(100, 100)]);
    expect(cropMarks(item({}), page(), 'new').map((marker) => marker.box)).toEqual([box(100, 100, 40)]);
    // What is not accounted for has the pixels coloured that differ.
    expect(cropMarks(item({ target: 'region', kind: 'unexplained', oldValue: null, newValue: null }), page(), 'new')).toEqual([]);
  });

  it('only returns items of the given page', () => {
    expect(markersFor([item({ page: 3 })], page(), 'new', show)).toEqual([]);
  });

  it('frames the whole page for a page that only one file has', () => {
    const lone: PageReport = { ...page(), old: null, oldSize: null };
    const added = item({ kind: 'added', target: 'page', oldValue: null, newValue: null, oldBox: null, newBox: box(0, 0, 1000, 800) });
    expect(markersFor([added], lone, 'new', show)[0]!.box).toEqual(box(0, 0, 1000, 800));
    // The old file has no such page: nothing to draw on.
    expect(markersFor([added], lone, 'old', show)).toEqual([]);
  });
});

describe('pickMarker', () => {
  const m = (id: string, b: ReturnType<typeof box>): Marker => ({
    id,
    kind: 'changed',
    box: b,
    label: null,
    link: null,
    ghost: null,
  });

  it('returns the marker under the point', () => {
    expect(pickMarker([m('a', box(0, 0)), m('b', box(100, 0))], { x: 110, y: 5 }, 0)).toBe('b');
  });

  it('allows a little slop around the box', () => {
    expect(pickMarker([m('a', box(0, 0))], { x: 32, y: 5 }, 3)).toBe('a');
    expect(pickMarker([m('a', box(0, 0))], { x: 40, y: 5 }, 3)).toBeNull();
  });

  it('prefers the smallest marker when several contain the point', () => {
    const markers = [m('page', box(0, 0, 1000, 800)), m('text', box(100, 100))];
    expect(pickMarker(markers, { x: 110, y: 105 }, 0)).toBe('text');
  });
});

describe('mergeOverlapping', () => {
  it('is quick with as many boxes as a dense drawing has figures', () => {
    const boxes = Array.from({ length: 20_000 }, (_, n) => box((n % 200) * 12, Math.floor(n / 200) * 12, 6, 6));
    const began = performance.now();
    expect(mergeOverlapping(boxes)).toHaveLength(20_000);
    // Box against box took more than a second.
    expect(performance.now() - began).toBeLessThan(400);
  });

  it('leaves separate boxes alone', () => {
    const boxes = [box(0, 0), box(100, 0)];
    expect(mergeOverlapping(boxes)).toEqual(boxes);
  });

  it('replaces overlapping boxes by their common bounds', () => {
    expect(mergeOverlapping([box(0, 0, 30, 10), box(20, 5, 30, 10)])).toEqual([box(0, 0, 50, 15)]);
  });

  it('keeps merging until nothing overlaps', () => {
    // a and c do not touch, but b bridges them once merged with a.
    const out = mergeOverlapping([box(0, 0, 10, 10), box(8, 0, 10, 10), box(16, 0, 10, 10)]);
    expect(out).toEqual([box(0, 0, 26, 10)]);
  });

  it('gives boxes that never overlap, whatever the input', () => {
    let seed = 5;
    const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
    const boxes = Array.from({ length: 60 }, () => box(rnd() * 300, rnd() * 300, 5 + rnd() * 40, 5 + rnd() * 40));
    const out = mergeOverlapping(boxes);
    for (let i = 0; i < out.length; i++) {
      for (let j = i + 1; j < out.length; j++) {
        const a = out[i]!;
        const b = out[j]!;
        const apart = a.x + a.width <= b.x || b.x + b.width <= a.x || a.y + a.height <= b.y || b.y + b.height <= a.y;
        expect(apart).toBe(true);
      }
    }
    // Nothing is lost: every input box lies inside some output box.
    for (const b of boxes) {
      expect(out.some((o) => o.x <= b.x && o.y <= b.y && o.x + o.width >= b.x + b.width && o.y + o.height >= b.y + b.height)).toBe(true);
    }
  });
});

describe('referenceBox', () => {
  const shifted = page({ scale: 1, dx: 20, dy: 10 });

  it('is the new box when there is one', () => {
    expect(referenceBox(item({}), shifted)).toEqual(box(100, 100, 40));
  });

  it('carries a removal over to where it was on the new page', () => {
    const removed = item({ kind: 'removed', newBox: null, oldBox: box(200, 300) });
    expect(referenceBox(removed, shifted)).toEqual(box(220, 310));
  });

  it('stays in old page coordinates on a page the new file does not have', () => {
    const lone: PageReport = { ...page(), new: null, newSize: null };
    const removed = item({ kind: 'removed', target: 'page', newBox: null, oldBox: box(0, 0, 1000, 800) });
    expect(referenceBox(removed, lone)).toEqual(box(0, 0, 1000, 800));
  });
});

describe('in a figure that was compared by itself', () => {
  it('carries what only one side has over as the figure went, not as the page did', () => {
    const added = item({ kind: 'added', oldValue: null, oldBox: null, newBox: box(150, 550, 30, 15) });
    expect(markersFor([added], withFigure(), 'old', { showMoved: false })[0]!.box).toEqual(box(100, 300, 20, 10));
    const removed = item({ kind: 'removed', newValue: null, oldBox: box(100, 300, 20, 10), newBox: null });
    expect(markersFor([removed], withFigure(), 'new', { showMoved: false })[0]!.box).toEqual(box(150, 550, 30, 15));
    expect(referenceBox(removed, withFigure())).toEqual(box(150, 550, 30, 15));
    // Beside it, as before.
    const beside = item({ kind: 'removed', newValue: null, oldBox: box(700, 300), newBox: null });
    expect(markersFor([beside], withFigure(), 'new', { showMoved: false })[0]!.box).toEqual(box(700, 300));
  });

  it('shows from where the figure itself came, as the page lies', () => {
    const whole = item({ kind: 'moved', target: 'stroke', count: 80, figure: { scale: 1.5, texts: 4 }, oldValue: null, newValue: null, oldBox: box(0, 200, 400, 200), newBox: box(0, 400, 600, 300) });
    expect(markersFor([whole], withFigure(), 'new', { showMoved: true })[0]).toMatchObject({ kind: 'moved', box: box(0, 400, 600, 300), ghost: box(0, 200, 400, 200) });
  });
});
