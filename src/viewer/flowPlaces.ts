import type { PageSpan, PageStretch, SharedStretch } from '../core/report';
import type { Side } from './markers';
import { heightOf, offTop, onPaper, pageOf, pagesIn, type Strip } from './strip';
import type { PagePlace } from './viewMath';

// The place in one file of what is on screen of the other. Pure: from what
// the Report says both files share (see core/flow/places.ts).

/** What of a file is on screen. */
export interface Reading {
  /** The page of the line in the middle. */
  page: number;
  /**
   * What is in sight, in points from the top of that page. Where the pages
   * follow one another it may begin before the page, and go on after it.
   */
  from: number;
  to: number;
  /** Pixels per point of the page. */
  scale: number;
  /** The line at the middle of what is in sight. */
  place: PagePlace;
}

/** A page of a file, and how it stands in the pane. */
export interface FlowPlace {
  page: number;
  place: PagePlace;
  /** The page named as the one shown, where several are in sight (see pageInView): it is again on coming back. */
  named?: number;
  /** All of the page was in sight: as much of it is again as there is room for, from its top. */
  whole?: boolean;
}

/** The pages of both files, each one under the other: also where they are read page by page. */
export type Strips = Record<Side, Strip>;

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

/** How far a height is from a part of the page or the strip. */
const distance = ({ from, to }: { from: number; to: number }, y: number) => Math.max(from - y, y - to, 0);

/** A stretch, by where it is in the strip of each file. */
interface Laid {
  here: { page: number; from: number; to: number };
  there: { page: number; from: number; to: number };
}

/**
 * Between two stretches, which are `more` further apart in the other file: how
 * much of that is made up for `past` the first of them, of a `gap` of so much,
 * with `sight` of it on screen. While one of the two is in sight and the other
 * is not, the text there is level; it comes level with the other one where
 * both are, or neither is. For that there is at least as much of the way as
 * there is to make up for: the other file is never put back.
 */
function madeUp(past: number, gap: number, more: number, sight: number): number {
  const over = Math.min(gap, Math.max(Math.abs(sight - gap), Math.abs(more)));
  return over > 0 ? clamp((past - (gap - over) / 2) / over, 0, 1) : past < gap / 2 ? 0 : 1;
}

/**
 * The place in the other file of what is on screen in one (`from`): the line
 * in the middle of the screen, at the same height of it and as large. Between
 * two stretches it comes from beside the one to beside the other (see madeUp):
 * scrolled past text the other file has not, that one waits; past where it has
 * more, it goes faster; and it is never put back. The foot of a page and the
 * head of the next one are between two stretches as well. Null where nothing
 * is known of the text, as before the files are compared.
 *
 * `now`: where the other file is, for it to go along: of two columns side by
 * side, which rarely have the same height of the other file beside them, it
 * stays with the one it has.
 */
export function besideText(
  pages: StretchPages,
  from: Side,
  reading: Reading,
  strips: Strips,
  now?: { page: number; y: number },
): FlowPlace | null {
  const to = OTHER[from];
  const [here, there] = [strips[from], strips[to]];
  /** A height of the strip of the other file. */
  const at = (height: number): FlowPlace => {
    const { page, y } = onPaper(there, height);
    return { page, place: { ...reading.place, y } };
  };
  /** A height on a page of it, no further than the page goes. */
  const down = (page: number, y: number): FlowPlace => {
    const on = pageOf(there, clamp(page, 0, there.pages.length - 1))!;
    return { page: on.page, place: { ...reading.place, y: clamp(y, 0, on.size.height) } };
  };
  /** The same, given a height of the strip. */
  const atPage = (page: number, height: number) => down(page, offTop(pageOf(there, page)!, height));

  if (!pages[from].has(reading.page)) return betweenPages();
  const y = heightOf(here, reading.page, reading.place.y);
  const [top, foot] = [heightOf(here, reading.page, reading.from), heightOf(here, reading.page, reading.to)];

  // The text of the pages in sight, and of the one before and after them:
  // that is what the text at the foot of a page goes on to.
  const inSight = pagesIn(here, top, foot);
  const [first, last] = [inSight[0]?.page ?? reading.page, inSight.at(-1)?.page ?? reading.page];
  const laid: Laid[] = [];
  for (let page = first - 1; page <= last + 1; page++) {
    for (const stretch of pages[from].get(page) ?? []) {
      const lay = (strip: Strip, part: PageStretch) => ({ page: part.page, from: heightOf(strip, part.page, part.from), to: heightOf(strip, part.page, part.to) });
      laid.push({ here: lay(here, stretch[from]), there: lay(there, stretch[to]) });
    }
  }

  // Where most of what is in sight is, or of the page where nothing is. A
  // sentence that moved to the other end of the file is no reason to go there
  // while all around it stayed.
  const pageOfMost = (parts: readonly { page: number; share: number }[]): number | undefined => {
    const shares = new Map<number, number>();
    for (const { page, share } of parts) if (share > 0) shares.set(page, (shares.get(page) ?? 0) + share);
    return [...shares].sort((a, b) => b[1] - a[1])[0]?.[0];
  };
  const onPage = laid.filter((part) => part.here.page === reading.page);
  const most =
    pageOfMost(laid.map((part) => ({ page: part.there.page, share: Math.min(part.here.to, foot) - Math.max(part.here.from, top) }))) ??
    pageOfMost(onPage.map((part) => ({ page: part.there.page, share: part.here.to - part.here.from }))) ??
    onPage[0]!.there.page;
  const near = laid.filter((part) => Math.abs(part.there.page - most) <= 1);

  // A column at a time: the text goes on down the page in both files, and from
  // the foot of the last column to the head of the next page.
  const columns: Laid[][] = [];
  for (const part of near) {
    const above = columns.at(-1)?.at(-1);
    const goesOn =
      above &&
      part.here.page - above.here.page <= 1 &&
      part.here.from >= above.here.to - LAP &&
      (part.there.page !== above.there.page || part.there.from >= above.there.to - LAP);
    if (goesOn) columns.at(-1)!.push(part);
    else columns.push([part]);
  }
  const places = columns.map((column) => ({ off: distance({ from: column[0]!.here.from, to: column.at(-1)!.here.to }, y), place: alongColumn(column) }));
  const least = Math.min(...places.map(({ off }) => off));
  const level = places.filter(({ off }) => off === least).map(({ place }) => place);
  if (!now) return level[0]!;
  const stands = heightOf(there, now.page, now.y);
  const away = ({ page, place }: FlowPlace) => Math.abs(heightOf(there, page, place.y) - stands);
  return level.reduce((best, place) => (away(place) < away(best) ? place : best));

  function alongColumn(column: readonly Laid[]): FlowPlace {
    const within = column.find((part) => y >= part.here.from && y <= part.here.to);
    if (within) {
      const [a, b] = [within.here, within.there];
      return atPage(b.page, a.to > a.from ? b.from + ((y - a.from) * (b.to - b.from)) / (a.to - a.from) : b.from);
    }
    const above = column.findLast((part) => part.here.to < y);
    const below = column.find((part) => part.here.from > y);
    if (above && below && below.there.from >= above.there.to - LAP) {
      const [past, gap] = [y - above.here.to, below.here.from - above.here.to];
      const more = below.there.from - above.there.to - gap;
      return at(above.there.to + past + more * madeUp(past, gap, more, foot - top));
    }
    // Past the end of it, or before it: on as far as nothing else comes there.
    const others = near.map((part) => part.there);
    if (above && !(below && below.here.from - y < y - above.here.to)) {
      const { page, to: end } = above.there;
      return atPage(page, Math.min(end + y - above.here.to, ...others.filter((other) => other.from >= end).map((other) => other.from)));
    }
    const { page, from: start } = below!.there;
    return atPage(page, Math.max(start - (below!.here.from - y), ...others.filter((other) => other.to <= start).map((other) => other.to)));
  }

  /** A page that has nothing in common with the other file: a picture, a page put in. */
  function betweenPages(): FlowPlace | null {
    const has = [...pages[from].keys()];
    const previous = Math.max(...has.filter((page) => page < reading.page));
    const next = Math.min(...has.filter((page) => page > reading.page));
    /** The last text of the page before, the first of the page after. */
    const above = pages[from].get(previous)?.reduce((a, b) => (b[from].to > a[from].to ? b : a));
    const below = pages[from].get(next)?.reduce((a, b) => (b[from].from < a[from].from ? b : a));
    if (above && below && below[to].page - above[to].page !== next - previous) return down(above[to].page, above[to].to);
    if (above) return down(above[to].page + reading.page - previous, reading.place.y);
    if (below) return down(below[to].page - (next - reading.page), reading.place.y);
    return null;
  }
}

/**
 * As `there`, the place in the other file; but where one file is at its very
 * beginning, or its end, and the other one nearly so, both are: a few lines
 * more over the text they share are no reason to leave the title cut off.
 * Scrolled away from there, the text comes level again little by little.
 */
export function atEnds(there: FlowPlace, from: Side, reading: Reading, strips: Strips): FlowPlace {
  const [here, other] = [strips[from], strips[OTHER[from]]];
  const { page, place, scale } = reading;
  const on = pageOf(here, page)!;
  /** Drawn to where the end of its page, at `end`, is level with that of this file, at `own`, which was scrolled away from by `gone` points. */
  const drawnTo = (at: FlowPlace, own: number, end: number, gone: number): FlowPlace => {
    const apart = Math.abs(place.y - own - (there.place.y - end));
    const by = apart > (reading.to - reading.from) / 2 ? 0 : gone <= 0 ? 1 : Math.max(0, 1 - gone / (LEVEL_AGAIN * apart));
    const mix = (a: number, b: number) => a + (b - a) * by;
    return { page: at.page, place: { ...at.place, y: mix(at.place.y, end), down: mix(at.place.down, place.down + (own - place.y) * scale) } };
  };
  let at = there;
  const [first, last, lastThere] = [here.pages[0]!, here.pages.at(-1)!, other.pages.at(-1)!];
  // In points from the top of the page read, as all of the reading is.
  const [start, end] = [offTop(on, first.rect.y), offTop(on, last.rect.y + last.rect.height)];
  const seesLast = page === last.page || reading.to > offTop(on, last.rect.y);
  const seesFirst = page === first.page || reading.from < offTop(on, first.rect.y + first.rect.height);
  if (seesLast && there.page === lastThere.page) at = drawnTo(at, end, lastThere.size.height, end - reading.to);
  return seesFirst && there.page === 0 ? drawnTo(at, start, 0, reading.from - start) : at;
}

/** Within how many times the way the two are apart. */
const LEVEL_AGAIN = 3;

/**
 * What is in sight of one page of several, as if it were there alone. Where
 * the middle of the screen is on another page, it goes by the edge next to it.
 */
export function ofPage(strip: Strip, reading: Reading, page: number): Reading {
  const [read, on] = [pageOf(strip, reading.page)!, pageOf(strip, page)!];
  const own = (y: number) => clamp(offTop(on, heightOf(strip, reading.page, y)), 0, on.size.height);
  /** Pixels per point of the strip. */
  const scale = reading.scale / read.frame.scale;
  const { place } = reading;
  const y = own(place.y);
  return {
    page,
    from: own(reading.from),
    to: own(reading.to),
    scale: scale * on.frame.scale,
    place: { ...place, y, down: place.down + (heightOf(strip, page, y) - heightOf(strip, reading.page, place.y)) * scale },
  };
}

/**
 * Where a file is, by a line of text that is in sight, where the middle of
 * the screen has none: shown larger, a page with text at its top alone would
 * else come up empty.
 */
export function onText(pages: StretchPages, side: Side, reading: Reading, strip: Strip): FlowPlace {
  const { page, from, to, place, scale } = reading;
  const on = pageOf(strip, page)!;
  const seen = pagesIn(strip, heightOf(strip, page, from), heightOf(strip, page, to))
    .flatMap((other) => pages[side].get(other.page) ?? [])
    .map((stretch) => stretch[side])
    .map((part) => ({ from: offTop(on, heightOf(strip, part.page, part.from)), to: offTop(on, heightOf(strip, part.page, part.to)) }))
    .filter((part) => part.to > from && part.from < to);
  if (seen.length === 0) return { page, place };
  const nearest = seen.reduce((best, part) => (distance(part, place.y) < distance(best, place.y) ? part : best));
  const y = clamp(place.y, Math.max(nearest.from, from), Math.min(nearest.to, to));
  const there = onPaper(strip, heightOf(strip, page, y));
  return { page: there.page, place: { ...place, y: there.y, down: place.down + (y - place.y) * scale } };
}

/** Where what is on screen begins: a page, and a height on it. */
export const topInSight = (strip: Strip, { page, from }: Pick<Reading, 'page' | 'from'>): { page: number; y: number } =>
  onPaper(strip, heightOf(strip, page, from));

/** How far down from the top of the page read a place on any page is: its middle, and where it begins. */
function fromTop(strip: Strip, reading: Reading, { page, box }: PageSpan): { top: number; middle: number } {
  const on = pageOf(strip, reading.page)!;
  const at = (y: number) => offTop(on, heightOf(strip, page, y));
  return { top: at(box.y), middle: at(box.y + box.height / 2) };
}

const holds = ({ from, to }: Reading, y: number) => y >= from && y <= to;

/** Whether a place on a page is on screen. */
export const isInSight = (strip: Strip, reading: Reading, span: PageSpan): boolean => holds(reading, fromTop(strip, reading, span).middle);

/** A place on a page, `top` points down the page that is read. */
const standing = ({ place, scale }: Reading, { page, box }: PageSpan, top: number): FlowPlace => ({
  page,
  place: { ...place, y: box.y, down: place.down + (top - place.y) * scale },
});

/**
 * The place in the other file of an item (where it is in each file, see
 * flowFocus), at the height it has on screen; null where it is not in sight,
 * or one of the files has no place for it.
 */
export function besideItem(item: Record<Side, PageSpan | null>, from: Side, reading: Reading, strips: Strips): FlowPlace | null {
  const here = item[from];
  const there = item[OTHER[from]];
  if (!here || !there) return null;
  const { top, middle } = fromTop(strips[from], reading, here);
  return holds(reading, middle) ? standing(reading, there, top) : null;
}

/**
 * Where a file goes on that is shown in another way: larger, smaller, or one
 * page at a time from now on (`alone`). At the item selected, as long as it is
 * in sight (`item`: where it is). Else on the page named over it, where all of
 * that is in sight, or it is to be there alone. Else at the text in the middle
 * of the screen. The page named goes on being it while any of it is there.
 */
export function goesOn(
  pages: StretchPages | null,
  side: Side,
  reading: Reading,
  strip: Strip,
  { item, named, alone }: { item: PageSpan | null; named: number; alone: boolean },
): FlowPlace {
  if (item) {
    const { top, middle } = fromTop(strip, reading, item);
    if (holds(reading, middle)) return { ...standing(reading, item, top), named };
  }
  const own = ofPage(strip, reading, named);
  // A height worked out in the strip is off by next to nothing.
  const whole = own.from < 1 && own.to > pageOf(strip, named)!.size.height - 1;
  const by = whole || alone ? own : reading;
  return { ...(pages ? onText(pages, side, by, strip) : { page: by.page, place: by.place }), named, whole };
}
