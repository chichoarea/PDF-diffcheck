import type { PageSpan, PageStretch, SharedStretch } from '../core/report';
import type { Side } from './markers';
import type { PagePlace } from './viewMath';

// The place in one file of what is on screen of the other. Pure: from what
// the Report says both files share (see core/flow/places.ts).

/** What of a file is on screen. */
export interface Reading {
  page: number;
  /** The part of the page in sight, in points from its top. */
  from: number;
  to: number;
  /** Pixels per point. */
  scale: number;
  /** The line at the middle of that part. */
  place: PagePlace;
}

/** A page of a file, and how it stands in the pane. */
export interface FlowPlace {
  page: number;
  place: PagePlace;
}

/** The stretches both files share, by the page of each file they are on. */
export type StretchPages = Record<Side, ReadonlyMap<number, readonly SharedStretch[]>>;

/** Lines of one column may lap over by this much, in points. */
const LAP = 3;

const OTHER: Record<Side, Side> = { old: 'new', new: 'old' };

export function pagesOfStretches(stretches: readonly SharedStretch[]): StretchPages {
  const by = (side: Side) => {
    const pages = new Map<number, SharedStretch[]>();
    for (const stretch of stretches) {
      const { page } = stretch[side];
      const list = pages.get(page);
      if (list) list.push(stretch);
      else pages.set(page, [stretch]);
    }
    return pages;
  };
  return { old: by('old'), new: by('new') };
}

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

/** How far a height on a page is from a stretch of it. */
const distance = ({ from, to }: PageStretch, y: number) => Math.max(from - y, y - to, 0);

/**
 * The place in the other file of what is on screen in one (`from`): the line
 * in the middle of the screen, at the same height of it and as large. Between
 * two stretches, as far on the way from the one to the other: scrolled past
 * text the other file has not, that one waits; past where it has more, it goes
 * faster; and it is never put back. Null where nothing is known of the text,
 * as before the files are compared.
 *
 * `heights`: of the pages of both files, in points. `now`: where the other
 * file is, for it to go along: of two columns side by side, which rarely have
 * the same height of the other file beside them, it stays with the one it has.
 */
export function besideText(
  pages: StretchPages,
  from: Side,
  reading: Reading,
  heights: Record<Side, readonly number[]>,
  now?: { page: number; y: number },
): FlowPlace | null {
  const to = OTHER[from];
  const { y } = reading.place;
  const last = heights[to].length - 1;
  const at = (page: number, height: number): FlowPlace => {
    const on = clamp(page, 0, last);
    return { page: on, place: { ...reading.place, y: clamp(height, 0, heights[to][on]!) } };
  };

  const here = pages[from].get(reading.page);
  if (!here) return betweenPages();

  // Where most of what is in sight is. A sentence that moved to the other end
  // of the file is no reason to go there while all around it stayed.
  const seen = new Map<number, number>();
  for (const stretch of here) {
    const share = Math.min(stretch[from].to, reading.to) - Math.max(stretch[from].from, reading.from);
    if (share > 0) seen.set(stretch[to].page, (seen.get(stretch[to].page) ?? 0) + share);
  }
  const [most] = [...seen].sort((a, b) => b[1] - a[1]);
  const near = most ? here.filter((stretch) => Math.abs(stretch[to].page - most[0]) <= 1) : here;

  // A column at a time: the text goes on down the page in both files.
  const columns: SharedStretch[][] = [];
  for (const stretch of near) {
    const above = columns.at(-1)?.at(-1);
    const goesOn = above && stretch[from].from >= above[from].to - LAP && (stretch[to].page !== above[to].page || stretch[to].from >= above[to].to - LAP);
    if (goesOn) columns.at(-1)!.push(stretch);
    else columns.push([stretch]);
  }
  const places = columns.map((column) => ({ off: Math.max(column[0]![from].from - y, y - column.at(-1)![from].to, 0), place: alongColumn(column) }));
  const least = Math.min(...places.map(({ off }) => off));
  const level = places.filter(({ off }) => off === least).map(({ place }) => place);
  if (!now) return level[0]!;
  const away = ({ page, place }: FlowPlace) => Math.abs(page - now.page) * heights[to][page]! + Math.abs(place.y - now.y);
  return level.reduce((best, place) => (away(place) < away(best) ? place : best));

  function alongColumn(column: readonly SharedStretch[]): FlowPlace {
    const within = column.find((stretch) => y >= stretch[from].from && y <= stretch[from].to);
    if (within) {
      const [a, b] = [within[from], within[to]];
      return at(b.page, a.to > a.from ? b.from + ((y - a.from) * (b.to - b.from)) / (a.to - a.from) : b.from);
    }
    const above = column.findLast((stretch) => stretch[from].to < y);
    const below = column.find((stretch) => stretch[from].from > y);
    if (above && below && above[to].page === below[to].page) {
      const way = (y - above[from].to) / (below[from].from - above[from].to);
      return at(above[to].page, above[to].to + way * (below[to].from - above[to].to));
    }
    // Past the end of it, or before it: on as far as nothing else comes there.
    const others = (page: number) => near.map((stretch) => stretch[to]).filter((other) => other.page === page);
    if (above && !(below && below[from].from - y < y - above[from].to)) {
      const { page, to: end } = above[to];
      return at(page, Math.min(end + y - above[from].to, ...others(page).filter((other) => other.from >= end).map((other) => other.from)));
    }
    const { page, from: start } = below![to];
    return at(page, Math.max(start - (below![from].from - y), ...others(page).filter((other) => other.to <= start).map((other) => other.to)));
  }

  /** A page that has nothing in common with the other file: a picture, a page put in. */
  function betweenPages(): FlowPlace | null {
    const has = [...pages[from].keys()];
    const previous = Math.max(...has.filter((page) => page < reading.page));
    const next = Math.min(...has.filter((page) => page > reading.page));
    /** The last text of the page before, the first of the page after. */
    const above = pages[from].get(previous)?.reduce((a, b) => (b[from].to > a[from].to ? b : a));
    const below = pages[from].get(next)?.reduce((a, b) => (b[from].from < a[from].from ? b : a));
    if (above && below && below[to].page - above[to].page !== next - previous) return at(above[to].page, above[to].to);
    if (above) return at(above[to].page + reading.page - previous, y);
    if (below) return at(below[to].page - (next - reading.page), y);
    return null;
  }
}

/**
 * As `there`, the place in the other file; but where one file is at its very
 * beginning, or its end, and the other one nearly so, both are: a few lines
 * more over the text they share are no reason to leave the title cut off.
 * Scrolled away from there, the text comes level again little by little.
 */
export function atEnds(there: FlowPlace, from: Side, reading: Reading, heights: Record<Side, readonly number[]>): FlowPlace {
  const [here, other] = [heights[from], heights[OTHER[from]]];
  const { page, place, scale } = reading;
  /** Drawn to where the end of its page, at `end`, is level with that of this one, at `own`, which was scrolled away from by `gone` points. */
  const drawnTo = (at: FlowPlace, own: number, end: number, gone: number): FlowPlace => {
    const apart = Math.abs(place.y - own - (there.place.y - end));
    const by = apart > (reading.to - reading.from) / 2 ? 0 : gone <= 0 ? 1 : Math.max(0, 1 - gone / (LEVEL_AGAIN * apart));
    const mix = (a: number, b: number) => a + (b - a) * by;
    return { page: at.page, place: { ...at.place, y: mix(at.place.y, end), down: mix(at.place.down, place.down + (own - place.y) * scale) } };
  };
  let at = there;
  const [height, otherHeight] = [here[page]!, other[there.page]!];
  if (page === here.length - 1 && there.page === other.length - 1) at = drawnTo(at, height, otherHeight, height - reading.to);
  return page === 0 && there.page === 0 ? drawnTo(at, 0, 0, reading.from) : at;
}

/** Within how many times the way the two are apart. */
const LEVEL_AGAIN = 3;

/**
 * Where a file is, by a line of text that is in sight, where the middle of
 * the screen has none: shown larger, a page with text at its top alone would
 * else come up empty.
 */
export function onText(pages: StretchPages, side: Side, reading: Reading): FlowPlace {
  const { page, from, to, place, scale } = reading;
  const seen = (pages[side].get(page) ?? []).map((stretch) => stretch[side]).filter((part) => part.to > from && part.from < to);
  if (seen.length === 0) return { page, place };
  const nearest = seen.reduce((best, part) => (distance(part, place.y) < distance(best, place.y) ? part : best));
  const y = clamp(place.y, Math.max(nearest.from, from), Math.min(nearest.to, to));
  return { page, place: { ...place, y, down: place.down + (y - place.y) * scale } };
}

/**
 * The place in the other file of an item (where it is in each file, see
 * flowFocus), at the height it has on screen; null where it is not in sight,
 * or one of the files has no place for it.
 */
export function besideItem(item: Record<Side, PageSpan | null>, from: Side, reading: Reading): FlowPlace | null {
  const here = item[from];
  const there = item[OTHER[from]];
  if (!here || !there || here.page !== reading.page) return null;
  const middle = here.box.y + here.box.height / 2;
  if (middle < reading.from || middle > reading.to) return null;
  const { place, scale } = reading;
  return {
    page: there.page,
    place: { ...place, y: there.box.y, down: place.down + (here.box.y - place.y) * scale },
  };
}
