import { describe, expect, it } from 'vitest';
import type { ChangeItem, PageSpan } from '../core/report';
import { flowFocus, flowMarkers } from './flowMarkers';

const box = (x: number, y: number, width = 30, height = 10) => ({ x, y, width, height });
const span = (page: number, x: number, y: number, width = 30): PageSpan => ({ page, box: box(x, y, width) });

const item = (over: Partial<ChangeItem>): ChangeItem => ({
  id: 't1',
  page: 0,
  kind: 'changed',
  target: 'text',
  count: 1,
  oldValue: '30日以内',
  newValue: '60日以内',
  oldBox: null,
  newBox: null,
  oldAttrs: null,
  newAttrs: null,
  oldSpans: [span(2, 100, 200)],
  newSpans: [span(3, 100, 80, 34)],
  review: { status: 'unreviewed', note: '' },
  ...over,
});

const plain = { labels: false };

describe('flowMarkers', () => {
  it('marks what was taken out on the old page and what was put in on the new one', () => {
    const changed = item({});
    const old = flowMarkers([changed], 'old', plain);
    expect([...old.keys()]).toEqual([2]);
    expect(old.get(2)).toEqual([
      { id: 't1', kind: 'removed', box: box(100, 200), label: null, link: null, ghost: null, flowing: true },
    ]);
    const now = flowMarkers([changed], 'new', plain);
    expect(now.get(3)![0]).toMatchObject({ kind: 'changed', box: box(100, 80, 34), flowing: true });
    // Both versions have something here: neither frame is filled.
    expect(now.get(3)![0]).not.toHaveProperty('alone');
  });

  it('puts a caret where the other file has text and this one has none', () => {
    const added = item({
      kind: 'added',
      oldValue: null,
      oldSpans: [{ page: 2, box: box(160, 200, 0) }],
      newSpans: [span(3, 100, 80, 300)],
    });
    // On the old page: something was put in here.
    expect(flowMarkers([added], 'old', plain).get(2)![0]).toMatchObject({
      kind: 'added',
      caret: true,
      box: box(160, 200, 0),
    });
    expect(flowMarkers([added], 'new', plain).get(3)![0]).toMatchObject({ kind: 'added', alone: true });

    const removed = item({
      kind: 'removed',
      newValue: null,
      newSpans: [{ page: 3, box: box(90, 80, 0) }],
    });
    // On the new page: something was taken out here.
    expect(flowMarkers([removed], 'new', plain).get(3)![0]).toMatchObject({ kind: 'removed', caret: true });
    expect(flowMarkers([removed], 'old', plain).get(2)![0]).toMatchObject({ kind: 'removed', alone: true });
  });

  it('marks moved text as moved on both sides', () => {
    const moved = item({ kind: 'moved', oldValue: 'x', newValue: 'x' });
    expect(flowMarkers([moved], 'old', plain).get(2)![0]!.kind).toBe('moved');
    expect(flowMarkers([moved], 'new', plain).get(3)![0]!.kind).toBe('moved');
  });

  it('frames what changed in text that moved, inside the frame of all of it', () => {
    const lines = (page: number, y: number) => [span(page, 72, y, 400), span(page, 72, y + 14, 400)];
    const moved = item({
      kind: 'moved',
      oldValue: 'three … notice … 30 days',
      newValue: 'six … notice, in writing … 60 days',
      oldSpans: lines(2, 200),
      newSpans: lines(3, 80),
      parts: [
        { oldValue: null, newValue: 'in writing', oldSpans: [span(2, 200, 200, 0)], newSpans: [span(3, 200, 80)] },
        { oldValue: 'three', newValue: 'six', oldSpans: [span(2, 300, 200)], newSpans: [span(3, 300, 80)] },
        { oldValue: 'at all', newValue: null, oldSpans: [span(2, 100, 214)], newSpans: [span(3, 100, 94, 0)] },
        { oldValue: '30', newValue: '60', oldSpans: [span(2, 200, 214)], newSpans: [span(3, 200, 94)] },
      ],
    });
    const said = (side: 'old' | 'new', labels = false) =>
      flowMarkers([moved], side, { labels })
        .get(side === 'old' ? 2 : 3)!
        .map(({ id, kind, box: at, caret, alone, label }) => {
          expect(id).toBe('t1');
          return [kind, at.x, at.y, ...(caret ? ['caret'] : []), ...(alone ? ['alone'] : []), ...(label === null ? [] : [label])];
        });
    // The frame of all of it first, so that the others are drawn over it.
    expect(said('new')).toEqual([
      ['moved', 72, 80],
      ['added', 200, 80, 'alone'],
      ['changed', 300, 80],
      ['removed', 100, 94, 'caret'],
      ['changed', 200, 94],
    ]);
    expect(said('old')).toEqual([
      ['moved', 72, 200],
      ['added', 200, 200, 'caret'],
      ['removed', 300, 200],
      ['removed', 100, 214, 'alone'],
      ['removed', 200, 214],
    ]);
    // In 単体, what was there before beside each that has it.
    expect(said('new', true).map((one) => one.slice(3))).toEqual([[], ['alone'], ['three'], ['caret'], ['30']]);
    expect(said('old', true)).toEqual(said('old'));
  });

  it('draws the full lines of a paragraph as one box, and the page break as two', () => {
    const paragraph = item({
      kind: 'added',
      oldValue: null,
      oldSpans: [],
      newSpans: [
        span(3, 300, 700, 200), // starts in the middle of a line
        span(3, 72, 714, 428),
        span(3, 72, 728, 428.5),
        span(4, 72, 72, 428), // goes on on the next page
        span(4, 72, 86, 120), // and ends early
      ],
    });
    const now = flowMarkers([paragraph], 'new', plain);
    expect(now.get(3)!.map((m) => m.box)).toEqual([box(300, 700, 200), box(72, 714, 428.5, 24)]);
    expect(now.get(4)!.map((m) => m.box)).toEqual([box(72, 72, 428), box(72, 86, 120)]);
    expect(flowMarkers([paragraph], 'old', plain).size).toBe(0);
  });

  it('takes lines set ragged right as one block, but not a line that ends well short', () => {
    const ragged = item({
      kind: 'added',
      oldValue: null,
      oldSpans: [],
      newSpans: [span(3, 72, 100, 400), span(3, 72, 114, 372), span(3, 72, 128, 410), span(3, 72, 142, 150)],
    });
    expect(flowMarkers([ragged], 'new', plain).get(3)!.map((m) => m.box)).toEqual([
      box(72, 100, 410, 38),
      box(72, 142, 150),
    ]);
    // Two words that changed at the start of two lines are two boxes.
    const words = item({ newSpans: [span(3, 72, 100, 30), span(3, 72, 114, 40)] });
    expect(flowMarkers([words], 'new', plain).get(3)).toHaveLength(2);
  });

  it('marks a header on every page it stands on', () => {
    const header = item({
      id: 'h1',
      target: 'header',
      oldSpans: [span(0, 72, 30), span(1, 72, 30)],
      newSpans: [span(0, 72, 30), span(1, 72, 30), span(2, 72, 30)],
    });
    expect([...flowMarkers([header], 'new', plain).keys()]).toEqual([0, 1, 2]);
  });

  it('writes the old value beside a change when asked to (単体)', () => {
    const changed = item({ newSpans: [span(3, 100, 80), span(3, 72, 94)] });
    const now = flowMarkers([changed], 'new', { labels: true }).get(3)!;
    expect(now.map((m) => m.label)).toEqual(['30日以内', null]);
    expect(flowMarkers([changed], 'old', { labels: true }).get(2)![0]!.label).toBeNull();
  });

  it('writes there what the first change was, not a whole sentence or a row of numbers', () => {
    const labels = (over: Parameters<typeof item>[0]) =>
      flowMarkers([item({ newSpans: [span(3, 100, 80), span(3, 72, 94)], ...over })], 'new', { labels: true })
        .get(3)!
        .map((m) => m.label);
    const parts = [
      { oldValue: '30日', newValue: '60日' },
      { oldValue: '書面で', newValue: null },
      { oldValue: null, newValue: '原則として' },
    ];
    expect(labels({ sentence: true, count: 3, oldValue: '受注者は、30日以内に書面で報告する。', parts })).toEqual(['30日', null]);
    const numbers = [
      { oldValue: '(3)', newValue: '(2)' },
      { oldValue: '(4)', newValue: '(3)' },
    ];
    expect(labels({ renumbered: true, count: 2, oldValue: '(3)–(4)', newValue: '(2)–(3)', parts: numbers })).toEqual(['(3)', null]);
    // The first change put words in: nothing was there before.
    expect(labels({ sentence: true, count: 3, oldValue: '長い文。', parts: [...parts].reverse() })).toEqual([null, null]);
  });
});

describe('flowFocus', () => {
  it('is the first place of the item in each file', () => {
    const changed = item({ newSpans: [span(3, 100, 80), span(3, 72, 94)] });
    expect(flowFocus(changed)).toEqual({ old: span(2, 100, 200), new: span(3, 100, 80) });
  });
  it('is where text that moved changed first, not where it begins', () => {
    const moved = item({
      kind: 'moved',
      oldSpans: [span(2, 72, 700, 400), span(3, 72, 72, 400)],
      newSpans: [span(5, 72, 300, 400)],
      parts: [{ oldValue: 'three', newValue: 'six', oldSpans: [span(3, 200, 72)], newSpans: [span(5, 200, 300)] }],
    });
    expect(flowFocus(moved)).toEqual({ old: span(3, 200, 72), new: span(5, 200, 300) });
  });
  it('has nothing on a side the item has no place in', () => {
    const header = item({ target: 'header', kind: 'added', oldSpans: [], newSpans: [span(0, 72, 30)] });
    expect(flowFocus(header)).toEqual({ old: null, new: span(0, 72, 30) });
  });
});
