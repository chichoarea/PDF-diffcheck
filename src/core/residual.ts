import pixelmatch from 'pixelmatch';
import type { Rect, Size } from './geometry';
import type { PixelParams, ResidualParams } from './params';
import { flattenCubic } from './planar';

// The residual: both versions are rasterised into one frame and compared pixel
// by pixel. Every difference the reported changes account for is let go; what
// is left is something no rule saw (an image, a fill, a shading, an object the
// extraction does not read). It is reported so that nothing changes unseen.
//
// Pure: pixels in, regions out. Rasterising is the engine's business.

/** A raster laid over the page: pixel (i, j) covers the point (x + i/scale, y + j/scale). */
export interface RasterGrid {
  width: number;
  height: number;
  /** Pixels per point. */
  scale: number;
  /** The point at the raster's top-left corner; (0, 0) if left out. */
  x?: number;
  y?: number;
}

/** What the reported changes account for, in the raster's frame (points). */
export interface Explained {
  /** Boxes of changed, added, removed and moved texts. */
  rects: readonly Rect[];
  /**
   * Changed, added, removed and moved strokes: 4 numbers a line, 8 a curve.
   * What differs beside one is its own as far as `margin` (points), or as far
   * as `explainMargin` if left out.
   */
  strokes: readonly { pts: readonly number[]; width: number; margin?: number }[];
  /**
   * Boxes of texts that are the same but set a little otherwise (wider, a
   * fraction of a point off): within each, the same ink drawn up to `reach`
   * pixels away is no difference. Another colour still is.
   */
  shifted?: readonly { box: Rect; reach: number }[];
}

export interface ResidualRegion {
  /** Bounds of the unexplained pixels, in the raster's frame (points). */
  box: Rect;
  /** How many pixels in it are unexplained. */
  pixels: number;
}

export interface Residual {
  regions: ResidualRegion[];
  /** Pixels pixelmatch counts as different. */
  differing: number;
  /** Pixels in the reported regions. */
  unexplained: number;
}

type Pixels = Uint8Array | Uint8ClampedArray;

/**
 * How far off, in pixels, the ink of a text may be that is the same, in the
 * box `a` in one picture and in `b` in the other: as far as its box, and no
 * further than `setOffReach`. That far where its letters are a little smaller
 * or larger: on a line as long as before they stand further off in the middle
 * of it than at its ends.
 */
export function setOff(a: Rect, b: Rect, scale: number, params: ResidualParams): number {
  const letters = (box: Rect) => Math.min(box.width, box.height);
  if (Math.abs(letters(a) - letters(b)) * scale >= 0.5) return params.setOffReach;
  const off = Math.max(
    Math.abs(a.x - b.x),
    Math.abs(a.y - b.y),
    Math.abs(a.x + a.width - b.x - b.width),
    Math.abs(a.y + a.height - b.y - b.height),
  );
  return Math.min(params.setOffReach, Math.ceil(off * scale) + params.shiftTolerance);
}

/** The raster a page is compared on: the configured scale, or less for a huge page. */
export function rasterGrid(page: Size, params: ResidualParams): RasterGrid {
  let scale = Math.min(params.scale, Math.sqrt(params.maxPixels / (page.width * page.height)));
  for (;;) {
    const width = Math.max(1, Math.ceil(page.width * scale));
    const height = Math.max(1, Math.ceil(page.height * scale));
    if (scale === params.scale || width * height <= params.maxPixels) return { scale, width, height };
    scale *= 0.9995;
  }
}

// pixelmatch looks two pixels around a pixel to tell anti-aliasing apart.
const AA_REACH = 2;

/**
 * One byte per pixel: 1 where pixelmatch counts a difference. Works through
 * the picture in bands so that no second full-size picture is needed; the
 * result is the same as for the whole picture at once.
 */
export function differingPixels(
  older: Pixels,
  newer: Pixels,
  width: number,
  height: number,
  params: PixelParams,
  bandRows = 256,
): Uint8Array {
  const mask = new Uint8Array(width * height);
  const band = new Uint8ClampedArray(Math.min(height, bandRows + 2 * AA_REACH) * width * 4);
  for (let y0 = 0; y0 < height; y0 += bandRows) {
    const y1 = Math.min(height, y0 + bandRows);
    const top = Math.max(0, y0 - AA_REACH);
    const bottom = Math.min(height, y1 + AA_REACH);
    const out = band.subarray(0, (bottom - top) * width * 4);
    out.fill(0);
    const found = pixelmatch(
      older.subarray(top * width * 4, bottom * width * 4),
      newer.subarray(top * width * 4, bottom * width * 4),
      out,
      width,
      bottom - top,
      { threshold: params.threshold, includeAA: params.includeAA, diffMask: true, checkerboard: false },
    );
    if (found === 0) continue;
    // With diffMask only counted pixels are drawn, opaque, on a clear ground.
    for (let i = y0 * width, o = (y0 - top) * width * 4 + 3; i < y1 * width; i++, o += 4) {
      if (out[o] === 255) mask[i] = 1;
    }
  }
  return mask;
}

/** Clears the mask inside a rectangle given in pixels. */
function clearRect(mask: Uint8Array, grid: RasterGrid, x0: number, y0: number, x1: number, y1: number) {
  const left = Math.max(0, Math.floor(x0));
  const right = Math.min(grid.width, Math.ceil(x1));
  const bottom = Math.min(grid.height, Math.ceil(y1));
  for (let y = Math.max(0, Math.floor(y0)); y < bottom; y++) {
    if (left < right) mask.fill(0, y * grid.width + left, y * grid.width + right);
  }
}

/** Clears the mask within `radius` pixels of the segment a–b (pixels). */
function clearCapsule(
  mask: Uint8Array,
  grid: RasterGrid,
  ax: number,
  ay: number,
  bx: number,
  by: number,
  radius: number,
) {
  const dx = bx - ax;
  const dy = by - ay;
  const lengthSq = dx * dx + dy * dy;
  const top = Math.max(0, Math.floor(Math.min(ay, by) - radius));
  const bottom = Math.min(grid.height - 1, Math.ceil(Math.max(ay, by) + radius));
  for (let y = top; y <= bottom; y++) {
    const yc = y + 0.5;
    // The stretch of the segment that is within `radius` of this row.
    let t0 = 0;
    let t1 = 1;
    if (Math.abs(dy) > 1e-9) {
      const ta = (yc - radius - ay) / dy;
      const tb = (yc + radius - ay) / dy;
      t0 = Math.max(0, Math.min(ta, tb));
      t1 = Math.min(1, Math.max(ta, tb));
      if (t0 > t1) continue;
    } else if (Math.abs(ay - yc) > radius) {
      continue;
    }
    const xa = ax + dx * t0;
    const xb = ax + dx * t1;
    const left = Math.max(0, Math.floor(Math.min(xa, xb) - radius));
    const right = Math.min(grid.width - 1, Math.ceil(Math.max(xa, xb) + radius));
    for (let x = left, i = y * grid.width + left; x <= right; x++, i++) {
      if (mask[i] === 0) continue;
      const px = x + 0.5 - ax;
      const py = yc - ay;
      const t = lengthSq === 0 ? 0 : Math.max(0, Math.min(1, (px * dx + py * dy) / lengthSq));
      const ex = px - dx * t;
      const ey = py - dy * t;
      if (ex * ex + ey * ey <= radius * radius) mask[i] = 0;
    }
  }
}

function clearExplained(mask: Uint8Array, grid: RasterGrid, explained: Explained, margin: number) {
  const { scale } = grid;
  const ox = grid.x ?? 0;
  const oy = grid.y ?? 0;
  for (const r of explained.rects) {
    clearRect(
      mask,
      grid,
      (r.x - margin - ox) * scale,
      (r.y - margin - oy) * scale,
      (r.x + r.width + margin - ox) * scale,
      (r.y + r.height + margin - oy) * scale,
    );
  }
  for (const stroke of explained.strokes) {
    const radius = (stroke.width / 2 + (stroke.margin ?? margin)) * scale;
    const { pts } = stroke;
    const line = (x0: number, y0: number, x1: number, y1: number) =>
      clearCapsule(mask, grid, (x0 - ox) * scale, (y0 - oy) * scale, (x1 - ox) * scale, (y1 - oy) * scale, radius);
    if (pts.length === 8) {
      const points = flattenCubic(pts, 0.25 / scale);
      for (let i = 1; i < points.length; i++) {
        line(points[i - 1]!.x, points[i - 1]!.y, points[i]!.x, points[i]!.y);
      }
    } else {
      line(pts[0]!, pts[1]!, pts[2]!, pts[3]!);
    }
  }
}

/**
 * Lets go of differences that are the same picture drawn up to `reach` pixels
 * away. Both pictures are averaged over 3×3 pixels, which makes a line drawn
 * between two pixel rows comparable with one drawn on a row. A pixel is let go
 * if each picture's average there lies within what the other picture has
 * around it, give or take the threshold.
 */
function clearShifted(
  mask: Uint8Array,
  older: Pixels,
  newer: Pixels,
  width: number,
  height: number,
  reach: number,
  threshold: number,
) {
  if (reach <= 0) return;
  const BAND = 64;
  const slack = threshold * 255 * 9;
  // Sums over 3×3 pixels, three channels each, for the band's rows and `reach` rows around.
  const rows = BAND + 2 * reach;
  const sums = [new Uint16Array(rows * width * 3), new Uint16Array(rows * width * 3)];
  // Sums over three pixels in a row; kept for three rows at a time.
  const across = [0, 1, 2].map(() => new Uint16Array(width * 3));
  const PAPER = 255;

  const sumAcross = (image: Pixels, y: number, out: Uint16Array) => {
    if (y < 0 || y >= height) {
      out.fill(3 * PAPER);
      return;
    }
    let p = y * width * 4;
    let lr = PAPER;
    let lg = PAPER;
    let lb = PAPER;
    let cr = 0;
    let cg = 0;
    let cb = 0;
    const read = (at: number) => {
      const a = image[at + 3]!;
      if (a === 255) {
        cr = image[at]!;
        cg = image[at + 1]!;
        cb = image[at + 2]!;
      } else {
        // On white paper, like pixelmatch reads it.
        cr = PAPER + ((image[at]! - PAPER) * a) / 255;
        cg = PAPER + ((image[at + 1]! - PAPER) * a) / 255;
        cb = PAPER + ((image[at + 2]! - PAPER) * a) / 255;
      }
    };
    read(p);
    for (let x = 0, o = 0; x < width; x++, o += 3, p += 4) {
      const r = cr;
      const g = cg;
      const b = cb;
      let nr = PAPER;
      let ng = PAPER;
      let nb = PAPER;
      if (x + 1 < width) {
        read(p + 4);
        nr = cr;
        ng = cg;
        nb = cb;
      }
      out[o] = lr + r + nr;
      out[o + 1] = lg + g + ng;
      out[o + 2] = lb + b + nb;
      lr = r;
      lg = g;
      lb = b;
    }
  };

  const fill = (image: Pixels, from: number, to: number, out: Uint16Array) => {
    // Rows from..to-1 of 3×3 sums; `across` holds rows y-1, y, y+1 in turn.
    sumAcross(image, from - 1, across[0]!);
    sumAcross(image, from, across[1]!);
    for (let y = from; y < to; y++) {
      const [above, here, below] = [across[(y - from) % 3]!, across[(y - from + 1) % 3]!, across[(y - from + 2) % 3]!];
      sumAcross(image, y + 1, below);
      const base = (y - from) * width * 3;
      for (let o = 0; o < width * 3; o++) out[base + o] = above[o]! + here[o]! + below[o]!;
    }
  };

  for (let y0 = 0; y0 < height; y0 += BAND) {
    const y1 = Math.min(height, y0 + BAND);
    let any = false;
    for (let i = y0 * width; i < y1 * width; i++) {
      if (mask[i] !== 0) {
        any = true;
        break;
      }
    }
    if (!any) continue;
    const from = y0 - reach;
    fill(older, from, y1 + reach, sums[0]!);
    fill(newer, from, y1 + reach, sums[1]!);
    const [so, sn] = [sums[0]!, sums[1]!];

    for (let y = y0; y < y1; y++) {
      for (let x = 0; x < width; x++) {
        const i = y * width + x;
        if (mask[i] === 0) continue;
        const at = ((y - from) * width + x) * 3;
        const xa = Math.max(0, x - reach);
        const xb = Math.min(width - 1, x + reach);
        const ya = Math.max(0, y - reach);
        const yb = Math.min(height - 1, y + reach);
        let same = true;
        for (let c = 0; c < 3 && same; c++) {
          let loO = Infinity;
          let hiO = -Infinity;
          let loN = Infinity;
          let hiN = -Infinity;
          for (let yy = ya; yy <= yb; yy++) {
            for (let xx = xa, q = ((yy - from) * width + xa) * 3 + c; xx <= xb; xx++, q += 3) {
              const vo = so[q]!;
              const vn = sn[q]!;
              if (vo < loO) loO = vo;
              if (vo > hiO) hiO = vo;
              if (vn < loN) loN = vn;
              if (vn > hiN) hiN = vn;
            }
          }
          const vo = so[at + c]!;
          const vn = sn[at + c]!;
          same = vo >= loN - slack && vo <= hiN + slack && vn >= loO - slack && vn <= hiO + slack;
        }
        // Marked for removal, but still read as differing by its neighbours.
        if (same) mask[i] = 2;
      }
    }
  }
  for (let i = 0; i < mask.length; i++) if (mask[i] === 2) mask[i] = 0;
}

/**
 * Within the boxes of texts set a little otherwise, lets go of the same ink
 * drawn as far away as each text was set off (see Explained.shifted).
 */
function clearSetOtherwise(
  mask: Uint8Array,
  older: Pixels,
  newer: Pixels,
  grid: RasterGrid,
  shifted: readonly { box: Rect; reach: number }[],
  params: { pixel: PixelParams; residual: ResidualParams },
) {
  const { width, height, scale } = grid;
  const ox = grid.x ?? 0;
  const oy = grid.y ?? 0;
  const byReach = new Map<number, Rect[]>();
  for (const { box, reach } of shifted) {
    if (reach <= params.residual.shiftTolerance) continue;
    const list = byReach.get(reach);
    if (list) list.push(box);
    else byReach.set(reach, [box]);
  }
  const each = (box: Rect, margin: number, visit: (i: number) => void) => {
    const x0 = Math.max(0, Math.floor((box.x - ox) * scale) - margin);
    const x1 = Math.min(width, Math.ceil((box.x + box.width - ox) * scale) + margin);
    const y0 = Math.max(0, Math.floor((box.y - oy) * scale) - margin);
    const y1 = Math.min(height, Math.ceil((box.y + box.height - oy) * scale) + margin);
    for (let y = y0; y < y1; y++) for (let i = y * width + x0; i < y * width + x1; i++) visit(i);
  };
  const margin = params.residual.shiftTolerance;
  for (const [reach, boxes] of byReach) {
    const part = new Uint8Array(mask.length);
    let any = false;
    for (const box of boxes) {
      each(box, margin, (i) => {
        if (mask[i] === 0) return;
        part[i] = 1;
        any = true;
      });
    }
    if (!any) continue;
    clearShifted(part, older, newer, width, height, reach, params.pixel.threshold);
    for (const box of boxes) each(box, margin, (i) => void (mask[i] = mask[i]! & part[i]!));
  }
}

const round = (v: number) => Math.round(v * 100) / 100;

/** Unexplained pixels in a square of the raster: how many, and how far they reach (pixels, inclusive). */
interface Cell {
  n: number;
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

const joinInto = (into: Cell, from: Cell) => {
  into.n += from.n;
  into.x0 = Math.min(into.x0, from.x0);
  into.y0 = Math.min(into.y0, from.y0);
  into.x1 = Math.max(into.x1, from.x1);
  into.y1 = Math.max(into.y1, from.y1);
};

/** Regions whose boxes overlap are one: a place inside the box of another is part of it. */
function joinOverlapping(regions: Cell[]): Cell[] {
  let out = regions;
  for (let changed = true; changed; ) {
    changed = false;
    const next: Cell[] = [];
    for (const region of out) {
      const other = next.find((o) => region.x0 <= o.x1 && o.x0 <= region.x1 && region.y0 <= o.y1 && o.y0 <= region.y1);
      if (other) {
        joinInto(other, region);
        changed = true;
      } else next.push({ ...region });
    }
    out = next;
  }
  return out;
}

/** Beyond this many places, the boxes are not compared one with another: they are joined further anyway. */
const OVERLAP_LIMIT = 2000;

/**
 * Groups what is left of the mask into regions: unexplained pixels about
 * `regionGap` apart or closer are one. A page with more than `maxRegions` of
 * them has the nearest joined, in cells twice as large each time.
 */
function collectRegions(mask: Uint8Array, grid: RasterGrid, params: ResidualParams): ResidualRegion[] {
  const { width, height, scale } = grid;
  let size = Math.max(1, Math.round(params.regionGap * scale));
  let columns = Math.ceil(width / size);
  // Per cell that holds unexplained pixels: count and bounds.
  let cells = new Map<number, Cell>();
  for (let y = 0, i = 0; y < height; y++) {
    const row = Math.floor(y / size) * columns;
    for (let x = 0; x < width; x++, i++) {
      if (mask[i] === 0) continue;
      const key = row + Math.floor(x / size);
      const c = cells.get(key);
      if (c === undefined) cells.set(key, { n: 1, x0: x, y0: y, x1: x, y1: y });
      else {
        c.n++;
        if (x < c.x0) c.x0 = x;
        if (x > c.x1) c.x1 = x;
        c.y1 = y;
      }
    }
  }
  for (;;) {
    let regions = joinNeighbours(cells, columns).filter((c) => c.n >= params.minPixels);
    if (regions.length <= OVERLAP_LIMIT) regions = joinOverlapping(regions);
    if (regions.length <= params.maxRegions || (size >= width && size >= height)) {
      return regions.map((c) => toRegion(c, grid)).sort((a, b) => a.box.y - b.box.y || a.box.x - b.box.x);
    }
    // Too many places for one page: cells twice as large.
    const coarse = new Map<number, Cell>();
    const coarseColumns = Math.ceil(columns / 2);
    for (const [key, c] of cells) {
      const at = Math.floor(Math.floor(key / columns) / 2) * coarseColumns + Math.floor((key % columns) / 2);
      const into = coarse.get(at);
      if (into) joinInto(into, c);
      else coarse.set(at, { ...c });
    }
    cells = coarse;
    columns = coarseColumns;
    size *= 2;
  }
}

function toRegion(c: Cell, grid: RasterGrid): ResidualRegion {
  const ox = grid.x ?? 0;
  const oy = grid.y ?? 0;
  return {
    box: {
      x: round(ox + c.x0 / grid.scale),
      y: round(oy + c.y0 / grid.scale),
      width: round((c.x1 + 1 - c.x0) / grid.scale),
      height: round((c.y1 + 1 - c.y0) / grid.scale),
    },
    pixels: c.n,
  };
}

/** Cells next to one another (also corner to corner) are one region. */
function joinNeighbours(source: ReadonlyMap<number, Cell>, columns: number): Cell[] {
  const cells = new Map<number, Cell & { parent: number }>();
  for (const [key, c] of source) cells.set(key, { ...c, parent: key });
  const find = (key: number): number => {
    let root = key;
    while (cells.get(root)!.parent !== root) root = cells.get(root)!.parent;
    while (cells.get(key)!.parent !== root) {
      const next = cells.get(key)!.parent;
      cells.get(key)!.parent = root;
      key = next;
    }
    return root;
  };
  // Cells are visited in reading order: joining with the ones before is enough.
  for (const key of cells.keys()) {
    const column = key % columns;
    const before = [
      column > 0 ? key - 1 : -1,
      key - columns,
      column > 0 ? key - columns - 1 : -1,
      column < columns - 1 ? key - columns + 1 : -1,
    ];
    for (const other of before) {
      if (other < 0 || !cells.has(other)) continue;
      const a = find(key);
      const b = find(other);
      if (a === b) continue;
      const [into, from] = a < b ? [cells.get(a)!, cells.get(b)!] : [cells.get(b)!, cells.get(a)!];
      from.parent = into.parent;
      joinInto(into, from);
    }
  }
  const roots: Cell[] = [];
  for (const [key, { parent, ...c }] of cells) if (parent === key) roots.push(c);
  return roots;
}

/**
 * Compares two RGBA pictures of the same size, both drawn in `grid`, and
 * returns the regions where they differ in a way `explained` does not cover.
 */
export function findResidual(
  older: Pixels,
  newer: Pixels,
  grid: RasterGrid,
  explained: Explained,
  params: { pixel: PixelParams; residual: ResidualParams },
): Residual {
  const { width, height } = grid;
  const mask = differingPixels(older, newer, width, height, params.pixel);
  let differing = 0;
  for (let i = 0; i < mask.length; i++) differing += mask[i]!;
  if (differing === 0) return { regions: [], differing: 0, unexplained: 0 };

  clearExplained(mask, grid, explained, params.residual.explainMargin);
  clearShifted(mask, older, newer, width, height, params.residual.shiftTolerance, params.pixel.threshold);
  clearSetOtherwise(mask, older, newer, grid, explained.shifted ?? [], params);
  const regions = collectRegions(mask, grid, params.residual);
  return { regions, differing, unexplained: regions.reduce((sum, r) => sum + r.pixels, 0) };
}
