import type { PaintContext, RawText } from '../core/engine';
import { boundsOfPoints, type Point } from '../core/geometry';

// Turns one pdf.js text item into engine-neutral page coordinates.
// Pure arithmetic, so it is tested without pdf.js.

/** The parts of a pdf.js TextItem that are used. */
export interface PdfjsTextItem {
  str: string;
  /** Text space → PDF user space: [a, b, c, d, e, f]. */
  transform: number[];
  /** Advance along the baseline, in user space units. */
  width: number;
  /** Font size, in user space units. */
  height: number;
  fontName: string;
}

export interface PdfjsTextStyle {
  ascent: number;
  descent: number;
  vertical: boolean;
}

type Matrix = readonly number[];

/** Where a run is; how it was painted is found separately. */
export type TextGeometry = Omit<RawText, keyof PaintContext | 'invisible'>;

const apply = (m: Matrix, p: Point): Point => ({
  x: m[0]! * p.x + m[2]! * p.y + m[4]!,
  y: m[1]! * p.x + m[3]! * p.y + m[5]!,
});

/** Applies only the linear part: for directions and lengths. */
const applyVector = (m: Matrix, v: Point): Point => ({
  x: m[0]! * v.x + m[2]! * v.y,
  y: m[1]! * v.x + m[3]! * v.y,
});

const unit = (x: number, y: number): Point | null => {
  const length = Math.hypot(x, y);
  return length > 1e-9 ? { x: x / length, y: y / length } : null;
};

/**
 * @param viewport pdf.js's PageViewport.transform at scale 1: user space →
 *   page coordinates with the origin top-left (it carries /Rotate and
 *   /UserUnit).
 */
export function toRawText(
  item: PdfjsTextItem,
  style: PdfjsTextStyle | undefined,
  viewport: Matrix,
): TextGeometry {
  const [a, b, c, d, e, f] = item.transform as [number, number, number, number, number, number];
  const along = unit(a, b) ?? { x: 1, y: 0 };
  const up = unit(c, d) ?? { x: -along.y, y: along.x };
  const origin = { x: e, y: f };
  const ascent = Number.isFinite(style?.ascent) && style!.ascent !== 0 ? style!.ascent : 0.8;
  const descent = Number.isFinite(style?.descent) ? style!.descent : -0.2;

  const at = (s: number, t: number): Point => ({
    x: origin.x + along.x * s + up.x * t,
    y: origin.y + along.y * s + up.y * t,
  });
  // Horizontal writing: the run extends along the baseline, between descent
  // and ascent. Vertical writing: it runs downwards, centred on the origin.
  const corners = style?.vertical
    ? [
        at(-item.height / 2, 0),
        at(item.height / 2, 0),
        at(-item.height / 2, -item.width),
        at(item.height / 2, -item.width),
      ]
    : [
        at(0, descent * item.height),
        at(item.width, descent * item.height),
        at(0, ascent * item.height),
        at(item.width, ascent * item.height),
      ];

  const start = apply(viewport, origin);
  const direction = applyVector(viewport, along);
  const upOnPage = applyVector(viewport, up);
  return {
    str: item.str,
    x: start.x,
    y: start.y,
    bbox: boundsOfPoints(corners.map((p) => apply(viewport, p))),
    angle: (Math.atan2(direction.y, direction.x) * 180) / Math.PI,
    size: item.height * Math.hypot(upOnPage.x, upOnPage.y),
  };
}
