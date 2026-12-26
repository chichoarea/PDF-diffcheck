import type { PlacesParams } from '../params';
import type { PageSpan, SharedStretch } from '../report';
import type { TableMatch } from '../tables/compare';
import { runAt, type Stream } from './stream';
import type { Token } from './tokens';

// Which part of a page is which part of a page of the other file. Two files
// of flowing text have no pages in common, so whoever turns from one to the
// other, or reads both side by side, has to be brought to the same text.

/** A text both files have, and where it is in each. */
export interface SharedText {
  old: PageSpan;
  new: PageSpan;
}

interface Side {
  stream: Stream;
  tokens: readonly Token[];
}

/**
 * The words both texts have (`same`: for every old word the new one it is,
 * or -1), as the lines they are in: a pair wherever a line begins in either.
 */
export function sharedLines(older: Side, newer: Side, same: Int32Array): SharedText[] {
  const texts: SharedText[] = [];
  let before: [number, number] | null = null;
  same.forEach((j, i) => {
    if (j < 0) return;
    const a = runAt(older.stream, older.tokens[i]!.start);
    const b = runAt(newer.stream, newer.tokens[j]!.start);
    if (before && before[0] === a && before[1] === b) return;
    before = [a, b];
    const [old, now] = [older.stream.runs[a]!, newer.stream.runs[b]!];
    texts.push({ old: { page: old.page, box: old.bbox }, new: { page: now.page, box: now.bbox } });
  });
  return texts;
}

/** The cells two tables have the same. */
export const sharedCells = (same: TableMatch['same']): SharedText[] =>
  same.flatMap(([[old], [now]]) =>
    old && now && old.text !== '' ? [{ old: { page: old.page, box: old.box }, new: { page: now.page, box: now.box } }] : [],
  );

/** Texts in the order they are read in, put together as long as both files go on down the page alike. */
export function stretchesOf(texts: readonly SharedText[], params: PlacesParams): SharedStretch[] {
  const stretches: SharedStretch[] = [];
  let run: SharedText[] = [];
  const close = () => {
    const [first, last] = [run[0], run.at(-1)];
    if (!first || !last) return;
    const reach = (side: 'old' | 'new') => ({
      page: first[side].page,
      from: round(first[side].box.y),
      to: round(last[side].box.y + last[side].box.height),
    });
    stretches.push({ old: reach('old'), new: reach('new') });
  };
  for (const text of texts) {
    if (!goesOn(run, text, params.slack)) {
      close();
      run = [];
    }
    run.push(text);
  }
  close();
  return stretches;
}

/** A tenth of a point is far finer than anything on a screen. */
const round = (value: number) => Math.round(value * 10) / 10;

/** Whether a text goes on with a stretch: no line of it is further than `slack` from where both ends say it is. */
function goesOn(run: readonly SharedText[], text: SharedText, slack: number): boolean {
  const [first, last] = [run[0], run.at(-1)];
  if (!first || !last || text.old.page !== first.old.page || text.new.page !== first.new.page) return false;
  const stepOld = text.old.box.y - last.old.box.y;
  const stepNew = text.new.box.y - last.new.box.y;
  // Texts of one line stand a little higher or lower than one another.
  if (stepOld < -slack || stepNew < -slack || Math.abs(stepOld - stepNew) > slack) return false;
  const old = text.old.box.y - first.old.box.y;
  const now = text.new.box.y - first.new.box.y;
  const rate = old > slack ? now / old : 1;
  return run.every(({ old: { box: a }, new: { box: b } }) => Math.abs(first.new.box.y + (a.y - first.old.box.y) * rate - b.y) <= slack);
}
