import type { ChangeItem, HistoryText } from '../report';
import { readAnswer } from './answer';
import type { Subject } from './prompt';
import type { AiFailure, FailReason } from './service';

// All the questions of one go: a few changes in each, a few side by side.
// What to do where one fails is decided here, so that a wrong key costs one
// round of questions and not fifty.

/** The AI is asked about so many changes in one go, at most: what it costs is seen before it goes on. */
export const MOST_ITEMS = 200;
/** So many changes in one question. More, and the model mixes them up; fewer, and what it is told to do is paid for each time. */
const PER_QUESTION = 4;
/** So many questions side by side: more, and the smallest accounts are told to slow down. */
const SIDE_BY_SIDE = 3;
/** How long to wait before a question is asked again, the first time and the second. */
const WAITS = [2000, 8000];
/** So many questions failed and none answered: they all will. */
const HOPELESS = 2;

/** These do not get better by asking again. */
const LASTING: ReadonlySet<FailReason> = new Set(['key', 'credit', 'missing']);
const PASSING: ReadonlySet<FailReason> = new Set(['busy', 'timeout', 'network']);

export type Reply = { ok: true; text: string } | ({ ok: false } & AiFailure);

export interface AiEnd {
  written: number;
  /** Of those, how many are to be looked at. */
  unsure: number;
  /** Asked for, and not written. */
  failed: number;
  /** Why some were not written; the last reason there was. */
  stopped: AiFailure | null;
  /** Its user stopped it. */
  aborted: boolean;
}

export interface Plan {
  /** What is written at once, by the id of its item, and nothing sent. */
  now: Map<string, HistoryText>;
  /** What the AI is asked about… */
  ask: ChangeItem[];
  /** …and by the id of each, the others whose lines changed just so: what it says of the one is written of them, too. */
  same: Map<string, ChangeItem[]>;
  /** How many are written already. */
  already: number;
  /** How many are too many for one go. */
  left: number;
}

const others = (same: Plan['same'], { id }: ChangeItem) => same.get(id) ?? [];
/** For all that a plan leaves to the AI: how many changes that is. */
export const askedFor = ({ ask, same }: Pick<Plan, 'ask' | 'same'>): number => ask.reduce((sum, item) => sum + 1 + others(same, item).length, 0);

/** What was written of a change, for another that is just like it: at another place, so that it is to be looked at. */
const forAnother = ({ what, before, after }: HistoryText): HistoryText => ({ what, before, after, by: 'unsure' });

/**
 * What there is to write, of the items the list shows, and who writes it: not
 * false alarms, and what is written already only where it is to be written
 * `again`. The tool writes what it can by itself (`draft`), and the AI is
 * asked about the rest, but only once about changes that are the same; with
 * `all` it is asked about everything.
 */
export function toWrite(listed: readonly ChangeItem[], { again, all, draft }: { again: boolean; all: boolean; draft: (item: ChangeItem) => HistoryText | null }): Plan {
  const real = listed.filter((item) => item.review.status !== 'dismissed');
  const now: Plan['now'] = new Map();
  const same: Plan['same'] = new Map();
  const asked: ChangeItem[] = [];
  /** The first of each kind that is asked about, or what is there already of one. */
  const first = new Map<string, ChangeItem>();
  const there = new Map<string, HistoryText>();
  const kindOf = (item: ChangeItem) => item.alike ?? item.id;
  if (!again) for (const item of real) if (item.history && item.target === 'stroke' && !there.has(kindOf(item))) there.set(kindOf(item), item.history);
  let already = 0;
  for (const item of real) {
    if (item.history) already++;
    if (item.history && !again) continue;
    const own = all ? null : draft(item);
    if (own) {
      now.set(item.id, own);
      continue;
    }
    const known = there.get(kindOf(item));
    const before = first.get(kindOf(item));
    if (known) now.set(item.id, forAnother(known));
    else if (before) same.set(before.id, [...others(same, before), item]);
    else {
      first.set(kindOf(item), item);
      asked.push(item);
    }
  }
  const ask = asked.slice(0, MOST_ITEMS);
  return { now, ask, same, already, left: askedFor({ ask: asked.slice(MOST_ITEMS), same }) };
}

/** The items in questions: a few each, in order, and those of one sheet together. */
function questionsOf(items: readonly ChangeItem[]): ChangeItem[][] {
  const questions: ChangeItem[][] = [];
  for (const item of items) {
    const last = questions.at(-1);
    if (last && last.length < PER_QUESTION && last[0]!.page === item.page) last.push(item);
    else questions.push([item]);
  }
  return questions;
}

export async function runAi(options: {
  items: readonly ChangeItem[];
  /** Those that are just like one of them (see Plan). */
  same: Plan['same'];
  numberOf: (item: ChangeItem) => number;
  /** What the model is told of an item, its picture with it. */
  subjectOf: (item: ChangeItem, no: number) => Promise<Subject>;
  ask: (subjects: Subject[]) => Promise<Reply>;
  /** By the id of each item. */
  onWritten: (texts: ReadonlyMap<string, HistoryText>) => void;
  /** So many of the items are done with, written or not. */
  onProgress: (done: number) => void;
  wait: (ms: number) => Promise<void>;
  signal: AbortSignal;
}): Promise<AiEnd> {
  const { items, same, numberOf, subjectOf, ask, onWritten, onProgress, wait, signal } = options;
  const waiting = questionsOf(items);
  let done = 0;
  let written = 0;
  let unsure = 0;
  let answered = 0;
  let failures = 0;
  let failure: AiFailure | null = null;
  /** There is no use in going on. */
  let over = false;

  /** One question, asked again where that may help. */
  const answerTo = async (subjects: Subject[]): Promise<Reply> => {
    for (let time = 0; ; time++) {
      const reply = await ask(subjects);
      if (signal.aborted || over || reply.ok || !PASSING.has(reply.reason) || time >= WAITS.length) return reply;
      // Never reached yet: that is the address, or a service that no web page may ask.
      if (reply.reason === 'network' && answered === 0) return reply;
      await wait(WAITS[time]!);
      if (signal.aborted || over) return reply;
    }
  };

  const work = async () => {
    for (let question = waiting.shift(); question; question = waiting.shift()) {
      if (signal.aborted || over) return;
      let open = new Map(question.map((item) => [numberOf(item), item]));
      const subjects = new Map<number, Subject>();
      for (const [no, item] of open) {
        subjects.set(no, await subjectOf(item, no));
        if (signal.aborted || over) return;
      }
      // Once more for those left out of the answer, and only for them.
      for (let time = 0; time < 2 && open.size > 0; time++) {
        const reply = await answerTo([...open.keys()].map((no) => subjects.get(no)!));
        if (signal.aborted) return;
        if (!reply.ok) {
          failures++;
          failure = { reason: reply.reason, detail: reply.detail };
          if (LASTING.has(reply.reason) || (answered === 0 && (reply.reason === 'network' || failures >= HOPELESS))) over = true;
          break;
        }
        answered++;
        const read = readAnswer(reply.text, open);
        const texts = new Map(
          [...read].flatMap(([no, text]) => {
            const item = open.get(no)!;
            return [[item.id, text] as const, ...others(same, item).map((other) => [other.id, forAnother(text)] as const)];
          }),
        );
        if (texts.size > 0) onWritten(texts);
        written += texts.size;
        unsure += [...texts.values()].filter(({ by }) => by === 'unsure').length;
        open = new Map([...open].filter(([no]) => !read.has(no)));
      }
      done += askedFor({ ask: question, same });
      if (!over) onProgress(done);
    }
  };
  await Promise.all(Array.from({ length: SIDE_BY_SIDE }, work));
  const aborted = signal.aborted;
  return { written, unsure, failed: aborted ? 0 : askedFor({ ask: [...items], same }) - written, stopped: aborted ? null : failure, aborted };
}
