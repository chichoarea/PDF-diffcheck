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
      { id: 't1', kind: 'removed', box: box(100, 200), label: null, link: null, ghost: null, tint: true },
    ]);
    const now = flowMarkers([changed], 'new', plain);
    expect(now.get(3)![0]).toMatchObject({ kind: 'changed', box: box(100, 80, 34), tint: true });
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
    expect(flowMarkers([added], 'new', plain).get(3)![0]).toMatchObject({ kind: 'added', tint: true });

    const removed = item({
      kind: 'removed',
      newValue: null,
      newSpans: [{ page: 3, box: box(90, 80, 0) }],
    });
    // On the new page: something was taken out here.
    expect(flowMarkers([removed], 'new', plain).get(3)![0]).toMatchObject({ kind: 'removed', caret: true });
    expect(flowMarkers([removed], 'old', plain).get(2)![0]).toMatchObject({ kind: 'removed', tint: true });
  });

  it('marks moved text as moved on both sides', () => {
    const moved = item({ kind: 'moved', oldValue: 'x', newValue: 'x' });
    expect(flowMarkers([moved], 'old', plain).get(2)![0]!.kind).toBe('moved');
    expect(flowMarkers([moved], 'new', plain).get(3)![0]!.kind).toBe('moved');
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
  it('has nothing on a side the item has no place in', () => {
    const header = item({ target: 'header', kind: 'added', oldSpans: [], newSpans: [span(0, 72, 30)] });
    expect(flowFocus(header)).toEqual({ old: null, new: span(0, 72, 30) });
  });
});
