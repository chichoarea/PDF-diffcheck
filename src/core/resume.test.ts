import { describe, expect, it } from 'vitest';
import { DEFAULT_PARAMS } from './params';
import type { ChangeItem, FileReport, PageReport, Report } from './report';
import { matchRecord, readRecord } from './resume';

const page = (index: number, old: number | null = index, now: number | null = index): PageReport => ({
  index,
  old,
  new: now,
  oldSize: { width: 100, height: 100 },
  newSize: { width: 100, height: 100 },
  transform: { scale: 1, dx: 0, dy: 0 },
  registration: { scaleX: 1, scaleY: 1, dx: 0, dy: 0 },
  alignment: { method: 'identity', anchors: 3, inliers: 3 },
  textCount: { old: 1, new: 1 },
  strokeCount: { old: 0, new: 0 },
  hidden: { old: { texts: 0, strokes: 0 }, new: { texts: 0, strokes: 0 } },
  residual: null,
});

const box = (x: number) => ({ x, y: 10, width: 20, height: 8 });

const item = (over: Partial<ChangeItem>): ChangeItem => ({
  id: 'p1-1',
  page: 0,
  kind: 'changed',
  target: 'text',
  count: 1,
  oldValue: '910',
  newValue: '1820',
  oldBox: box(10),
  newBox: box(10),
  oldAttrs: null,
  newAttrs: null,
  review: { status: 'unreviewed', note: '' },
  ...over,
});

const file = (name: string, sha256: string): FileReport => ({
  name,
  sha256,
  byteLength: 1,
  pageCount: 2,
  created: null,
  modified: null,
  imageOnly: false,
});

const report = (items: ChangeItem[], over: Partial<Report> = {}): Report => ({
  format: 'pdf-sabun.report',
  formatVersion: 1,
  tool: { name: 'pdf-sabun', version: 'test' },
  createdAt: '2026-12-19T00:00:00.000Z',
  mode: 'fixed',
  compared: { text: true, strokes: true, pixels: true },
  params: DEFAULT_PARAMS,
  files: { old: file('a.pdf', 'aa'), new: file('b.pdf', 'bb') },
  pages: [page(0), page(1)],
  items,
  warnings: [],
  ...over,
});

/** A Report as exported, read back. */
const saved = (exported: Report) => readRecord(`${JSON.stringify(exported, null, 2)}\n`)!;

const approved = (note = '') => ({ status: 'approved' as const, note });

describe('readRecord', () => {
  it('reads back a Report this tool exported', () => {
    const record = saved(report([item({ review: approved('確認済み') })]));
    expect(record.mode).toBe('fixed');
    expect(record.files.old).toEqual({ name: 'a.pdf', sha256: 'aa' });
    expect(record.files.new).toEqual({ name: 'b.pdf', sha256: 'bb' });
  });

  it('reads nothing else as one', () => {
    expect(readRecord('')).toBeNull();
    expect(readRecord('%PDF-1.7')).toBeNull();
    expect(readRecord('[]')).toBeNull();
    expect(readRecord('{"items": []}')).toBeNull();
    expect(readRecord(JSON.stringify({ ...report([]), format: 'other' }))).toBeNull();
    expect(readRecord(JSON.stringify({ ...report([]), formatVersion: 2 }))).toBeNull();
    expect(readRecord(JSON.stringify({ ...report([]), mode: 'other' }))).toBeNull();
    expect(readRecord(JSON.stringify({ ...report([]), items: [null] }))).toBeNull();
  });
});

describe('matchRecord', () => {
  it('puts each mark back on the same change, found by what it is and where', () => {
    const record = saved(
      report([
        item({ id: 'p1-1', review: approved('寸法を確認') }),
        item({ id: 'p1-2', oldValue: 'A', newValue: 'B', oldBox: box(40), newBox: box(40) }),
        item({ id: 'p2-1', page: 1, kind: 'added', oldValue: null, newValue: '注記', oldBox: null, review: { status: 'rejected', note: '' } }),
      ]),
    );
    // Compared again: the same changes, numbered and listed in another order.
    const now = report([
      item({ id: 'p2-9', page: 1, kind: 'added', oldValue: null, newValue: '注記', oldBox: null }),
      item({ id: 'p1-7' }),
      item({ id: 'p1-8', oldValue: 'A', newValue: 'B', oldBox: box(40), newBox: box(40) }),
    ]);
    const outcome = matchRecord(now, record);
    expect(outcome.kind).toBe('applied');
    if (outcome.kind !== 'applied') return;
    expect([...outcome.reviews]).toEqual([
      ['p1-7', approved('寸法を確認')],
      ['p2-9', { status: 'rejected', note: '' }],
    ]);
    expect(outcome.missing).toBe(0);
  });

  it('puts back a false alarm, the third verdict', () => {
    const record = saved(report([item({ review: { status: 'dismissed', note: '改行の違いだけ' } })]));
    const outcome = matchRecord(report([item({ id: 'p1-9' })]), record);
    expect(outcome.kind === 'applied' && [...outcome.reviews]).toEqual([['p1-9', { status: 'dismissed', note: '改行の違いだけ' }]]);
  });

  it('counts the marks whose change is not there any more', () => {
    const record = saved(report([item({ review: approved() }), item({ id: 'p1-2', newValue: '2000', review: approved() })]));
    const outcome = matchRecord(report([item({ id: 'p1-1' })]), record);
    expect(outcome).toMatchObject({ kind: 'applied', missing: 1 });
    if (outcome.kind === 'applied') expect([...outcome.reviews.keys()]).toEqual(['p1-1']);
  });

  it('tells changes that are alike apart by their order', () => {
    const alike = (id: string, review = item({}).review) => item({ id, target: 'stroke', oldValue: null, newValue: null, review });
    const record = saved(report([alike('p1-1'), alike('p1-2', approved('2つ目'))]));
    const outcome = matchRecord(report([alike('p1-1'), alike('p1-2')]), record);
    if (outcome.kind !== 'applied') throw new Error(outcome.kind);
    expect([...outcome.reviews]).toEqual([['p1-2', approved('2つ目')]]);
  });

  it('finds the same change on several pages where it is on the same pages', () => {
    const pages = [page(0), page(1), page(2)];
    const record = saved(report([item({ repeats: [1, 2], review: approved('版の表記') })], { pages }));
    const same = matchRecord(report([item({ id: 'p1-5', repeats: [1, 2] })], { pages }), record);
    expect(same).toMatchObject({ kind: 'applied', missing: 0 });
    if (same.kind === 'applied') expect([...same.reviews.keys()]).toEqual(['p1-5']);
    // On fewer pages now, or on one: that is not the change that was marked.
    expect(matchRecord(report([item({ repeats: [1] })], { pages }), record)).toMatchObject({ kind: 'applied', missing: 1 });
    expect(matchRecord(report([item({})], { pages }), record)).toMatchObject({ kind: 'applied', missing: 1 });
  });

  it('finds a text again that was read as a cell of a table then, and is not now: what stands in a title block', () => {
    const cell = item({ target: 'table', review: approved('ok'), table: { caption: null, part: 'cell', row: ['日付'], column: ['A邸'] } });
    const { reviews, missing } = matchRecord(report([item({ where: { block: true, near: '日付', part: {} } })]), saved(report([cell]))) as { reviews: Map<string, unknown>; missing: number };
    expect([reviews.get('p1-1'), missing]).toEqual([approved('ok'), 0]);
  });

  it('leaves alone a change that was marked since', () => {
    const record = saved(report([item({ review: approved('前回') })]));
    const outcome = matchRecord(report([item({ review: { status: 'rejected', note: '今回' } })]), record);
    if (outcome.kind !== 'applied') throw new Error(outcome.kind);
    expect(outcome.reviews.size).toBe(0);
    expect(outcome.missing).toBe(0);
  });

  it('finds the changes of flowing text by the pages of each file they are on', () => {
    const at = (page: number) => [{ page, box: box(10) }];
    const flow = (items: ChangeItem[]) => report(items, { mode: 'flow', pages: [] });
    const record = saved(flow([item({ id: 't1', page: 4, oldSpans: at(3), newSpans: at(4), review: approved() })]));
    const outcome = matchRecord(
      flow([
        item({ id: 't1', page: 4, oldSpans: at(2), newSpans: at(4) }),
        item({ id: 't2', page: 4, oldSpans: at(3), newSpans: at(4) }),
      ]),
      record,
    );
    if (outcome.kind !== 'applied') throw new Error(outcome.kind);
    expect([...outcome.reviews.keys()]).toEqual(['t2']);
  });

  it('says when the record is of other files, of the two the other way round, or of the other way of comparing', () => {
    const record = saved(report([item({ review: approved() })]));
    const other = { old: file('a.pdf', 'aa'), new: file('c.pdf', 'cc') };
    expect(matchRecord(report([item({})], { files: other }), record)).toEqual({ kind: 'otherFiles' });
    const reversed = { old: file('b.pdf', 'bb'), new: file('a.pdf', 'aa') };
    expect(matchRecord(report([item({})], { files: reversed }), record)).toEqual({ kind: 'reversed' });
    expect(matchRecord(report([item({})], { mode: 'flow', pages: [] }), record)).toEqual({
      kind: 'otherMode',
      mode: 'fixed',
    });
  });
});

describe('the change history in a record', () => {
  const text = { what: '柱を追加', before: 'なし', after: '柱', by: 'unsure' as const };

  it('comes back with the marks, and by itself', () => {
    const record = saved(report([item({ review: approved(), history: text }), item({ id: 'p1-2', newValue: 'x', history: text })]));
    const outcome = matchRecord(report([item({ id: 'a' }), item({ id: 'b', newValue: 'x' })]), record);
    if (outcome.kind !== 'applied') throw new Error(outcome.kind);
    expect([...outcome.reviews.keys()]).toEqual(['a']);
    expect(outcome.histories).toEqual(new Map([['a', text], ['b', text]]));
    expect(outcome.missing).toBe(0);
  });

  it('comes back whoever wrote it', () => {
    for (const by of ['tool', 'ai', 'unsure', 'person'] as const) {
      const outcome = matchRecord(report([item({ id: 'a' })]), saved(report([item({ history: { ...text, by } })])));
      expect(outcome).toMatchObject({ histories: new Map([['a', { ...text, by }]]) });
    }
  });

  it('counts as missing where its change is gone, and leaves alone what was written since', () => {
    const record = saved(report([item({ history: text })]));
    expect(matchRecord(report([]), record)).toMatchObject({ kind: 'applied', missing: 1 });
    const now = { ...text, what: '今回', by: 'person' as const };
    expect(matchRecord(report([item({ history: now })]), record)).toMatchObject({ histories: new Map(), missing: 0 });
  });

  it('is left out where it is not what this tool writes, and the marks still come back', () => {
    for (const history of [{ ...text, by: 'someone' }, { ...text, what: 1 }, 'x', null]) {
      const file = { ...report([]), items: [{ ...item({ review: approved() }), history }] };
      const outcome = matchRecord(report([item({})]), readRecord(JSON.stringify(file))!);
      if (outcome.kind !== 'applied') throw new Error(outcome.kind);
      expect(outcome.reviews.size).toBe(1);
      expect(outcome.histories.size).toBe(0);
    }
  });
});
