import { describe, expect, it } from 'vitest';
import type { ChangeItem, HistoryText } from '../report';
import { askedFor, MOST_ITEMS, runAi, toWrite, type AiEnd, type Plan, type Reply } from './run';
import type { Subject } from './prompt';

const item = (n: number, over: Partial<ChangeItem> = {}): ChangeItem => ({
  id: `i${n}`,
  page: 0,
  kind: 'added',
  target: 'stroke',
  count: 1,
  oldValue: null,
  newValue: null,
  oldBox: null,
  newBox: null,
  oldAttrs: null,
  newAttrs: null,
  review: { status: 'unreviewed', note: '' },
  ...over,
});
const items = (count: number) => Array.from({ length: count }, (_, n) => item(n + 1));
const written = (by: HistoryText['by']) => ({ what: 'a', before: 'b', after: 'c', by });

const plan = (listed: ChangeItem[], over: Partial<Parameters<typeof toWrite>[1]> = {}) => toWrite(listed, { again: false, all: false, draft: () => null, ...over });
const asked = ({ ask }: Plan) => ask.map(({ id }) => id);

describe('toWrite', () => {
  it('takes what the list shows, but false alarms and what is written already', () => {
    const all = [
      item(1),
      item(2, { review: { status: 'dismissed', note: '' } }),
      item(3, { history: written('person') }),
      item(4, { history: written('ai') }),
      item(5, { review: { status: 'approved', note: '' } }),
    ];
    expect(plan(all)).toMatchObject({ already: 2, left: 0 });
    expect(asked(plan(all))).toEqual(['i1', 'i5']);
    expect(asked(plan(all, { again: true }))).toEqual(['i1', 'i3', 'i4', 'i5']);
  });

  it('leaves to the AI only what the tool cannot write by itself', () => {
    const own = written('tool');
    const draft = ({ id }: ChangeItem) => (id === 'i2' || id === 'i3' ? own : null);
    const some = [item(1), item(2), item(3, { history: written('person') })];
    expect(plan(some, { draft })).toMatchObject({ now: new Map([['i2', own]]), already: 1 });
    expect(asked(plan(some, { draft }))).toEqual(['i1']);
    // …but where the AI is to write everything.
    expect(plan(some, { draft, all: true }).now.size).toBe(0);
    expect(asked(plan(some, { draft, all: true }))).toEqual(['i1', 'i2']);
  });

  it('asks once about changes that are the same', () => {
    const some = [item(1), item(2, { alike: 'i1' }), item(3), item(4, { alike: 'i1' })];
    const { ask, same } = plan(some);
    expect(ask.map(({ id }) => id)).toEqual(['i1', 'i3']);
    expect(same.get('i1')!.map(({ id }) => id)).toEqual(['i2', 'i4']);
    expect(askedFor({ ask, same })).toBe(4);
    // The first of them is not in the list: the next one stands for them.
    expect(asked(plan(some.slice(1)))).toEqual(['i2', 'i3']);
    // One of them is written already: the others are as that one, to be looked at.
    const later = plan([item(1, { history: written('ai') }), ...some.slice(1)]);
    expect(later.now).toEqual(new Map([['i2', written('unsure')], ['i4', written('unsure')]]));
    expect(asked(later)).toEqual(['i3']);
  });

  it('takes so many in one go, and says how many are left', () => {
    const { ask: taken, left } = plan(items(MOST_ITEMS + 5));
    expect(taken).toHaveLength(MOST_ITEMS);
    expect(left).toBe(5);
  });
});

/** Runs it with a service that answers as `answer` says: given the numbers it is asked for. */
async function run(all: ChangeItem[], answer: (nos: number[], call: number) => Reply | Promise<Reply>, controller = new AbortController(), same: Plan['same'] = new Map()) {
  const got = new Map<string, HistoryText>();
  const calls: number[][] = [];
  const waits: number[] = [];
  const steps: number[] = [];
  let running = 0;
  let most = 0;
  const end: AiEnd = await runAi({
    items: all,
    same,
    numberOf: (one) => Number(one.id.slice(1)),
    subjectOf: async (one, no): Promise<Subject> => ({ no, kind: one.kind, said: '', place: '', sheet: '', oldValue: null, newValue: null, context: null, picture: null }),
    ask: async (subjects) => {
      const nos = subjects.map(({ no }) => no);
      const call = calls.push(nos);
      most = Math.max(most, ++running);
      await null;
      const reply = await answer(nos, call);
      running--;
      return reply;
    },
    onWritten: (texts) => texts.forEach((text, id) => got.set(id, text)),
    onProgress: (done) => steps.push(done),
    wait: async (ms) => void waits.push(ms),
    signal: controller.signal,
  });
  return { end, got, calls, waits, steps, most };
}
const all = (nos: number[]): Reply => ({
  ok: true,
  text: JSON.stringify({ changes: nos.map((no) => ({ no, what: `w${no}`, before: '', after: '', sure: no !== 2 })) }),
});

describe('runAi', () => {
  it('asks for a few at a time, some of them side by side', async () => {
    const { end, got, calls, steps, most } = await run(items(17), all);
    expect(end).toEqual({ written: 17, unsure: 1, failed: 0, stopped: null, aborted: false });
    expect(got.size).toBe(17);
    expect(got.get('i17')?.what).toBe('w17');
    expect(calls.map((nos) => nos.length).sort()).toEqual([1, 4, 4, 4, 4]);
    expect(steps.at(-1)).toBe(17);
    expect(most).toBeLessThanOrEqual(3);
  });

  it('does not put changes of two sheets in one question', async () => {
    const { calls } = await run([item(1), item(2), item(3, { page: 1 }), item(4, { page: 1 })], all);
    expect(calls).toEqual([[1, 2], [3, 4]]);
  });

  it('writes what it is told of one change of all that are the same, to be looked at', async () => {
    const { end, got, calls, steps } = await run(items(1), all, undefined, new Map([['i1', [item(7), item(8)]]]));
    expect(calls).toEqual([[1]]);
    expect([...got].map(([id, { what, by }]) => [id, what, by])).toEqual([['i1', 'w1', 'ai'], ['i7', 'w1', 'unsure'], ['i8', 'w1', 'unsure']]);
    expect(end).toMatchObject({ written: 3, unsure: 2, failed: 0 });
    expect(steps).toEqual([3]);
  });

  it('asks once more for those left out, and only for them', async () => {
    const { end, calls } = await run(items(4), (nos, call) => all(call === 1 ? nos.slice(0, 3) : nos));
    expect(calls).toEqual([[1, 2, 3, 4], [4]]);
    expect(end).toMatchObject({ written: 4, failed: 0 });
  });

  it('leaves empty what it does not get', async () => {
    const { end, got, calls } = await run(items(4), (nos) => all(nos.filter((no) => no !== 4)));
    expect(calls).toEqual([[1, 2, 3, 4], [4]]);
    expect(end).toMatchObject({ written: 3, failed: 1, stopped: null });
    expect(got.has('i4')).toBe(false);
  });

  it('waits and tries again where the service is busy', async () => {
    const { end, calls, waits } = await run(items(4), (nos, call) => (call < 3 ? { ok: false, reason: 'busy', detail: '' } : all(nos)));
    expect(calls).toHaveLength(3);
    expect(waits).toHaveLength(2);
    expect(waits[1]!).toBeGreaterThan(waits[0]!);
    expect(end).toMatchObject({ written: 4, stopped: null });
  });

  it('stops at once at what will not get better', async () => {
    for (const reason of ['key', 'credit', 'missing', 'network'] as const) {
      const { end, calls, waits } = await run(items(40), () => ({ ok: false, reason, detail: 'why' }));
      expect(end, reason).toEqual({ written: 0, unsure: 0, failed: 40, stopped: { reason, detail: 'why' }, aborted: false });
      expect(calls.length, reason).toBeLessThanOrEqual(3);
      expect(waits, reason).toEqual([]);
    }
  });

  it('tries again where the connection was lost on the way', async () => {
    const { end } = await run(items(12), (nos, call) => (call === 4 ? { ok: false, reason: 'network', detail: '' } : all(nos)));
    expect(end).toMatchObject({ written: 12, stopped: null });
    const lost = await run(items(16), (nos, call) => (call === 4 ? { ok: false, reason: 'network', detail: '' } : all(nos)));
    expect(lost.end).toMatchObject({ written: 16, stopped: null });
    expect(lost.waits).toHaveLength(1);
  });

  it('goes on past one question that fails, and gives up where all do', async () => {
    const past = await run(items(16), (nos) => (nos.includes(5) ? { ok: false, reason: 'refused', detail: 'no' } : all(nos)));
    expect(past.end).toEqual({ written: 12, unsure: 1, failed: 4, stopped: { reason: 'refused', detail: 'no' }, aborted: false });
    const never = await run(items(80), () => ({ ok: false, reason: 'other', detail: 'no pictures' }));
    expect(never.calls.length).toBeLessThanOrEqual(4);
    expect(never.end).toMatchObject({ written: 0, failed: 80, stopped: { reason: 'other', detail: 'no pictures' } });
  });

  it('stops when told to, and keeps what it has', async () => {
    const controller = new AbortController();
    const { end, got, calls } = await run(
      items(40),
      (nos, call) => {
        if (call === 4) controller.abort();
        return all(nos);
      },
      controller,
    );
    expect(end.aborted).toBe(true);
    expect(end.stopped).toBeNull();
    expect(got.size).toBe(end.written);
    expect(calls.length).toBeLessThan(10);
  });
});
