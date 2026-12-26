import type { MarkParams } from '../params';
import { legendOf, sameMark, type LegendMark, type MarkSheet } from './legend';
import { isPlain } from './placed';

// The legend of a set of drawings stands on a sheet of its own as often as on
// the plans: of 25 sets that were looked at, on another one in 14. So what a
// sheet does not say of its marks, those of the set are asked for. That is
// less sure than what stands on the sheet itself, and held to more: the sheet
// has to be drawn with several of the marks of that legend (see placed.ts); a
// plain ring or box is left out, and so is a number in one, which is another
// note on every sheet; and where two sheets say two things, neither is taken.

/**
 * The other pages to look for the legend of a page on, given how surely each
 * says it has one: the surest first, and of those the nearest. The sheets of
 * a trade begin with its legend, so one before the page is nearer than one as
 * far after it.
 */
export function legendPages(ranks: readonly number[], page: number): number[] {
  const far = (other: number) => (other < page ? page - other : 2 * (other - page));
  return ranks
    .map((rank, other) => ({ rank, other }))
    .filter(({ rank, other }) => rank > 0 && other !== page)
    .sort((a, b) => b.rank - a.rank || far(a.other) - far(b.other))
    .map(({ other }) => other);
}

/** The marks that sheets of the set explain, those of one sheet together. */
export type Pool = readonly (readonly LegendMark[])[];

/** What can be said of a mark on any sheet of a set. */
const isForAll = (mark: LegendMark) => !mark.glyph && !isPlain(mark) && !/^[\d.\-‐]+$/u.test(mark.letters) && !(mark.solid && mark.lines.length < 3);

/** What a sheet explains that can be said on any other. */
export const legendForAll = (sheet: MarkSheet, params: MarkParams): LegendMark[] => legendOf(sheet, params).filter(isForAll);

/** The legends of some sheets together, but for what they do not say alike. */
export function poolOf(legends: readonly (readonly LegendMark[])[], params: MarkParams): Pool {
  const saidOtherwise = (mark: LegendMark, n: number) => legends.some((other, m) => m !== n && other.some((one) => one.words[0] !== mark.words[0] && sameMark(one, mark, params)));
  return legends.map((marks, n) => marks.filter((mark) => !saidOtherwise(mark, n))).filter((marks) => marks.length > 0);
}
