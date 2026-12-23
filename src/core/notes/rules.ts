import type { Lie } from '../flow/runs';
import type { VisibleStroke } from '../visibility';

// The lines drawn between texts: what stands in two boxes of a form, or in a
// box and beside it, is not one note, however near it is.

/** A line drawn along or across the way a text reads: where it stands, and from where to where it goes. */
interface Rule {
  at: number;
  from: number;
  to: number;
}

export interface Rules {
  /** Whether a line is drawn between two lines of text, the one under the other. */
  under(one: Lie, next: Lie): boolean;
  /** Whether one is drawn between two texts on a line. */
  beside(one: Lie, next: Lie): boolean;
}

/** No line at all, for a sheet whose lines are not looked at. */
export const NO_RULES: Rules = { under: () => false, beside: () => false };

/** Lines shorter than this part nothing (points). */
const SHORT = 8;
/** An underline ends about where its text does: no further off than this (in heights of the text). */
const UNDERLINE = 0.6;

/** By where they stand, a point at a time: a plan has tens of thousands of them. */
class Shelf {
  readonly #rules = new Map<number, Rule[]>();

  add(rule: Rule): void {
    const key = Math.floor(rule.at);
    const list = this.#rules.get(key);
    if (list) list.push(rule);
    else this.#rules.set(key, [rule]);
  }

  /** Whether one that stands between the two places is as asked for. */
  some(low: number, high: number, test: (rule: Rule) => boolean): boolean {
    for (let key = Math.floor(low); key <= Math.floor(high); key++) {
      for (const rule of this.#rules.get(key) ?? []) if (rule.at > low && rule.at < high && test(rule)) return true;
    }
    return false;
  }
}

/** The level and plumb lines of a sheet, no further off than `straight` from end to end. */
export function rulesOf(strokes: readonly VisibleStroke[], straight: number): Rules {
  const level = new Shelf();
  const plumb = new Shelf();
  for (const { kind, pts } of strokes) {
    if (kind !== 'line') continue;
    const [x0, y0, x1, y1] = pts as [number, number, number, number];
    const [dx, dy] = [Math.abs(x1 - x0), Math.abs(y1 - y0)];
    if (dy <= straight && dx >= SHORT) level.add({ at: (y0 + y1) / 2, from: Math.min(x0, x1), to: Math.max(x0, x1) });
    else if (dx <= straight && dy >= SHORT) plumb.add({ at: (x0 + x1) / 2, from: Math.min(y0, y1), to: Math.max(y0, y1) });
  }
  // A text that reads down or up the page has its lines side by side, and one
  // that is upside down counts from the other end (see `lieOf`).
  const seek = (shelf: Shelf, low: number, high: number, wayAt: 1 | -1, wayAlong: 1 | -1, test: (rule: Rule) => boolean) =>
    shelf.some(
      wayAt > 0 ? low : -high,
      wayAt > 0 ? high : -low,
      ({ at, from, to }) => test({ at: at * wayAt, from: wayAlong > 0 ? from : -to, to: wayAlong > 0 ? to : -from }),
    );
  return {
    under(one, next) {
      const [low, high] = [one.across - one.thick / 2, next.across - next.thick / 2];
      if (low >= high) return false;
      const over = ({ from, to }: Rule, lie: Lie) => from <= lie.start && to >= lie.end;
      const off = UNDERLINE * one.thick;
      const parts = (rule: Rule) =>
        (over(rule, one) || over(rule, next)) && !(Math.abs(rule.from - one.start) <= off && Math.abs(rule.to - one.end) <= off);
      // Where the lines of text follow one another: down (0), leftwards (1), up (2), rightwards (3).
      const wayAt = one.turn === 0 || one.turn === 3 ? 1 : -1;
      const wayAlong = one.turn < 2 ? 1 : -1;
      return seek(one.turn % 2 === 0 ? level : plumb, low, high, wayAt, wayAlong, parts);
    },
    beside(one, next) {
      const reach = 0.2 * one.thick;
      const [low, high] = [one.end - reach, next.start + reach];
      if (low >= high) return false;
      const [top, bottom] = [one.across - one.thick + reach, one.across - reach];
      const wayAt = one.turn < 2 ? 1 : -1;
      const wayAlong = one.turn === 0 || one.turn === 3 ? 1 : -1;
      return seek(one.turn % 2 === 0 ? plumb : level, low, high, wayAt, wayAlong, ({ from, to }) => from <= top && to >= bottom);
    },
  };
}
