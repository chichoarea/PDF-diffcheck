import type { Point, Rect } from '../geometry';
import type { MarkParams } from '../params';
import { Grid, flattenCubic } from '../planar';
import { strokeBounds, type StrokeEntity } from '../strokes';

// The same shape, found again on a sheet: a mark of a drawing is drawn at one
// size wherever it stands, and at another beside the words that say what it
// is. Two drawings of it are not the same line for line: a circle is drawn in
// forty short ones, and each of them ends on the nearest dot of the plotter.
// So it is points along its lines that are compared, and where they lie.

export interface Shape {
  lines: readonly StrokeEntity[];
  box: Rect;
}

export function boundsOf(lines: readonly { pts: readonly number[] }[]): Rect {
  let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const line of lines) {
    const { x, y, width, height } = strokeBounds(line);
    [x0, y0, x1, y1] = [Math.min(x0, x), Math.min(y0, y), Math.max(x1, x + width), Math.max(y1, y + height)];
  }
  return { x: x0, y: y0, width: x1 - x0, height: y1 - y0 };
}

export const shapeOf = (lines: readonly StrokeEntity[]): Shape => ({ lines, box: boundsOf(lines) });

/** The longer side of a box. */
export const sizeOf = ({ width, height }: Rect) => Math.max(width, height);

export const middleOf = ({ x, y, width, height }: Rect): Point => ({ x: x + width / 2, y: y + height / 2 });

export const overlap = (a: Rect, b: Rect) => a.x <= b.x + b.width && a.x + a.width >= b.x && a.y <= b.y + b.height && a.y + a.height >= b.y;

export const grown = ({ x, y, width, height }: Rect, by: number): Rect => ({ x: x - by, y: y - by, width: width + 2 * by, height: height + 2 * by });

/** So far off a point of a mark drawn in this box may lie: in a long and low one no further than in one half as long. */
export const slackOf = ({ width, height }: Rect, params: MarkParams) => Math.max(params.off, params.offShare * Math.min(Math.max(width, height), 2 * Math.min(width, height)));

const reachOf = (pts: readonly number[]) => Math.hypot(pts.at(-2)! - pts[0]!, pts.at(-1)! - pts[1]!);

/** How long some lines are, one after another. */
export const lengthOf = (lines: readonly (readonly number[])[]): number =>
  lines.reduce((sum, pts) => {
    const points = piecesOf(pts);
    return points.slice(1).reduce((all, to, n) => all + Math.hypot(to.x - points[n]!.x, to.y - points[n]!.y), sum);
  }, 0);

const CELL = 8;

/** The lines of a sheet, by what they pass through. */
export interface LineIndex {
  lines: readonly StrokeEntity[];
  /** Those whose bounds touch a box. */
  touching(box: Rect): StrokeEntity[];
  /** The bends drawn in short straight lines, each by the box round it. */
  bends(): readonly Bend[];
}

/** A ring or an arc as a plotter writes it: straight lines, each a little further round than the one before. */
export interface Bend {
  box: Rect;
  width: number;
}

/** So many lines make a bend, no one of them so long for its size, no one turned so far from the one before (a corner is; on the dots of a plotter two short lines may be 45° apart) or so much longer. */
const [BEND_LINES, BEND_PIECE, BEND_TURN, BEND_LONGER] = [8, 0.4, Math.PI / 3, 3];

function bendsOf(lines: readonly StrokeEntity[]): Bend[] {
  const straight = lines.filter(({ kind, dashes }) => kind === 'line' && dashes === undefined);
  const long = straight.map(({ pts }) => reachOf(pts));
  // The ends of each line: 2n where it begins and 2n + 1 where it ends; and which way it goes from there.
  const at = (end: number) => ({ x: straight[end >> 1]!.pts[end % 2 === 0 ? 0 : 2]!, y: straight[end >> 1]!.pts[end % 2 === 0 ? 1 : 3]! });
  const away = (end: number) => {
    const [from, to] = [at(end), at(end ^ 1)];
    return Math.atan2(to.y - from.y, to.x - from.x);
  };
  const keyOf = ({ x, y }: Point) => `${Math.round(x * 20)},${Math.round(y * 20)}`;
  const meeting = new Map<string, number[]>();
  for (let end = 0; end < 2 * straight.length; end++) {
    if (long[end >> 1]! === 0) continue;
    const key = keyOf(at(end));
    const list = meeting.get(key);
    if (list) list.push(end);
    else meeting.set(key, [end]);
  }
  const parent = straight.map((_, n) => n);
  const find = (n: number): number => {
    while (parent[n] !== n) n = parent[n] = parent[parent[n]!]!;
    return n;
  };
  const onFrom = (end: number, others: readonly number[]) => {
    let best = { turn: BEND_TURN, end: -1 };
    for (const other of others) {
      const [a, b] = [end >> 1, other >> 1];
      if (a === b || Math.abs(straight[a]!.width - straight[b]!.width) > 0.05 || Math.max(long[a]!, long[b]!) > BEND_LONGER * Math.min(long[a]!, long[b]!)) continue;
      const turn = Math.abs(((away(end) - away(other)) % (2 * Math.PI) + 3 * Math.PI) % (2 * Math.PI) - Math.PI);
      const off = Math.PI - turn;
      if (off < best.turn) best = { turn: off, end: other };
    }
    return best.end;
  };
  for (const ends of meeting.values()) {
    if (ends.length < 2 || ends.length > 12) continue;
    for (const end of ends) {
      const other = onFrom(end, ends);
      if (other > end && onFrom(other, ends) === end) parent[find(end >> 1)] = find(other >> 1);
    }
  }
  const members = new Map<number, StrokeEntity[]>();
  straight.forEach((line, n) => {
    const list = members.get(find(n));
    if (list) list.push(line);
    else members.set(find(n), [line]);
  });
  return [...members.values()].filter((list) => list.length >= BEND_LINES).flatMap((list) => {
    const box = boundsOf(list);
    return Math.max(...list.map(({ pts }) => reachOf(pts))) <= BEND_PIECE * sizeOf(box) ? [{ box, width: list[0]!.width }] : [];
  });
}

export function indexLines(lines: readonly StrokeEntity[]): LineIndex {
  const bodies = new Grid<{ line: StrokeEntity; box: Rect }>(4 * CELL);
  for (const line of lines) {
    const { pts } = line;
    const one = { line, box: strokeBounds(line) };
    if (line.kind === 'line') bodies.insertSegment(pts[0]!, pts[1]!, pts[2]!, pts[3]!, 0, one);
    else bodies.insert(one.box, one);
  }
  let bends: Bend[] | null = null;
  return { lines, touching: (box) => bodies.query(box).flatMap((one) => (overlap(one.box, box) ? one.line : [])), bends: () => (bends ??= bendsOf(lines)) };
}

const FLAT = 0.1;
/** The pieces of a curve, once they were asked for: one line is held against many a mark. */
const flattened = new WeakMap<readonly number[], Point[]>();
/** A line as the straight pieces it is made of. */
function piecesOf(pts: readonly number[]): readonly Point[] {
  if (pts.length !== 8) return [{ x: pts[0]!, y: pts[1]! }, { x: pts[2]!, y: pts[3]! }];
  let pieces = flattened.get(pts);
  if (!pieces) flattened.set(pts, (pieces = flattenCubic(pts, FLAT)));
  return pieces;
}

/** Points along a line, no further apart than `step`, with both of its ends. */
export function pointsAlong(pts: readonly number[], step: number): Point[] {
  const pieces = piecesOf(pts);
  const out = [pieces[0]!];
  pieces.slice(1).forEach((to, n) => {
    const from = pieces[n]!;
    const parts = Math.max(1, Math.ceil(Math.hypot(to.x - from.x, to.y - from.y) / step));
    for (let k = 1; k <= parts; k++) out.push({ x: from.x + ((to.x - from.x) * k) / parts, y: from.y + ((to.y - from.y) * k) / parts });
  });
  return out;
}

/** Whether a point lies on one of some lines, or no further off than `slack`. */
export function inkOf(lines: readonly (readonly number[])[], slack: number): (point: Point) => boolean {
  const pieces = lines.flatMap((pts) => {
    const points = piecesOf(pts);
    return points.slice(1).map((b, n) => {
      const a = points[n]!;
      return { a, dx: b.x - a.x, dy: b.y - a.y, left: Math.min(a.x, b.x) - slack, right: Math.max(a.x, b.x) + slack, top: Math.min(a.y, b.y) - slack, foot: Math.max(a.y, b.y) + slack };
    });
  });
  return ({ x, y }) =>
    pieces.some(({ a, dx, dy, left, right, top, foot }) => {
      if (x < left || x > right || y < top || y > foot) return false;
      const long = dx * dx + dy * dy;
      const share = long === 0 ? 0 : Math.min(1, Math.max(0, ((x - a.x) * dx + (y - a.y) * dy) / long));
      return Math.hypot(x - a.x - dx * share, y - a.y - dy * share) <= slack;
    });
}

/** Quarter turns with the clock: as it is, turned once, twice and three times; and from 4 on the same of it seen in a mirror, left for right. */
export type Turn = 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7;
export const TURNS: readonly Turn[] = [0, 1, 2, 3, 4, 5, 6, 7];
export const isMirrored = (turn: Turn) => turn >= 4;

/** The turn that takes back another. */
const back = (turn: Turn): Turn => (isMirrored(turn) ? turn : (((4 - turn) % 4) as Turn));

function turned(point: Point, turn: Turn): Point {
  const { x, y } = isMirrored(turn) ? { x: -point.x, y: point.y } : point;
  const quarters = turn % 4;
  return quarters === 0 ? { x, y } : quarters === 1 ? { x: -y, y: x } : quarters === 2 ? { x: -x, y: -y } : { x: y, y: -x };
}

/** How a shape lies in a box it is drawn in, turned so; null where it has not the form of the box. */
export function laidIn(shape: Shape, box: Rect, turn: Turn, params: MarkParams): { scale: number; put: (point: Point) => Point } | null {
  const [wide, high] = turn % 2 === 0 ? [shape.box.width, shape.box.height] : [shape.box.height, shape.box.width];
  const scale = sizeOf(box) / Math.max(wide, high);
  if (!(scale >= params.scale[0] && scale <= params.scale[1])) return null;
  const slack = 2 * slackOf(box, params);
  if (Math.abs(wide * scale - box.width) > slack || Math.abs(high * scale - box.height) > slack) return null;
  const [from, to] = [middleOf(shape.box), middleOf(box)];
  return {
    scale,
    put: (point) => {
      const { x, y } = turned({ x: point.x - from.x, y: point.y - from.y }, turn);
      return { x: to.x + scale * x, y: to.y + scale * y };
    },
  };
}

/** Points along a shape: enough to tell it from any other. */
const STEPS = 12;
interface Told {
  dashed: boolean;
  point: Point;
}
const told = new WeakMap<Shape, readonly Told[]>();
/** Those points; the ends and the middle of every line come first, as most of what is held against a shape has none there. */
function along(shape: Shape): readonly Told[] {
  let points = told.get(shape);
  if (!points) {
    const lines = shape.lines.map((line) => ({ dashed: line.dashes !== undefined, points: pointsAlong(line.pts, sizeOf(shape.box) / STEPS) }));
    const isFirst = (n: number, count: number) => n === 0 || n === count - 1 || n === count >> 1;
    const some = (first: boolean) => lines.flatMap(({ dashed, points: all }) => all.flatMap((point, n) => (isFirst(n, all.length) === first ? { dashed, point } : [])));
    told.set(shape, (points = [...some(true), ...some(false)]));
  }
  return points;
}

/** What is drawn through, and what in dashes. */
function inksOf(lines: readonly StrokeEntity[], slack: number): (dashed: boolean) => (point: Point) => boolean {
  const [through, dashes] = [false, true].map((dashed) => inkOf(lines.filter((line) => (line.dashes !== undefined) === dashed).map(({ pts }) => pts), slack)) as [(point: Point) => boolean, (point: Point) => boolean];
  return (dashed) => (dashed ? dashes : through);
}

/** All of a shape is drawn in a box, turned so, by some lines: dashed where it is, and through where it is not. Others may be drawn there, too. */
export function isDrawnIn(shape: Shape, box: Rect, turn: Turn, lines: readonly StrokeEntity[], params: MarkParams): boolean {
  const laid = laidIn(shape, box, turn, params);
  if (!laid) return false;
  const ink = inksOf(lines, slackOf(box, params));
  return along(shape).every(({ dashed, point }) => ink(dashed)(laid.put(point)));
}

/** The one shape is the other, at whatever size, turned so. */
export const sameShape = (a: Shape, b: Shape, params: MarkParams, turn: Turn = 0): boolean =>
  isDrawnIn(a, b.box, turn, b.lines, params) && isDrawnIn(b, a.box, back(turn), a.lines, params);

/** The index of some lines of a sheet, that finds all of its lines where it is asked for a place. */
export const onlyLines = (index: LineIndex, lines: readonly StrokeEntity[]): LineIndex => {
  let bends: Bend[] | null = null;
  return { lines, touching: index.touching, bends: () => (bends ??= bendsOf(lines)) };
};

/** Its longest line, a slanted one or a curve where it has any: there are fewer of those on a sheet. */
function firstOf({ lines }: Shape): StrokeEntity {
  const isSlanted = ({ kind, pts }: StrokeEntity) => kind === 'curve' || (Math.abs(pts[0]! - pts.at(-2)!) > 0.3 && Math.abs(pts[1]! - pts.at(-1)!) > 0.3);
  return [...lines].sort((a, b) => Number(isSlanted(b)) - Number(isSlanted(a)) || reachOf(b.pts) - reachOf(a.pts))[0]!;
}

export interface Drawn {
  box: Rect;
  scale: number;
  /** The width of the pen it is drawn with. */
  width: number;
}

export interface Wanted {
  /** No more than so many. */
  enough?: number;
  /** So many times as large as it is; at any size if left out. */
  scale?: number;
  /** From so many times as large as it is to so many: as far as the parameters let it if left out. */
  sizes?: readonly [least: number, most: number];
  /** As it is, and turned or in a mirror; only as it is if left out. */
  turns?: readonly Turn[];
  /** What is not wanted of what is drawn. */
  isLeftOut?: (box: Rect) => boolean;
  /** Where it is wanted at all: asked before anything is held against the lines there. */
  isAt?: (box: Rect) => boolean;
}

/**
 * Where a shape of a few lines is drawn on a sheet: its longest line, or the
 * largest bend in it, is looked for among those of the index, and then whether
 * the others are where they would be.
 */
export function drawnOn(shape: Shape, index: LineIndex, params: MarkParams, { enough = Infinity, scale, sizes = params.scale, turns = [0], isLeftOut = () => false, isAt = () => true }: Wanted = {}): Drawn[] {
  const middle = middleOf(shape.box);
  const found: Drawn[] = [];
  // The four parts of a ring all lead to the same box: it is looked at once.
  const seen = new Grid<Rect>(32);
  const [least, most] = [params.size[0] / 2, params.scale[1] * params.size[1]];
  const isSize = (size: number) => size >= sizes[0] && size <= sizes[1] && sizeOf(shape.box) * size >= least && sizeOf(shape.box) * size <= most;
  const slackAt = (size: number) => slackOf({ x: 0, y: 0, width: shape.box.width * size, height: shape.box.height * size }, params);
  /** Where a point of it is from its middle, drawn so large and turned so. */
  const from = (point: Point, size: number, turn: Turn) => {
    const { x, y } = turned({ x: point.x - middle.x, y: point.y - middle.y }, turn);
    return { x: x * size, y: y * size };
  };
  // A ring turned eight ways is asked for at one place: what is drawn there is read once.
  let last: { x: number; y: number; wide: number; high: number; ink: ReturnType<typeof inksOf> } | null = null;
  const inkIn = (box: Rect, slack: number) => {
    const { x, y, width: wide, height: high } = box;
    if (!last || Math.abs(last.x - x) > 1e-3 || Math.abs(last.y - y) > 1e-3 || Math.abs(last.wide - wide) > 1e-3 || Math.abs(last.high - high) > 1e-3) last = { x, y, wide, high, ink: inksOf(index.touching(grown(box, slack)), slack) };
    return last.ink;
  };
  /** Looks whether it is there round a point, and says whether that is enough. */
  const look = ({ x, y }: Point, size: number, turn: Turn, width: number): boolean => {
    const [wide, high] = turn % 2 === 0 ? [shape.box.width * size, shape.box.height * size] : [shape.box.height * size, shape.box.width * size];
    const box = { x: x - wide / 2, y: y - high / 2, width: wide, height: high };
    if (!isAt(box)) return false;
    const near = 2 * slackAt(size);
    if (seen.query(box).some((other) => Math.abs(other.x - box.x) <= near && Math.abs(other.y - box.y) <= near && Math.abs(other.width - wide) <= near)) return false;
    // With what lies a hair outside: its own sides do.
    const laid = laidIn(shape, box, turn, params);
    if (!laid) return false;
    const ink = inkIn(box, slackAt(size));
    if (!along(shape).every(({ dashed, point }) => ink(dashed)(laid.put(point))) || isLeftOut(box)) return false;
    seen.insert(box, box);
    found.push({ box, scale: size, width });
    return found.length >= enough;
  };

  // Drawn in short lines, none of them tells how large it is: the bend they make does.
  const bend = bendsOf(shape.lines).sort((a, b) => sizeOf(b.box) - sizeOf(a.box))[0];
  if (bend && sizeOf(bend.box) >= 0.4 * sizeOf(shape.box)) {
    for (const other of index.bends()) {
      const size = scale ?? sizeOf(other.box) / sizeOf(bend.box);
      if (!isSize(size) || Math.abs(sizeOf(other.box) - sizeOf(bend.box) * size) > slackAt(size)) continue;
      const [flat, tall] = [bend.box.width * size, bend.box.height * size];
      for (const turn of turns) {
        const [wide, high] = turn % 2 === 0 ? [flat, tall] : [tall, flat];
        if (Math.abs(other.box.width - wide) > 2 * slackAt(size) || Math.abs(other.box.height - high) > 2 * slackAt(size)) continue;
        const [to, off] = [middleOf(other.box), from(middleOf(bend.box), size, turn)];
        if (look({ x: to.x - off.x, y: to.y - off.y }, size, turn, other.width)) return found;
      }
    }
    return found;
  }

  const first = firstOf(shape);
  const own = reachOf(first.pts);
  const end = first.pts.length - 2;
  if (own === 0) return found;
  for (const line of index.lines) {
    if (line.kind !== first.kind) continue;
    const size = scale ?? reachOf(line.pts) / own;
    if (!isSize(size)) continue;
    const slack = slackAt(size);
    if (Math.abs(reachOf(line.pts) - own * size) > slack) continue;
    for (const turn of turns) {
      for (const [a, b] of [[0, end], [end, 0]] as const) {
        const [p, q] = [a, b].map((n) => from({ x: first.pts[n]!, y: first.pts[n + 1]! }, size, turn)) as [Point, Point];
        const [x, y] = [line.pts[0]! - p.x, line.pts[1]! - p.y];
        if (Math.hypot(x + q.x - line.pts.at(-2)!, y + q.y - line.pts.at(-1)!) > slack) continue;
        if (look({ x, y }, size, turn, line.width)) return found;
      }
    }
  }
  return found;
}
