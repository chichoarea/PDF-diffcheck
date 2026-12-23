import { unionRect, type Point, type Rect } from './geometry';

/** Something that stands on a sheet: from where to where along its lines, and where its first one is across them. */
export interface Extent {
  /** Which way its lines run. */
  turn: number;
  start: number;
  end: number;
  top: number;
}

/** Two that share this much of the narrower one, along their lines, are over and under one another. */
const SHARED = 0.3;

const isOver = (a: Extent, b: Extent) =>
  a.turn === b.turn && a.top < b.top && Math.min(a.end, b.end) - Math.max(a.start, b.start) > SHARED * Math.min(a.end - a.start, b.end - b.start);

/**
 * In what order the parts of a sheet are read: a column from its top to its
 * bottom, then the one to the right of it; and what stands over several
 * columns before them.
 */
export function readingOrder(parts: readonly Extent[]): number[] {
  const left = new Set(parts.keys());
  const over = parts.map((part) => parts.reduce((count, other) => count + Number(isOver(other, part)), 0));
  const order: number[] = [];
  while (left.size > 0) {
    let first = -1;
    for (const n of left) {
      if (over[n]! > 0) continue;
      const [a, b] = [parts[n]!, parts[first]];
      if (!b || (a.turn - b.turn || a.start - b.start || a.top - b.top) < 0) first = n;
    }
    left.delete(first);
    order.push(first);
    for (const m of left) if (isOver(parts[first]!, parts[m]!)) over[m]!--;
  }
  return order;
}

const area = (box: Rect) => box.width * box.height;
const holds = (outer: Rect, inner: Rect) =>
  inner.x >= outer.x && inner.y >= outer.y && inner.x + inner.width <= outer.x + outer.width && inner.y + inner.height <= outer.y + outer.height;

/**
 * Part of a sheet, cut up as one reads it: what stands `down` it, one under
 * the other, or `across` it, side by side; or `woven`, where no straight cut
 * tells them apart. One note or table is not cut any further.
 */
interface Cut {
  box: Rect;
  way: 'down' | 'across' | 'woven';
  parts: Cut[];
}

/** Boxes in groups, one after the other, that a straight line can part without touching any. */
function split(boxes: readonly Rect[], way: 'x' | 'y'): Rect[][] {
  const size = way === 'x' ? 'width' : 'height';
  const groups: Rect[][] = [];
  let end = -Infinity;
  for (const box of [...boxes].sort((a, b) => a[way] - b[way])) {
    if (box[way] < end) groups.at(-1)!.push(box);
    else groups.push([box]);
    end = Math.max(end, box[way] + box[size]);
  }
  return groups;
}

/** Groups one after the other, those of them joined that belong together. */
function joined(groups: readonly Rect[][], together: (before: Rect[], after: Rect[]) => boolean): Rect[][] {
  const out: Rect[][] = [];
  for (const group of groups) {
    const last = out.at(-1);
    if (last && together(last, group)) last.push(...group);
    else out.push([...group]);
  }
  return out;
}

/** Whether some boxes and some further down are no further apart than `reach`. */
const isNear = (above: readonly Rect[], below: readonly Rect[], reach: number) =>
  Math.min(...below.map(({ y }) => y)) - Math.max(...above.map(({ y, height }) => y + height)) <= reach;

function cutUp(boxes: readonly Rect[], reach: number): Cut {
  const box = boxes.reduce(unionRect);
  const cut = (way: Cut['way'], groups: readonly Rect[][]): Cut => ({ box, way, parts: groups.map((group) => cutUp(group, reach)) });
  if (boxes.length === 1) return { box, way: 'down', parts: [] };
  // Rows close to one another that the same gap runs down through are columns.
  const rows = joined(split(boxes, 'y'), (above, below) => isNear(above, below, reach) && split([...above, ...below], 'x').length > 1);
  if (rows.length > 1) return cut('down', rows);
  const columns = split(boxes, 'x');
  if (columns.length > 1) return cut('across', columns);
  const extents = boxes.map(({ x, y, width }): Extent => ({ turn: 0, start: x, end: x + width, top: y }));
  return cut('woven', readingOrder(extents).map((n) => [boxes[n]!]));
}

/**
 * When in it something at (x, y) is read: which of its parts it is in, and so
 * on in that one; or between which of them. (2n + 1 is part n, 2n before it.)
 */
function placeIn({ way, parts }: Cut, at: Point, reach: number): number[] {
  if (parts.length === 0) return [];
  const { x, y } = at;
  const within = (n: number) => [2 * n + 1, ...placeIn(parts[n]!, at, reach)];
  const over = ({ box }: Cut) => x >= box.x && x <= box.x + box.width;
  if (way === 'across') {
    const next = parts.findIndex(({ box }) => x <= box.x + box.width);
    return next < 0 ? [2 * parts.length] : over(parts[next]!) ? within(next) : [2 * next];
  }
  const off = ({ box }: Cut) => Math.max(box.y - y, y - box.y - box.height, 0);
  if (way === 'woven') {
    const aside = ({ box }: Cut) => Math.max(box.x - x, x - box.x - box.width, 0);
    const away = parts.map((part) => Math.hypot(off(part), aside(part)));
    return within(away.indexOf(Math.min(...away)));
  }
  let next = parts.findIndex(({ box }) => y <= box.y + box.height);
  if (next < 0) next = parts.length;
  const beside = parts[next];
  if (beside && off(beside) === 0) return over(beside) ? within(next) : [x < beside.box.x ? 2 * next : 2 * next + 2];
  // Between two of them: of columns, a heading goes with the one it is over, and a line with the one it is under.
  const near = [next, next - 1].filter((n) => parts[n]?.way === 'across' && over(parts[n]) && off(parts[n]) <= reach);
  return near.length === 0 ? [2 * next] : within(near.length > 1 && off(parts[next - 1]!) < off(parts[next]!) ? next - 1 : near[0]!);
}

/** More parts than this on one sheet are no notes to be read: a guard, no more. */
const MANY = 1000;

/**
 * What is told of a sheet, in the order one reads it: from the top down; but
 * of notes and tables side by side one after the other, all there is of each.
 * `all`: where those are. What stands no further than `reach` over one, or
 * under it, goes with it: a heading, a line by itself.
 */
export function inReadingOrder<T extends { at: Rect }>(items: readonly T[], all: readonly Rect[], reach: number): T[] {
  // What stands in another one (a note in a table) is read with that.
  const boxes = all.length > MANY ? [] : all.filter((box) => !all.some((other) => area(other) > area(box) && holds(other, box)));
  // What is far from one another is no column: from the top down, whatever stands beside it.
  const parts = joined(split(boxes, 'y'), (above, below) => isNear(above, below, reach)).map((group) => cutUp(group, reach));
  const sheet: Cut = { box: { x: 0, y: 0, width: 0, height: 0 }, way: 'down', parts };
  const placed = items.map((item) => ({ item, at: item.at, place: placeIn(sheet, { x: item.at.x + item.at.width / 2, y: item.at.y }, reach) }));
  const before = (a: readonly number[], b: readonly number[]) => {
    for (let n = 0; n < Math.min(a.length, b.length); n++) if (a[n] !== b[n]) return a[n]! - b[n]!;
    return 0;
  };
  placed.sort((a, b) => before(a.place, b.place) || a.at.y - b.at.y || a.at.x - b.at.x);
  return placed.map(({ item }) => item);
}
