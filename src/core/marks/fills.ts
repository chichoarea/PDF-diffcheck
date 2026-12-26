import type { PageContent } from '../engine';
import { boundsOfPoints, containsPoint, type Rect } from '../geometry';
import type { MarkParams } from '../params';
import { labOf, sameColour } from '../colour';
import { Grid } from '../planar';
import { registerPoints, registerRect, type Registration } from '../registration';
import { strokeBounds } from '../strokes';
import type { Fill } from './legend';
import { grown, inkOf, overlap, pointsAlong, sizeOf } from './shape';

/** So light a colour is the paper: what is filled with it only hides what is under it. */
const PAPER = 97;

/** The small areas of a page that are filled with a colour: ● is not ○, and neither is a line. */
export function fillsOf({ paths }: Pick<PageContent, 'paths'>, params: MarkParams): Fill[] {
  const [least, most] = params.size;
  return paths.flatMap(({ fill, subpaths, layerOn }) => {
    if (!fill || !layerOn || fill.alpha === 0) return [];
    const { color } = fill;
    const lab = color === null ? null : labOf(color);
    if (lab && lab[0] > PAPER) return [];
    const box = boundsOfPoints(subpaths.flatMap((pieces) => pieces.flatMap((piece) => Array.from({ length: piece.length / 2 }, (_, n) => ({ x: piece[2 * n]!, y: piece[2 * n + 1]! })))));
    const [long, short] = [Math.max(box.width, box.height), Math.min(box.width, box.height)];
    // A thin one is a line (see visibility.ts), and a small one a dot.
    return long >= least / 2 && long <= most && short >= least / 4 ? [{ box, color: color ?? 'pattern', outline: subpaths.flat() }] : [];
  });
}

/** An area as it lies on the new sheet. */
export const layFill = (registration: Registration, fill: Fill): Fill => ({
  ...fill,
  box: registerRect(registration, fill.box),
  ...(fill.outline ? { outline: fill.outline.map((pts) => registerPoints(registration, pts)) } : {}),
});

const sameColourAs = (a: string, b: string) => a === b || (a !== 'pattern' && b !== 'pattern' && sameColour(a, b, 5));

/** Where an area is no further off than this, and as large, it is the same one (points). */
const SAME_PLACE = 0.5;

/** ● is not ■, however alike their boxes are. */
function sameOutline({ outline: a }: Fill, { outline: b }: Fill): boolean {
  if (!a || !b) return true;
  if (a.length === b.length && a.every((pts, n) => pts.length === b[n]!.length && pts.every((v, k) => Math.abs(v - b[n]![k]!) <= SAME_PLACE))) return true;
  const isOn = (from: NonNullable<Fill['outline']>, to: NonNullable<Fill['outline']>) => {
    const ink = inkOf(to, 1.5 * SAME_PLACE);
    return from.every((pts) => pointsAlong(pts, 1).every(ink));
  };
  return isOn(a, b) && isOn(b, a);
}

/** The filled areas that only one of two sheets has at their place, both as they lie on the new one. */
export function fillsChanged(older: readonly Fill[], newer: readonly Fill[]): { old: Fill[]; new: Fill[] } {
  const left = new Grid<Fill>(16);
  for (const fill of newer) left.insert(fill.box, fill);
  const kept = new Set<Fill>();
  const isSame = (a: Fill, b: Fill) => sameColourAs(a.color, b.color) && (['x', 'y', 'width', 'height'] as const).every((key) => Math.abs(a.box[key] - b.box[key]) <= SAME_PLACE) && sameOutline(a, b);
  const gone = older.filter((fill) => {
    const { x, y, width, height } = fill.box;
    const same = left.query({ x: x - SAME_PLACE, y: y - SAME_PLACE, width: width + 2 * SAME_PLACE, height: height + 2 * SAME_PLACE }).find((other) => !kept.has(other) && isSame(fill, other));
    if (same) kept.add(same);
    return !same;
  });
  return { old: gone, new: newer.filter((fill) => !kept.has(fill)) };
}

/** Those of some small areas that a line ends at or goes through: the head of an arrow, a dot on a wire. */
export function touchedBy(lines: readonly (readonly number[])[], areas: readonly Rect[], within: number): Rect[] {
  if (areas.length === 0) return [];
  return areas.filter((area) => {
    const wide = grown(area, within);
    return lines.some((pts) => overlap(strokeBounds({ pts }), wide) && pointsAlong(pts, Math.max(1, sizeOf(area) / 4)).some((point) => containsPoint(wide, point)));
  });
}
