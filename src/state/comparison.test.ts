import { describe, expect, it } from 'vitest';
import type { ChangeItem, PageReport, Report } from '../core/report';
import { DEFAULT_PARAMS } from '../core/params';
import {
  EMPTY_COMPARISON,
  applyEvent,
  carryReviews,
  markedCount,
  markExported,
  restoreReviews,
  setReview,
  setReviews,
  takeHistory,
  writeHistory,
} from './comparison';

const page = (index: number): PageReport => ({
  index,
  old: index,
  new: index,
  oldSize: { width: 10, height: 10 },
  newSize: { width: 10, height: 10 },
  transform: { scale: 1, dx: 0, dy: 0 },
  registration: { scaleX: 1, scaleY: 1, dx: 0, dy: 0 },
  alignment: { method: 'identity', anchors: 3, inliers: 3 },
  textCount: { old: 1, new: 1 },
  strokeCount: { old: 0, new: 0 },
  hidden: { old: { texts: 0, strokes: 0 }, new: { texts: 0, strokes: 0 } },
  residual: null,
});

const item = (id: string, pageIndex: number): ChangeItem => ({
  id,
  page: pageIndex,
  kind: 'changed',
  target: 'text',
  count: 1,
  oldValue: 'a',
  newValue: 'b',
  oldBox: null,
  newBox: null,
  oldAttrs: null,
  newAttrs: null,
  review: { status: 'unreviewed', note: '' },
});

const file = {
  name: 'f.pdf',
  sha256: '00',
  byteLength: 1,
  pageCount: 2,
  created: null,
  modified: null,
  imageOnly: false,
};
const report = (pages: PageReport[], items: ChangeItem[]): Report => ({
  format: 'pdf-sabun.report',
  formatVersion: 1,
  tool: { name: 'pdf-sabun', version: 'test' },
  createdAt: '2026-12-17T00:00:00.000Z',
  mode: 'fixed',
  compared: { text: true, strokes: true, pixels: true },
  params: DEFAULT_PARAMS,
  files: { old: file, new: file },
  pages,
  items,
  warnings: [],
});

it('waits where the tool asks how to compare the files', () => {
  const told = applyEvent(EMPTY_COMPARISON, { type: 'kind', recognized: { mode: 'fixed', sure: false } });
  expect(told.asking).toBe(false);
  const asking = applyEvent(told, { type: 'ask' });
  expect(asking.asking).toBe(true);
  expect(asking.recognized).toEqual({ mode: 'fixed', sure: false });
  expect(asking.report).toBeNull();
});

describe('applyEvent', () => {
  it('keeps the dates the two files say they were made and changed, as soon as both are open', () => {
    const dates = {
      old: { created: null, modified: '2025-03-14T00:00:00.000Z' },
      new: { created: null, modified: '2024-11-02T00:00:00.000Z' },
    };
    const state = applyEvent(EMPTY_COMPARISON, { type: 'opened', dates });
    expect(state.dates).toEqual(dates);
    expect(state.report).toBeNull();
  });

  it('keeps what the tool took the files for, as soon as it says so', () => {
    expect(EMPTY_COMPARISON.recognized).toBeNull();
    const state = applyEvent(EMPTY_COMPARISON, { type: 'kind', recognized: { mode: 'flow', sure: true } });
    expect(state.recognized).toEqual({ mode: 'flow', sure: true });
    // …and still does once the Report is there
    const done = applyEvent(state, { type: 'done', report: { ...report([], []), mode: 'flow', recognized: { mode: 'flow', sure: true } } });
    expect(done.recognized).toEqual({ mode: 'flow', sure: true });
  });

  it('fills in page by page', () => {
    let state = applyEvent(EMPTY_COMPARISON, {
      type: 'started',
      pairs: [
        { old: 0, new: 0 },
        { old: 1, new: 1 },
      ],
    });
    expect(state.pairs).toHaveLength(2);
    state = applyEvent(state, { type: 'page', page: page(0), items: [item('p1-1', 0)], repeated: [], absorbed: [] });
    state = applyEvent(state, { type: 'page', page: page(1), items: [], repeated: [], absorbed: [] });
    expect(state.pages.map((p) => p.index)).toEqual([0, 1]);
    expect(state.items.map((i) => i.id)).toEqual(['p1-1']);
    expect(state.itemsByPage.map((list) => list.length)).toEqual([1, 0]);
    expect(state.report).toBeNull();
  });

  it('reads everything from the Report once it is there', () => {
    const first = [item('p1-1', 0)];
    let state = applyEvent(EMPTY_COMPARISON, { type: 'page', page: page(0), items: first, repeated: [], absorbed: [] });
    state = applyEvent(state, { type: 'page', page: page(1), items: [item('p2-1', 1)], repeated: [], absorbed: [] });
    const final = report([page(0), page(1)], [item('p1-1', 0), item('p2-1', 1)]);
    const done = applyEvent(state, { type: 'done', report: final });
    expect(done.report).toMatchObject({ format: final.format, createdAt: final.createdAt });
    expect(done.report!.items).toBe(done.items);
    expect(done.pages).toBe(final.pages);
    expect(done.items.map((i) => i.id)).toEqual(['p1-1', 'p2-1']);
    // Unchanged pages keep their arrays, so their markers are not rebuilt.
    expect(done.itemsByPage[0]).toBe(first);
  });

  it('follows the reading of the pages of a flowing-text comparison', () => {
    const state = applyEvent(EMPTY_COMPARISON, { type: 'reading', done: 3, total: 20 });
    expect(state.reading).toEqual({ done: 3, total: 20 });
    expect(state.pairs).toBeNull();
  });

  it('takes the items of a flowing-text Report as they are: it has no pairs of pages', () => {
    const final: Report = {
      ...report([], [item('h1', 0), item('t1', 0), item('t2', 4)]),
      mode: 'flow',
      compared: { text: true, strokes: false, pixels: false },
    };
    const done = applyEvent(EMPTY_COMPARISON, { type: 'done', report: final });
    expect(done.items.map((i) => i.id)).toEqual(['h1', 't1', 't2']);
    expect(done.report!.items).toBe(done.items);
    expect(done.pages).toEqual([]);
    const marked = setReview(done, 't2', { status: 'approved' });
    expect(marked.report!.items[2]!.review.status).toBe('approved');
    expect(marked.items).toBe(marked.report!.items);
    expect(marked.unsaved).toBe(true);
  });

  it('says when the comparison ran out of time', () => {
    const state = applyEvent(EMPTY_COMPARISON, { type: 'error', reason: 'timeout', message: '' });
    expect(state.failed).toBe(true);
    expect(state.timedOut).toBe(true);
  });

  it('lists an item on each later page that has it too, and keeps it one item', () => {
    let state = applyEvent(EMPTY_COMPARISON, { type: 'page', page: page(0), items: [item('p1-1', 0), item('p1-2', 0)], repeated: [], absorbed: [] });
    state = setReview(state, 'p1-1', { status: 'approved' });
    const first = state.itemsByPage[0];
    state = applyEvent(state, { type: 'page', page: page(1), items: [item('p2-1', 1)], repeated: ['p1-1'], absorbed: [] });
    state = applyEvent(state, { type: 'page', page: page(2), items: [], repeated: ['p1-1'], absorbed: [] });
    expect(state.items.map((one) => [one.id, one.repeats])).toEqual([
      ['p1-1', [1, 2]],
      ['p1-2', undefined],
      ['p2-1', undefined],
    ]);
    // The same object wherever it is listed, with the review it was given.
    const repeated = state.items[0]!;
    expect(repeated.review.status).toBe('approved');
    expect(state.itemsByPage[0]![0]).toBe(repeated);
    expect(state.itemsByPage[1]).toEqual([repeated, state.items[2]]);
    expect(state.itemsByPage[1]![0]).toBe(repeated);
    expect(state.itemsByPage[2]).toEqual([repeated]);
    expect(first).not.toBe(state.itemsByPage[0]);
  });

  it('takes the item of a page into that of an earlier one, with the mark it was given', () => {
    let state = applyEvent(EMPTY_COMPARISON, { type: 'page', page: page(0), items: [item('p1-1', 0), item('p1-2', 0)], repeated: [], absorbed: [] });
    state = applyEvent(state, { type: 'page', page: page(1), items: [item('p2-1', 1), item('p2-2', 1)], repeated: [], absorbed: [] });
    state = setReview(state, 'p2-1', { status: 'approved', note: '版' });
    const untouched = state.itemsByPage[0];
    state = applyEvent(state, {
      type: 'page',
      page: page(2),
      items: [],
      repeated: ['p1-1'],
      absorbed: [{ id: 'p2-1', into: 'p1-1' }],
    });
    expect(state.items.map((one) => [one.id, one.repeats])).toEqual([
      ['p1-1', [1, 2]],
      ['p1-2', undefined],
      ['p2-2', undefined],
    ]);
    // It had none of its own: the one given on the other page is kept.
    expect(state.items[0]!.review).toEqual({ status: 'approved', note: '版' });
    expect(state.itemsByPage.map((list) => list.map((one) => one.id))).toEqual([['p1-1', 'p1-2'], ['p1-1', 'p2-2'], ['p1-1']]);
    expect(state.itemsByPage[1]![0]).toBe(state.items[0]);
    expect(state.itemsByPage[2]![0]).toBe(state.items[0]);
    expect(untouched).not.toBe(state.itemsByPage[0]);
    expect(state.unsaved).toBe(true);
  });

  it('keeps the mark an item has over one given on another page it is on', () => {
    let state = applyEvent(EMPTY_COMPARISON, { type: 'page', page: page(0), items: [item('p1-1', 0)], repeated: [], absorbed: [] });
    state = applyEvent(state, { type: 'page', page: page(1), items: [item('p2-1', 1)], repeated: [], absorbed: [] });
    state = setReview(state, 'p1-1', { status: 'rejected' });
    state = setReview(state, 'p2-1', { status: 'approved' });
    state = applyEvent(state, { type: 'page', page: page(2), items: [], repeated: ['p1-1'], absorbed: [{ id: 'p2-1', into: 'p1-1' }] });
    expect(state.items.map((one) => [one.id, one.review.status])).toEqual([['p1-1', 'rejected']]);
  });

  it('takes an item on several pages from the Report once, and lists it on each of them', () => {
    const repeated = { ...item('p1-1', 0), repeats: [1] };
    let state = applyEvent(EMPTY_COMPARISON, { type: 'page', page: page(0), items: [item('p1-1', 0)], repeated: [], absorbed: [] });
    state = applyEvent(state, { type: 'page', page: page(1), items: [item('p2-1', 1)], repeated: ['p1-1'], absorbed: [] });
    state = setReview(state, 'p1-1', { note: 'ヘッダー' });
    const done = applyEvent(state, { type: 'done', report: report([page(0), page(1)], [repeated, item('p2-1', 1)]) });
    expect(done.items.map((one) => one.id)).toEqual(['p1-1', 'p2-1']);
    expect(done.items).toBe(done.report!.items);
    expect(done.items[0]!.review.note).toBe('ヘッダー');
    expect(done.itemsByPage[1]![0]).toBe(done.items[0]);
    expect(done.itemsByPage.map((list) => list.map((one) => one.id))).toEqual([['p1-1'], ['p1-1', 'p2-1']]);
    // As it was while it ran: nothing on screen is drawn anew.
    expect(done.itemsByPage[1]).toBe(state.itemsByPage[1]);
    expect(done.items[0]).toBe(state.items[0]);
  });

  it('keeps what it has when the pipeline fails', () => {
    let state = applyEvent(EMPTY_COMPARISON, { type: 'page', page: page(0), items: [item('p1-1', 0)], repeated: [], absorbed: [] });
    state = applyEvent(state, { type: 'error', reason: 'internal', message: 'boom' });
    expect(state.failed).toBe(true);
    expect(state.timedOut).toBe(false);
    expect(state.items).toHaveLength(1);
  });
});

describe('setReview', () => {
  const finished = () => {
    let state = applyEvent(EMPTY_COMPARISON, { type: 'page', page: page(0), items: [item('p1-1', 0)], repeated: [], absorbed: [] });
    state = applyEvent(state, { type: 'page', page: page(1), items: [item('p2-1', 1)], repeated: [], absorbed: [] });
    return applyEvent(state, {
      type: 'done',
      report: report([page(0), page(1)], [item('p1-1', 0), item('p2-1', 1)]),
    });
  };

  it('writes status and note into the Report, and nowhere else', () => {
    const before = finished();
    const after = setReview(setReview(before, 'p2-1', { status: 'approved' }), 'p2-1', { note: '承知' });
    expect(after.report!.items[1]!.review).toEqual({ status: 'approved', note: '承知' });
    expect(after.items).toBe(after.report!.items);
    expect(after.itemsByPage[1]![0]).toBe(after.items[1]);
    // The other page is untouched, and so is the state before.
    expect(after.itemsByPage[0]).toBe(before.itemsByPage[0]);
    expect(before.report!.items[1]!.review.status).toBe('unreviewed');
  });

  it('marks an item on several pages wherever it is listed', () => {
    let state = applyEvent(EMPTY_COMPARISON, { type: 'page', page: page(0), items: [item('p1-1', 0)], repeated: [], absorbed: [] });
    state = applyEvent(state, { type: 'page', page: page(1), items: [item('p2-1', 1)], repeated: ['p1-1'], absorbed: [] });
    state = setReview(state, 'p1-1', { status: 'approved' });
    expect(state.itemsByPage[0]![0]!.review.status).toBe('approved');
    expect(state.itemsByPage[1]![0]).toBe(state.itemsByPage[0]![0]);
  });

  it('changes nothing for an unknown item or the same value', () => {
    const before = finished();
    expect(setReview(before, 'nope', { status: 'approved' })).toBe(before);
    expect(setReview(before, 'p1-1', { status: 'unreviewed' })).toBe(before);
  });

  it('keeps reviews made while the comparison was still running', () => {
    let state = applyEvent(EMPTY_COMPARISON, { type: 'page', page: page(0), items: [item('p1-1', 0)], repeated: [], absorbed: [] });
    state = setReview(state, 'p1-1', { status: 'rejected', note: '要確認' });
    const done = applyEvent(state, { type: 'done', report: report([page(0)], [item('p1-1', 0)]) });
    expect(done.report!.items[0]!.review).toEqual({ status: 'rejected', note: '要確認' });
    expect(done.unsaved).toBe(true);
  });

  it('knows whether there is something marked that was not exported', () => {
    let state = finished();
    expect(state.unsaved).toBe(false);
    state = setReview(state, 'p1-1', { status: 'approved' });
    expect(state.unsaved).toBe(true);
    state = markExported(state);
    expect(state.unsaved).toBe(false);
    state = setReview(state, 'p1-1', { note: 'x' });
    expect(state.unsaved).toBe(true);
  });

  it('has nothing to lose once every mark is taken back before any export', () => {
    let state = setReview(finished(), 'p1-1', { status: 'approved' });
    state = setReview(state, 'p1-1', { status: 'unreviewed' });
    expect(state.unsaved).toBe(false);
  });
});

describe('setReviews', () => {
  const finished = () => {
    const items = [item('p1-1', 0), item('p1-2', 0), item('p2-1', 1)];
    let state = applyEvent(EMPTY_COMPARISON, { type: 'page', page: page(0), items: items.slice(0, 2), repeated: [], absorbed: [] });
    state = applyEvent(state, { type: 'page', page: page(1), items: items.slice(2), repeated: [], absorbed: [] });
    return applyEvent(state, { type: 'done', report: report([page(0), page(1)], items) });
  };

  it('marks several items in one go, each with its own note', () => {
    const before = finished();
    const after = setReviews(
      before,
      new Map([
        ['p1-1', { status: 'rejected' as const, note: '台帳' }],
        ['p1-2', { status: 'rejected' as const }],
      ]),
    );
    expect(after.report!.items.map((it) => it.review)).toEqual([
      { status: 'rejected', note: '台帳' },
      { status: 'rejected', note: '' },
      { status: 'unreviewed', note: '' },
    ]);
    expect(after.items).toBe(after.report!.items);
    expect(after.itemsByPage[0]).toEqual(after.items.slice(0, 2));
    expect(after.unsaved).toBe(true);
    // What it does not touch stays the same objects: nothing of it is drawn anew.
    expect(after.itemsByPage[1]).toBe(before.itemsByPage[1]);
    expect(after.items[2]).toBe(before.items[2]);
  });

  it('changes nothing where no item gets another status or note', () => {
    const before = finished();
    expect(setReviews(before, new Map())).toBe(before);
    expect(
      setReviews(before, new Map([['nope', { status: 'approved' as const }], ['p1-1', { status: 'unreviewed' as const, note: '' }]])),
    ).toBe(before);
  });
});

describe('restoreReviews', () => {
  const finished = () => {
    let state = applyEvent(EMPTY_COMPARISON, { type: 'page', page: page(0), items: [item('p1-1', 0), item('p1-2', 0)], repeated: [], absorbed: [] });
    state = applyEvent(state, { type: 'page', page: page(1), items: [item('p2-1', 1)], repeated: [], absorbed: [] });
    return applyEvent(state, {
      type: 'done',
      report: report([page(0), page(1)], [item('p1-1', 0), item('p1-2', 0), item('p2-1', 1)]),
    });
  };

  it('puts the marks of a record back into the Report, and nowhere else', () => {
    const before = finished();
    const after = restoreReviews(before, new Map([['p1-2', { status: 'approved' as const, note: '前回確認' }]]));
    expect(after.report!.items[1]!.review).toEqual({ status: 'approved', note: '前回確認' });
    expect(after.items).toBe(after.report!.items);
    expect(after.itemsByPage[0]![1]).toBe(after.items[1]);
    expect(after.itemsByPage[1]).toBe(before.itemsByPage[1]);
    expect(before.items[1]!.review.status).toBe('unreviewed');
  });

  it('counts them as exported: they are in a file already', () => {
    let state = restoreReviews(finished(), new Map([['p1-1', { status: 'rejected' as const, note: '' }]]));
    expect(state).toMatchObject({ unsaved: false, exported: true });
    state = setReview(state, 'p1-1', { status: 'unreviewed' });
    expect(state.unsaved).toBe(true);
  });

  it('keeps it known that marks made before the record was read are only here', () => {
    const marked = setReview(finished(), 'p2-1', { note: '今回' });
    const state = restoreReviews(marked, new Map([['p1-1', { status: 'approved' as const, note: '' }]]));
    expect(state.unsaved).toBe(true);
  });
});

describe('carryReviews', () => {
  const run = () => {
    let state = applyEvent(EMPTY_COMPARISON, { type: 'page', page: page(0), items: [item('p1-1', 0), item('p1-2', 0)], repeated: [], absorbed: [] });
    state = applyEvent(state, { type: 'page', page: page(1), items: [item('p2-1', 1)], repeated: [], absorbed: [] });
    return applyEvent(state, {
      type: 'done',
      report: report([page(0), page(1)], [item('p1-1', 0), item('p1-2', 0), item('p2-1', 1)]),
    });
  };

  it('puts back the marks of the same comparison left before it was done, and whether they were saved', () => {
    // Left after one page, two marks given, one of them saved.
    let left = applyEvent(EMPTY_COMPARISON, { type: 'page', page: page(0), items: [item('p1-1', 0), item('p1-2', 0)], repeated: [], absorbed: [] });
    left = markExported(setReview(left, 'p1-1', { status: 'approved' }));
    left = setReview(left, 'p1-2', { status: 'rejected', note: '確認' });
    const back = carryReviews(run(), left);
    expect(back.report!.items.map((one) => one.review)).toEqual([
      { status: 'approved', note: '' },
      { status: 'rejected', note: '確認' },
      { status: 'unreviewed', note: '' },
    ]);
    expect(back.itemsByPage[0]![1]).toBe(back.items[1]);
    expect(back).toMatchObject({ unsaved: true, exported: true });
  });

  it('keeps a mark given again meanwhile over the one left', () => {
    const left = setReview(run(), 'p1-1', { status: 'approved' });
    const again = setReview(run(), 'p1-1', { status: 'dismissed' });
    expect(carryReviews(again, left).items[0]!.review.status).toBe('dismissed');
  });

  it('puts each mark back once, as its item comes in: one taken back since stays so', () => {
    const left = setReview(setReview(run(), 'p1-1', { status: 'approved' }), 'p2-1', { status: 'rejected' });
    const first = applyEvent(EMPTY_COMPARISON, { type: 'page', page: page(0), items: [item('p1-1', 0), item('p1-2', 0)], repeated: [], absorbed: [] });
    let state = carryReviews(first, left, EMPTY_COMPARISON);
    expect(state.items[0]!.review.status).toBe('approved');
    state = setReview(state, 'p1-1', { status: 'unreviewed' });
    const before = state;
    state = applyEvent(state, { type: 'page', page: page(1), items: [item('p2-1', 1)], repeated: [], absorbed: [] });
    state = carryReviews(state, left, before);
    expect(state.items.map((one) => one.review.status)).toEqual(['unreviewed', 'unreviewed', 'rejected']);
    expect(carryReviews(state, left, state)).toBe(state);
  });
});

describe('markedCount', () => {
  it('counts the items with a verdict or a note', () => {
    let state = applyEvent(EMPTY_COMPARISON, { type: 'page', page: page(0), items: [item('p1-1', 0), item('p1-2', 0), item('p1-3', 0)], repeated: [], absorbed: [] });
    expect(markedCount(state)).toBe(0);
    state = setReview(setReview(state, 'p1-1', { status: 'approved' }), 'p1-3', { note: '後で' });
    expect(markedCount(state)).toBe(2);
  });
});

describe('the change history', () => {
  const text = { what: '柱を追加', before: 'なし', after: '柱', by: 'ai' as const };
  const done = () => {
    let state = applyEvent(EMPTY_COMPARISON, { type: 'page', page: page(0), items: [item('p1-1', 0), item('p1-2', 0)], repeated: [], absorbed: [] });
    state = applyEvent(state, { type: 'page', page: page(1), items: [item('p2-1', 1)], repeated: [], absorbed: [] });
    return applyEvent(state, { type: 'done', report: report([page(0), page(1)], [item('p1-1', 0), item('p1-2', 0), item('p2-1', 1)]) });
  };

  it('goes into the Report, and would be lost with the page', () => {
    const before = done();
    const state = takeHistory(before, new Map([['p1-1', text]]), before.items);
    expect(state.report!.items[0]!.history).toEqual(text);
    expect(state.items[0]).toBe(state.report!.items[0]);
    expect(state.itemsByPage[0]![0]).toBe(state.items[0]);
    expect(state.itemsByPage[1]).toBe(before.itemsByPage[1]);
    expect(state.unsaved).toBe(true);
    expect(markExported(state).unsaved).toBe(false);
  });

  it('stays unsaved whatever becomes of the marks', () => {
    const before = done();
    let state = takeHistory(before, new Map([['p1-1', text]]), before.items);
    state = setReview(setReview(state, 'p1-2', { status: 'approved' }), 'p1-2', { status: 'unreviewed' });
    expect(state.unsaved).toBe(true);
  });

  it('does not write over what a person wrote while the service was asked', () => {
    const asked = done();
    const state = writeHistory(asked, 'p1-1', { what: '自分で' });
    const next = takeHistory(state, new Map([['p1-1', text], ['p1-2', text]]), asked.items);
    expect(next.items[0]!.history).toEqual({ what: '自分で', before: '', after: '', by: 'person' });
    expect(next.items[1]!.history).toEqual(text);
    // Asked to write it again: then it does.
    expect(takeHistory(state, new Map([['p1-1', text]]), state.items).items[0]!.history).toEqual(text);
  });

  it('is a person\'s once changed by one, and gone once emptied', () => {
    const before = done();
    let state = takeHistory(before, new Map([['p1-1', text]]), before.items);
    state = writeHistory(state, 'p1-1', { after: '柱 105×105' });
    expect(state.items[0]!.history).toEqual({ what: '柱を追加', before: 'なし', after: '柱 105×105', by: 'person' });
    state = writeHistory(state, 'p1-1', { what: '', before: '', after: ' ' });
    expect(state.items[0]).not.toHaveProperty('history');
  });

  it('comes back from a record as saved', () => {
    const state = restoreReviews(done(), new Map(), new Map([['p2-1', text]]));
    expect(state.report!.items[2]!.history).toEqual(text);
    expect(state).toMatchObject({ unsaved: false, exported: true });
    const written = writeHistory(done(), 'p1-1', { what: 'x' });
    expect(restoreReviews(written, new Map(), new Map([['p2-1', text]])).unsaved).toBe(true);
  });
});
