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
}

export function indexLines(lines: readonly StrokeEntity[]): LineIndex {
  const bodies = new Grid<StrokeEntity>(4 * CELL);
  for (const line of lines) {
    const { pts } = line;
    if (line.kind === 'line') bodies.insertSegment(pts[0]!, pts[1]!, pts[2]!, pts[3]!, 0, line);
    else bodies.insert(strokeBounds(line), line);
  }
  return { lines, touching: (box) => bodies.query(box).filter((line) => overlap(strokeBounds(line), box)) };
}

const FLAT = 0.1;
/** A line as the straight pieces it is made of. */
const piecesOf = (pts: readonly number[]): Point[] => (pts.length === 8 ? flattenCubic(pts, FLAT) : [{ x: pts[0]!, y: pts[1]! }, { x: pts[2]!, y: pts[3]! }]);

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
    return points.slice(1).map((to, n) => [points[n]!, to] as const);
  });
  return ({ x, y }) =>
    pieces.some(([a, b]) => {
      const [dx, dy] = [b.x - a.x, b.y - a.y];
      const long = dx * dx + dy * dy;
      const share = long === 0 ? 0 : Math.min(1, Math.max(0, ((x - a.x) * dx + (y - a.y) * dy) / long));
      return Math.hypot(x - a.x - dx * share, y - a.y - dy * share) <= slack;
    });
}

/** Quarter turns: as it is, and turned once, twice and three times. */
export type Turn = 0 | 1 | 2 | 3;
export const TURNS: readonly Turn[] = [0, 1, 2, 3];

const turned = ({ x, y }: Point, turn: Turn): Point => (turn === 0 ? { x, y } : turn === 1 ? { x: -y, y: x } : turn === 2 ? { x: -x, y: -y } : { x: y, y: -x });

/** How a shape lies in a box it is drawn in, turned so; null where it has not the form of the box. */
export function laidIn(shape: Shape, box: Rect, turn: Turn, params: MarkParams): { scale: number; put: (point: Point) => Point } | null {
  const [wide, high] = turn % 2 === 0 ? [shape.box.width, shape.box.height] : [shape.box.height, shape.box.width];
  const scale = sizeOf(box) / Math.max(wide, high);
  if (!(scale >= 1 / params.scale && scale <= params.scale)) return null;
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
const along = (lines: readonly StrokeEntity[], size: number) => lines.map((line) => ({ dashed: line.dashes !== undefined, points: pointsAlong(line.pts, size / STEPS) }));

/** All of a shape is drawn in a box, turned so, by some lines: dashed where it is, and through where it is not. Others may be drawn there, too. */
export function isDrawnIn(shape: Shape, box: Rect, turn: Turn, lines: readonly StrokeEntity[], params: MarkParams): boolean {
  const laid = laidIn(shape, box, turn, params);
  if (!laid) return false;
  const slack = slackOf(box, params);
  const ink = [false, true].map((dashed) => inkOf(lines.filter((line) => (line.dashes !== undefined) === dashed).map(({ pts }) => pts), slack));
  return along(shape.lines, sizeOf(shape.box)).every(({ dashed, points }) => points.every((point) => ink[Number(dashed)]!(laid.put(point))));
}

/** The one shape is the other, at whatever size, turned so. */
export const sameShape = (a: Shape, b: Shape, params: MarkParams, turn: Turn = 0): boolean =>
  isDrawnIn(a, b.box, turn, b.lines, params) && isDrawnIn(b, a.box, ((4 - turn) % 4) as Turn, a.lines, params);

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

/**
 * Where a shape of a few lines is drawn on a sheet, no more than `enough`
 * times: its longest line is looked for, and then whether the others are where
 * they would be. `scale`: so many times as large as it is, in any quarter turn;
 * without it at any size, but not turned.
 */
export function drawnOn(shape: Shape, index: LineIndex, params: MarkParams, enough: number, scale: number | null = null, isLeftOut: (box: Rect) => boolean = () => false): Drawn[] {
  const first = firstOf(shape);
  const own = reachOf(first.pts);
  const middle = middleOf(shape.box);
  const last = first.pts.length - 2;
  const found: Drawn[] = [];
  if (own === 0) return found;
  for (const line of index.lines) {
    if (line.kind !== first.kind) continue;
    const size = scale ?? reachOf(line.pts) / own;
    if (size < 1 / params.scale || size > params.scale) continue;
    const slack = slackOf({ x: 0, y: 0, width: shape.box.width * size, height: shape.box.height * size }, params);
    if (Math.abs(reachOf(line.pts) - own * size) > slack) continue;
    for (const turn of scale === null ? [0 as const] : TURNS) {
      const put = (n: number) => turned({ x: (first.pts[n]! - middle.x) * size, y: (first.pts[n + 1]! - middle.y) * size }, turn);
      for (const [a, b] of [[0, last], [last, 0]] as const) {
        const [from, to] = [put(a), put(b)];
        const [x, y] = [line.pts[0]! - from.x, line.pts[1]! - from.y];
        if (Math.hypot(x + to.x - line.pts.at(-2)!, y + to.y - line.pts.at(-1)!) > slack) continue;
        const [wide, high] = turn % 2 === 0 ? [shape.box.width * size, shape.box.height * size] : [shape.box.height * size, shape.box.width * size];
        const box = { x: x - wide / 2, y: y - high / 2, width: wide, height: high };
        if (found.some(({ box: other }) => Math.abs(other.x - box.x) <= 2 * slack && Math.abs(other.y - box.y) <= 2 * slack)) continue;
        if (isLeftOut(box) || !isDrawnIn(shape, box, turn, index.touching(box), params)) continue;
        found.push({ box, scale: size, width: line.width });
        if (found.length >= enough) return found;
      }
    }
  }
  return found;
}
