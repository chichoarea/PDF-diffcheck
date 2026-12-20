import type { PaintContext, PathPiece, RawClip, RawPath } from '../core/engine';
import type { Rect } from '../core/geometry';

// Reads a pdf.js operator list the way a renderer would, but instead of
// painting it records what was painted and under which conditions: the
// transform, colours, line style, clip region and layer in force at the time.
// No pdf.js import: the operator codes are passed in, so this runs (and is
// tested) on plain arrays.

/** pdf.js's OPS table: operator name → code. */
export type OpsTable = Readonly<Record<string, number>>;

export interface OperatorList {
  fnArray: ArrayLike<number>;
  argsArray: ArrayLike<unknown>;
}

/** One show-text operation: its characters and how they were painted. */
export interface TextRun extends PaintContext {
  chars: string;
  invisible: boolean;
}

export interface Graphics {
  paths: RawPath[];
  clips: RawClip[];
  runs: TextRun[];
  /** Where pictures were painted, as far as the clip lets them be seen (see PageContent). */
  images: Rect[];
}

type Matrix = readonly [number, number, number, number, number, number];

/** a after b: the point goes through b first. */
const compose = (a: Matrix, b: ArrayLike<number>): Matrix => [
  a[0] * b[0]! + a[2] * b[1]!,
  a[1] * b[0]! + a[3] * b[1]!,
  a[0] * b[2]! + a[2] * b[3]!,
  a[1] * b[2]! + a[3] * b[3]!,
  a[0] * b[4]! + a[2] * b[5]! + a[4],
  a[1] * b[4]! + a[3] * b[5]! + a[5],
];

// pdf.js's path encoding (DrawOPS): a code, then its coordinates.
const MOVE = 0;
const LINE = 1;
const CURVE = 2;
const QUAD = 3;
const CLOSE = 4;

/** Marks a colour that is not one solid colour. */
const PATTERN = null;
const TRANSPARENT = 'transparent';

interface State {
  ctm: Matrix;
  stroke: string | null;
  fill: string | null;
  strokeAlpha: number;
  fillAlpha: number;
  lineWidth: number;
  dash: readonly number[];
  dashPhase: number;
  textMode: number;
  clip: number;
}

const hex = (v: number) =>
  Math.max(0, Math.min(255, Math.round(v)))
    .toString(16)
    .padStart(2, '0');

/** pdf.js passes "#rrggbb"; older builds passed three numbers. */
function colour(args: unknown): string {
  const list = args as unknown[];
  if (typeof list[0] === 'string') return list[0].toLowerCase();
  return `#${hex(list[0] as number)}${hex(list[1] as number)}${hex(list[2] as number)}`;
}

/**
 * @param viewport user space → page coordinates (pdf.js's viewport transform
 *   at scale 1).
 * @param isVisible whether an optional-content group (layer) is switched on.
 */
export function interpretOperators(
  list: OperatorList,
  ops: OpsTable,
  viewport: ArrayLike<number>,
  isVisible: (group: unknown) => boolean,
): Graphics {
  const paths: RawPath[] = [];
  const clips: RawClip[] = [];
  const runs: TextRun[] = [];
  const images: Rect[] = [];

  let state: State = {
    ctm: [viewport[0]!, viewport[1]!, viewport[2]!, viewport[3]!, viewport[4]!, viewport[5]!],
    stroke: '#000000',
    fill: '#000000',
    strokeAlpha: 1,
    fillAlpha: 1,
    lineWidth: 1,
    dash: [],
    dashPhase: 0,
    textMode: 0,
    clip: -1,
  };
  const stack: State[] = [];
  // Marked content is not part of the graphics state: it nests on its own.
  const layers: boolean[] = [];
  let layerOn = true;
  let pendingClip: 'nonzero' | 'evenodd' | null = null;
  let order = 0;

  const save = () => stack.push({ ...state });
  const restore = () => {
    const previous = stack.pop();
    if (previous) state = previous;
  };

  /** Path data → subpaths in page coordinates. */
  const subpathsOf = (data: ArrayLike<number>): PathPiece[][] => {
    const [a, b, c, d, e, f] = state.ctm;
    const px = (x: number, y: number) => a * x + c * y + e;
    const py = (x: number, y: number) => b * x + d * y + f;
    const subpaths: PathPiece[][] = [];
    let current = null as PathPiece[] | null;
    let sx = 0; // start of the subpath
    let sy = 0;
    let x = 0; // current point
    let y = 0;
    const open = () => {
      if (!current) subpaths.push((current = []));
      return current;
    };
    for (let i = 0; i < data.length; ) {
      switch (data[i++]) {
        case MOVE:
          x = sx = px(data[i]!, data[i + 1]!);
          y = sy = py(data[i]!, data[i + 1]!);
          i += 2;
          current = null;
          break;
        case LINE: {
          const nx = px(data[i]!, data[i + 1]!);
          const ny = py(data[i]!, data[i + 1]!);
          i += 2;
          open().push([x, y, nx, ny]);
          x = nx;
          y = ny;
          break;
        }
        case CURVE: {
          const piece = [x, y];
          for (let k = 0; k < 3; k++) {
            piece.push(px(data[i]!, data[i + 1]!), py(data[i]!, data[i + 1]!));
            i += 2;
          }
          open().push(piece);
          x = piece[6]!;
          y = piece[7]!;
          break;
        }
        case QUAD: {
          const qx = px(data[i]!, data[i + 1]!);
          const qy = py(data[i]!, data[i + 1]!);
          const nx = px(data[i + 2]!, data[i + 3]!);
          const ny = py(data[i + 2]!, data[i + 3]!);
          i += 4;
          open().push([
            x,
            y,
            x + ((qx - x) * 2) / 3,
            y + ((qy - y) * 2) / 3,
            nx + ((qx - nx) * 2) / 3,
            ny + ((qy - ny) * 2) / 3,
            nx,
            ny,
          ]);
          x = nx;
          y = ny;
          break;
        }
        case CLOSE:
          if (current && (x !== sx || y !== sy)) current.push([x, y, sx, sy]);
          x = sx;
          y = sy;
          // Whatever follows without a move starts a new subpath from here.
          current = null;
          break;
        default:
          return subpaths; // unknown code: keep what was understood
      }
    }
    return subpaths.filter((subpath) => subpath.length > 0);
  };

  const context = (): PaintContext => ({ order, layerOn, clip: state.clip });

  /** Lengths scale with the transform; for a skewed one this is the mean. */
  const lengthScale = () =>
    Math.sqrt(Math.abs(state.ctm[0] * state.ctm[3] - state.ctm[1] * state.ctm[2]));

  const pushClip = (subpaths: PathPiece[][], evenOdd: boolean) => {
    clips.push({ parent: state.clip, subpaths, evenOdd });
    state.clip = clips.length - 1;
  };

  /** A box in the current user space, as a clip. */
  const clipToBox = (box: ArrayLike<number>, matrix?: ArrayLike<number> | null) => {
    const [x0, y0, x1, y1] = [box[0]!, box[1]!, box[2]!, box[3]!];
    const kept = state.ctm;
    if (matrix) state.ctm = compose(state.ctm, matrix);
    const outline = subpathsOf([MOVE, x0, y0, LINE, x1, y0, LINE, x1, y1, LINE, x0, y1, CLOSE]);
    state.ctm = kept;
    pushClip(outline, false);
  };

  /** The bounds of what a clip and the clips around it let through. */
  const clipBounds = (index: number): { x0: number; y0: number; x1: number; y1: number } | null => {
    let bounds: { x0: number; y0: number; x1: number; y1: number } | null = null;
    for (let at = index; at >= 0; at = clips[at]!.parent) {
      let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity];
      for (const subpath of clips[at]!.subpaths) {
        for (const piece of subpath) {
          for (let k = 0; k < piece.length; k += 2) {
            x0 = Math.min(x0, piece[k]!);
            x1 = Math.max(x1, piece[k]!);
            y0 = Math.min(y0, piece[k + 1]!);
            y1 = Math.max(y1, piece[k + 1]!);
          }
        }
      }
      bounds = bounds
        ? { x0: Math.max(bounds.x0, x0), y0: Math.max(bounds.y0, y0), x1: Math.min(bounds.x1, x1), y1: Math.min(bounds.y1, y1) }
        : { x0, y0, x1, y1 };
    }
    return bounds;
  };

  /**
   * A picture is painted in the unit square of its user space (and, where
   * one is painted many times, under each copy's own matrix): its bounds on
   * the page, within the clip. Nothing in a layer that is off.
   */
  const placeImage = (copy?: ArrayLike<number>) => {
    if (!layerOn) return;
    const [a, b, c, d, e, f] = copy ? compose(state.ctm, copy) : state.ctm;
    const xs = [e, a + e, c + e, a + c + e];
    const ys = [f, b + f, d + f, b + d + f];
    let [x0, y0, x1, y1] = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
    const clip = clipBounds(state.clip);
    if (clip) [x0, y0, x1, y1] = [Math.max(x0, clip.x0), Math.max(y0, clip.y0), Math.min(x1, clip.x1), Math.min(y1, clip.y1)];
    if (x1 > x0 && y1 > y0) images.push({ x: x0, y: y0, width: x1 - x0, height: y1 - y0 });
  };
  /** Where each picture painted by an operation is (pdf.js's canvas.js, 6.5). */
  const pictures = new Map<number | undefined, (args: unknown[]) => void>([
    [ops.paintImageXObject, () => placeImage()],
    [ops.paintInlineImageXObject, () => placeImage()],
    [ops.paintImageMaskXObject, () => placeImage()],
    [ops.paintSolidColorImageMask, () => placeImage()],
    [
      ops.paintImageXObjectRepeat,
      ([, scaleX, scaleY, positions]) => {
        const at = positions as ArrayLike<number>;
        for (let k = 0; k + 1 < at.length; k += 2) placeImage([scaleX as number, 0, 0, scaleY as number, at[k]!, at[k + 1]!]);
      },
    ],
    [
      ops.paintImageMaskXObjectRepeat,
      ([, scaleX, skewX, skewY, scaleY, positions]) => {
        const at = positions as ArrayLike<number>;
        const [sx, kx, ky, sy] = [scaleX, skewX ?? 0, skewY ?? 0, scaleY] as number[];
        for (let k = 0; k + 1 < at.length; k += 2) placeImage([sx!, kx!, ky!, sy!, at[k]!, at[k + 1]!]);
      },
    ],
    [
      ops.paintImageMaskXObjectGroup,
      ([group]) => {
        for (const image of group as { transform: ArrayLike<number> }[]) placeImage(image.transform);
      },
    ],
    [
      ops.paintInlineImageXObjectGroup,
      ([, map]) => {
        for (const entry of map as { transform: ArrayLike<number> }[]) placeImage(entry.transform);
      },
    ],
  ]);
  pictures.delete(undefined);

  const strokes = new Set<number | undefined>([
    ops.stroke,
    ops.closeStroke,
    ops.fillStroke,
    ops.eoFillStroke,
    ops.closeFillStroke,
    ops.closeEOFillStroke,
  ]);
  const fills = new Set<number | undefined>([
    ops.fill,
    ops.eoFill,
    ops.fillStroke,
    ops.eoFillStroke,
    ops.closeFillStroke,
    ops.closeEOFillStroke,
    ops.rawFillPath,
  ]);
  const evenOddFills = new Set<number | undefined>([ops.eoFill, ops.eoFillStroke, ops.closeEOFillStroke]);
  const imageOps = new Set<number | undefined>([
    ops.paintImageXObject,
    ops.paintInlineImageXObject,
    ops.paintImageMaskXObject,
    ops.paintImageXObjectRepeat,
    ops.paintImageMaskXObjectRepeat,
    ops.paintImageMaskXObjectGroup,
    ops.paintInlineImageXObjectGroup,
    ops.paintSolidColorImageMask,
    ops.shadingFill,
  ]);

  const constructPath = (args: unknown[]) => {
    const paint = args[0] as number;
    const data = (args[1] as (ArrayLike<number> | null)[] | undefined)?.[0] ?? null;
    const subpaths = data ? subpathsOf(data) : [];
    const clipWith = paint === ops.rawFillPath ? null : pendingClip;
    if (clipWith) pendingClip = null;

    const stroked = strokes.has(paint) && state.stroke !== TRANSPARENT;
    const filled = fills.has(paint) && state.fill !== TRANSPARENT;
    if (subpaths.length > 0 && (stroked || filled)) {
      const scale = lengthScale();
      paths.push({
        subpaths,
        stroke: stroked
          ? {
              width: state.lineWidth * scale,
              color: state.stroke ?? 'pattern',
              alpha: state.strokeAlpha,
              dash: state.dash.map((v) => v * scale),
              dashPhase: state.dashPhase * scale,
            }
          : null,
        fill: filled
          ? { color: state.fill, alpha: state.fillAlpha, evenOdd: evenOddFills.has(paint) }
          : null,
        ...context(),
      });
      order++;
    }
    // The path is painted under the old clip; only then does it narrow it.
    if (clipWith && subpaths.length > 0) pushClip(subpaths, clipWith === 'evenodd');
  };

  const setGState = (entries: [string, unknown][]) => {
    for (const [key, value] of entries) {
      if (key === 'LW') state.lineWidth = value as number;
      else if (key === 'CA') state.strokeAlpha = value as number;
      else if (key === 'ca') state.fillAlpha = value as number;
      else if (key === 'D') {
        const [dash, phase] = value as [number[], number];
        state.dash = dash;
        state.dashPhase = phase;
      }
    }
  };

  const { fnArray, argsArray } = list;
  for (let i = 0; i < fnArray.length; i++) {
    const fn = fnArray[i];
    const args = argsArray[i] as unknown[];
    switch (fn) {
      case ops.save:
        save();
        break;
      case ops.restore:
        restore();
        break;
      case ops.transform:
        state.ctm = compose(state.ctm, args as number[]);
        break;
      case ops.setLineWidth:
        state.lineWidth = args[0] as number;
        break;
      case ops.setDash:
        state.dash = args[0] as number[];
        state.dashPhase = args[1] as number;
        break;
      case ops.setGState:
        setGState(args[0] as [string, unknown][]);
        break;
      case ops.setStrokeRGBColor:
        state.stroke = colour(args);
        break;
      case ops.setFillRGBColor:
        state.fill = colour(args);
        break;
      case ops.setStrokeColorN:
        state.stroke = PATTERN;
        break;
      case ops.setFillColorN:
        state.fill = PATTERN;
        break;
      case ops.setStrokeTransparent:
        state.stroke = TRANSPARENT;
        break;
      case ops.setFillTransparent:
        state.fill = TRANSPARENT;
        break;
      case ops.setTextRenderingMode:
        state.textMode = args[0] as number;
        break;
      case ops.clip:
        pendingClip = 'nonzero';
        break;
      case ops.eoClip:
        pendingClip = 'evenodd';
        break;
      case ops.constructPath:
        constructPath(args);
        break;
      case ops.showText: {
        let chars = '';
        for (const glyph of args[0] as unknown[]) {
          if (glyph !== null && typeof glyph === 'object') {
            chars += (glyph as { unicode?: string }).unicode ?? '';
          }
        }
        // Modes 3 and 7 paint nothing; mode 7 only adds to the clip.
        const mode = state.textMode;
        const invisible =
          mode === 3 ||
          mode === 7 ||
          ((mode === 0 || mode === 4) && (state.fill === TRANSPARENT || state.fillAlpha === 0));
        runs.push({ chars, invisible, ...context() });
        order++;
        break;
      }
      case ops.beginMarkedContent:
        layers.push(true);
        break;
      case ops.beginMarkedContentProps:
        layers.push(args[0] === 'OC' ? isVisible(args[1]) : true);
        layerOn = layers.every(Boolean);
        break;
      case ops.endMarkedContent:
        layers.pop();
        layerOn = layers.every(Boolean);
        break;
      case ops.paintFormXObjectBegin: {
        save();
        const matrix = args[0] as ArrayLike<number> | null;
        const box = args[1] as ArrayLike<number> | null;
        if (matrix) state.ctm = compose(state.ctm, matrix);
        if (box) clipToBox(box);
        break;
      }
      case ops.paintFormXObjectEnd:
        restore();
        break;
      case ops.beginGroup: {
        save();
        const group = args[0] as { bbox?: ArrayLike<number> | null; matrix?: ArrayLike<number> | null };
        if (group?.bbox) clipToBox(group.bbox, group.matrix);
        break;
      }
      case ops.endGroup:
        restore();
        break;
      default:
        // Images and shadings are painted too; they take their turn in the
        // order but are neither strokes nor solid fills.
        if (imageOps.has(fn)) {
          pictures.get(fn)?.(args ?? []);
          order++;
        }
    }
  }

  return { paths, clips, runs, images };
}

/**
 * Tells each text item how it was painted. pdf.js reports text items and
 * show-text operations in the same order, but cuts them differently (items
 * join neighbouring operations and split at spaces), so they are matched by
 * their characters, ignoring whitespace.
 *
 * @returns per item the paint context, or null where the characters did not
 *   line up and nothing can be said.
 */
export function contextOfItems(
  items: readonly string[],
  runs: readonly TextRun[],
): ((PaintContext & { invisible: boolean }) | null)[] {
  let flat = '';
  const owner: number[] = []; // per UTF-16 unit of `flat`: index into runs
  runs.forEach((run, index) => {
    const chars = run.chars.replace(/\s+/gu, '');
    flat += chars;
    for (let k = 0; k < chars.length; k++) owner.push(index);
  });

  let cursor = 0;
  return items.map((item) => {
    const chars = item.replace(/\s+/gu, '');
    if (chars.length === 0) return null;
    const at = flat.startsWith(chars, cursor) ? cursor : flat.indexOf(chars, cursor);
    if (at < 0) return null;
    cursor = at + chars.length;

    // An item that spans several operations is visible if any part is.
    const first = runs[owner[at]!]!;
    const merged = { order: first.order, layerOn: first.layerOn, clip: first.clip, invisible: first.invisible };
    for (let k = at + 1; k < cursor; k++) {
      if (owner[k] === owner[k - 1]) continue;
      const run = runs[owner[k]!]!;
      merged.order = Math.max(merged.order, run.order);
      merged.layerOn ||= run.layerOn;
      merged.invisible &&= run.invisible;
    }
    return merged;
  });
}
