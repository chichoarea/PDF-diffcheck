import type { PaintContext, PathPiece, RawClip, RawPath, RawText } from '../core/engine';
import { widthOf } from '../core/flow/runs';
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
  /**
   * The stretch of the baseline that each UTF-16 unit of `chars` takes, in page
   * coordinates: x0, y0, x1, y1. Undefined where the widths are not known, and
   * of vertical writing.
   */
  letters?: readonly Letter[];
}
type Letter = readonly [number, number, number, number];

/** A text item as it lies on the page (see RawText), and how far it runs along its baseline. */
export type TextLine = Pick<RawText, 'str' | 'x' | 'y' | 'angle' | 'size'> & { length: number };

export interface Graphics {
  paths: RawPath[];
  clips: RawClip[];
  runs: TextRun[];
  /** Where pictures were painted, as far as the clip lets them be seen (see PageContent). */
  images: Rect[];
}

type Matrix = readonly [number, number, number, number, number, number];
const IDENTITY: Matrix = [1, 0, 0, 1, 0, 0];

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
  /** What is painted lets what is under it show: a blend mode, a soft mask. */
  blended: boolean;
  masked: boolean;
  /** Where in the painting order the group began that lets what is under it show; 0 outside of one. */
  groupFrom: number;
  /** Where text goes on, as pdf.js has it (canvas.js, 6.5): in the space of this matrix… */
  textMatrix: Matrix;
  /** …where its line begins, and where the next character does. */
  lineX: number;
  lineY: number;
  textX: number;
  textY: number;
  leading: number;
  fontSize: number;
  charSpacing: number;
  wordSpacing: number;
  /** Narrow or wide type: 1 is as the font has it. */
  hScale: number;
}

/** A character as pdf.js hands it to its painter. */
interface Glyph {
  unicode?: string;
  /** In thousandths of the font size. */
  width?: number;
  /** Only of vertical writing. */
  vmetric?: unknown;
  /** The space that word spacing goes by. */
  isSpace?: boolean;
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
    blended: false,
    masked: false,
    groupFrom: 0,
    textMatrix: IDENTITY,
    lineX: 0,
    lineY: 0,
    textX: 0,
    textY: 0,
    leading: 0,
    fontSize: 0,
    charSpacing: 0,
    wordSpacing: 0,
    hScale: 1,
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
      const hidesFrom = state.blended || state.masked ? order : state.groupFrom;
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
          ? { color: state.fill, alpha: state.fillAlpha, evenOdd: evenOddFills.has(paint), ...(hidesFrom > 0 && { hidesFrom }) }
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
      else if (key === 'BM') state.blended = value !== 'source-over';
      else if (key === 'SMask') state.masked = Boolean(value);
      else if (key === 'D') {
        const [dash, phase] = value as [number[], number];
        state.dash = dash;
        state.dashPhase = phase;
      }
    }
  };

  const startText = (matrix: Matrix) => {
    state.textMatrix = matrix;
    state.lineX = state.lineY = state.textX = state.textY = 0;
  };
  const moveText = (x: number, y: number) => {
    state.textX = state.lineX += x;
    state.textY = state.lineY += y;
  };

  /** What a show-text operation shows; and moves the text on by it. */
  const show = (glyphs: readonly (Glyph | number | null)[]): Pick<TextRun, 'chars' | 'letters'> => {
    const [a, b, c, d, e, f] = compose(state.ctm, state.textMatrix);
    const [x0, y0] = [c * state.textY + e, d * state.textY + f];
    let chars = '';
    let letters: Letter[] | undefined = [];
    let x = state.textX;
    for (const glyph of glyphs) {
      if (typeof glyph === 'number') {
        x -= (glyph / 1000) * state.fontSize * state.hScale;
        continue;
      }
      if (!glyph) continue;
      const { unicode = '', width, isSpace } = glyph;
      chars += unicode;
      if (width === undefined || glyph.vmetric) {
        letters = undefined;
        continue;
      }
      const wide = (width / 1000) * state.fontSize * state.hScale;
      const { length } = unicode;
      for (let k = 0; k < length; k++) {
        const [from, to] = [x + (k / length) * wide, x + ((k + 1) / length) * wide];
        letters?.push([a * from + x0, b * from + y0, a * to + x0, b * to + y0]);
      }
      x += wide + (state.charSpacing + (isSpace ? state.wordSpacing : 0)) * state.hScale;
    }
    state.textX = x;
    return { chars, ...(letters && { letters }) };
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
      case ops.beginText:
        startText(IDENTITY);
        break;
      case ops.setTextMatrix:
        startText(args[0] as Matrix);
        break;
      case ops.moveText:
        moveText(args[0] as number, args[1] as number);
        break;
      case ops.setLeadingMoveText:
        state.leading = -(args[1] as number);
        moveText(args[0] as number, args[1] as number);
        break;
      case ops.nextLine:
        moveText(0, -state.leading);
        break;
      case ops.setLeading:
        state.leading = args[0] as number;
        break;
      case ops.setFont:
        state.fontSize = args[1] as number;
        break;
      case ops.setCharSpacing:
        state.charSpacing = args[0] as number;
        break;
      case ops.setWordSpacing:
        state.wordSpacing = args[0] as number;
        break;
      case ops.setHScale:
        state.hScale = (args[0] as number) / 100;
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
        // Modes 3 and 7 paint nothing; mode 7 only adds to the clip.
        const mode = state.textMode;
        const invisible =
          mode === 3 ||
          mode === 7 ||
          ((mode === 0 || mode === 4) && (state.fill === TRANSPARENT || state.fillAlpha === 0));
        runs.push({ ...show(args[0] as (Glyph | number | null)[]), invisible, ...context() });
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
        const group = args[0] as { bbox?: ArrayLike<number> | null; matrix?: ArrayLike<number> | null; smask?: unknown };
        // It is laid over the page as one: what lets the page show through is
        // said before it, and starts anew inside (PDF 11.6.6). A group that is
        // itself a soft mask is not painted at all.
        if (state.blended || state.masked || state.fillAlpha < 1 || group?.smask) state.groupFrom = order;
        state.blended = state.masked = false;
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

const isSpace = (char: string) => char.trim() === '';
/** Points: where pdf.js's text items and its painter say a text begins and ends may differ by this, and by a tenth of its size. */
const LOOSE = 0.1;

/**
 * How far along an item each UTF-16 unit of it begins, and where the last
 * ends (see RawText). `letterAt`: where the painter puts its characters, the
 * spaces left out. Undefined where that is not where the item is.
 */
function edgesOf({ str, x, y, angle, size, length }: TextLine, letterAt: (n: number) => Letter | undefined): number[] | undefined {
  const turn = (angle * Math.PI) / 180;
  const [dx, dy] = [Math.cos(turn) / length, Math.sin(turn) / length];
  const edges: number[] = [];
  let [n, reached] = [0, 0];
  for (const char of str.split('')) {
    let from = reached; // a space begins where the character before it ends
    if (!isSpace(char)) {
      const letter = letterAt(n++);
      if (!letter) return undefined;
      const [x0, y0, x1, y1] = letter;
      from = (x0 - x) * dx + (y0 - y) * dy;
      reached = (x1 - x) * dx + (y1 - y) * dy;
      if (n === 1 && !(Math.abs(from) * length <= LOOSE + size / 10)) return undefined;
    }
    edges.push(Math.min(1, Math.max(from, edges.at(-1) ?? 0)));
  }
  // A space at the end takes what is left of the item.
  const left = (1 - reached) * length;
  return left >= -LOOSE - size / 10 && left <= LOOSE + size * (isSpace(str.at(-1)!) ? 1 : 0.1) ? [...edges, 1] : undefined;
}

/**
 * Tells each text item how it was painted. pdf.js reports text items and
 * show-text operations in the same order, but cuts them differently (items
 * join neighbouring operations and split at spaces), so they are matched by
 * their characters, ignoring whitespace.
 *
 * @returns per item the paint context, and where its characters stand; or null
 *   where the characters did not line up and nothing can be said.
 */
export function contextOfItems(
  items: readonly TextLine[],
  runs: readonly TextRun[],
): ((PaintContext & Pick<RawText, 'invisible' | 'edges' | 'clips'>) | null)[] {
  let flat = '';
  const owner: number[] = []; // per UTF-16 unit of `flat`: index into runs…
  const inOwner: number[] = []; // …and into the characters of that run
  runs.forEach(({ chars }, index) => {
    for (let k = 0; k < chars.length; k++) {
      if (isSpace(chars[k]!)) continue;
      flat += chars[k];
      owner.push(index);
      inOwner.push(k);
    }
  });

  let cursor = 0;
  return items.map((item) => {
    const chars = item.str.replace(/\s+/gu, '');
    if (chars.length === 0) return null;
    const at = flat.startsWith(chars, cursor) ? cursor : flat.indexOf(chars, cursor);
    if (at < 0) return null;
    cursor = at + chars.length;

    // An item that spans several operations is visible if any part is.
    const first = runs[owner[at]!]!;
    const merged = { order: first.order, layerOn: first.layerOn, clip: first.clip, invisible: first.invisible };
    const parts = [{ run: first, from: at }];
    for (let k = at + 1; k < cursor; k++) {
      if (owner[k] === owner[k - 1]) continue;
      const run = runs[owner[k]!]!;
      parts.push({ run, from: k });
      merged.order = Math.max(merged.order, run.order);
      merged.layerOn ||= run.layerOn;
      merged.invisible &&= run.invisible;
    }
    const edges = edgesOf(item, (n) => runs[owner[at + n]!]!.letters?.[inOwner[at + n]!]);
    const placed = { ...merged, ...(edges && { edges }) };
    if (parts.every(({ run }) => run.clip === first.clip)) return placed;
    // Each part is cut by the clip it was painted under, where it stands: or
    // about there, by how wide its characters are.
    const width = widthOf(chars);
    const starts = edges?.filter((_, k) => k < item.str.length && !isSpace(item.str[k]!));
    const reach = (to: number) => (to === cursor ? 1 : (starts?.[to - at] ?? widthOf(flat.slice(at, to)) / width));
    const clips = parts.flatMap(({ run, from }, n) =>
      run.invisible || !run.layerOn ? [] : [{ from: reach(from), to: reach(parts[n + 1]?.from ?? cursor), clip: run.clip }],
    );
    return { ...placed, clips };
  });
}
