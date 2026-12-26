// The PDF engine boundary. Nothing in src/core imports pdf.js; the pipeline and
// the UI only see these types. Engine implementations live in src/engine.
//
// There are two faces: extraction (what the diff pipeline reads; it runs in a
// Worker and in Node) and rendering (what the viewer shows).

import type { Rect, Size } from './geometry';

/** Page size in PDF points, after /Rotate and /UserUnit are applied. */
export type PageSize = Size;

export type OpenFailure = 'encrypted' | 'corrupt' | 'unknown';

export class PdfOpenError extends Error {
  readonly reason: OpenFailure;

  constructor(reason: OpenFailure, options?: ErrorOptions) {
    super(`Cannot open PDF: ${reason}`, options);
    this.name = 'PdfOpenError';
    this.reason = reason;
  }
}

/**
 * Which part of a page to rasterise. The surface's own pixel size decides how
 * far the region extends: it covers (width / scale) × (height / scale) points.
 */
export interface RenderRegion {
  /** 0-based. */
  pageIndex: number;
  /** Output pixels per PDF point. */
  scale: number;
  /** Top-left of the region in page points, origin at the page's top-left. */
  x: number;
  y: number;
}

/**
 * As RenderRegion, but the two directions may be scaled differently, so that
 * a page can be drawn exactly as it was registered on the other one: for the
 * pixel comparison, and for the old page of 重ね.
 */
export interface RasterRegion extends RenderRegion {
  /** Output pixels per PDF point downwards, where that differs from `scale`. */
  scaleY?: number;
}

export interface RenderJob {
  /** Resolves true when the surface holds the finished image, false if cancelled. */
  done: Promise<boolean>;
  cancel(): void;
}

export interface PdfDocument<TSurface> {
  readonly pages: readonly PageSize[];
  /** When the file says it was made and last changed: two dropped together are put in order by them. */
  readonly dates: FileDates;
  render(surface: TSurface, region: RasterRegion): RenderJob;
  /** The text of a page, in the order the file has it: to find words in (see find.ts). */
  texts(pageIndex: number): Promise<PageText[]>;
  /** Frees what the engine cached for a page that is no longer on screen. */
  release(pageIndex: number): void;
  close(): Promise<void>;
}

export interface PdfEngine<TSurface> {
  /** Rejects with PdfOpenError. Takes ownership of `bytes`. */
  open(bytes: Uint8Array): Promise<PdfDocument<TSurface>>;
}

// ---- Extraction ----

/**
 * How an object was painted. Whether it can really be seen is not decided
 * here: the engine reports these facts and the pipeline's visibility step
 * judges them.
 */
export interface PaintContext {
  /** Painting order on the page: a larger number is painted later, on top. */
  order: number;
  /** False inside an optional-content group (layer) that is switched off. */
  layerOn: boolean;
  /** Index into PageContent.clips, or -1 when nothing clips the object. */
  clip: number;
}

/**
 * One run of text as the engine found it, already in page coordinates
 * (points, origin top-left, y down, /Rotate and /UserUnit applied).
 */
export interface RawText extends PaintContext {
  str: string;
  /** Start of the baseline. */
  x: number;
  y: number;
  /** Axis-aligned bounds of the glyph box. */
  bbox: Rect;
  /** Baseline direction in degrees, clockwise on screen, in (-180, 180]. */
  angle: number;
  /** Font size in points as drawn. */
  size: number;
  /** Painted with neither fill nor stroke (text rendering mode 3 or 7). */
  invisible: boolean;
  /**
   * How far along the text each UTF-16 unit of `str` begins, from 0 to 1, and
   * where the last ends; undefined where the engine cannot tell.
   */
  edges?: readonly number[];
  /**
   * Of a text painted in several goes, each cut by a clip of its own (office
   * software writes a line like that): how far along the text each of them
   * reaches, from 0 to 1, and its clip. `clip` is that of the first.
   */
  clips?: { from: number; to: number; clip: number }[];
  /** It is a text by itself, and no run of a longer one: nothing beside it goes on with it. */
  whole?: true;
}

/** What a run of text says and where it is, and nothing of how it was painted. */
export type PageText = Pick<RawText, 'str' | 'bbox' | 'angle' | 'size' | 'edges'>;

/**
 * A piece of a path in page coordinates: 4 numbers are a straight line
 * (x0, y0, x1, y1), 8 numbers a cubic Bézier (x0, y0, …, x3, y3).
 */
export type PathPiece = readonly number[];

/** A chain of pieces, each starting where the one before ends. */
export type Subpath = readonly PathPiece[];

export interface StrokeStyle {
  /** Line width in points as drawn. */
  width: number;
  /** "#rrggbb". */
  color: string;
  /** 0 (nothing) … 1 (opaque). */
  alpha: number;
  /** Dash and gap lengths in points as drawn; empty for a solid line. */
  dash: readonly number[];
  dashPhase: number;
}

export interface FillStyle {
  /** "#rrggbb", or null for a pattern or shading. */
  color: string | null;
  alpha: number;
  evenOdd: boolean;
  /**
   * Where what is under it shows through (a blend mode, a soft mask, a group
   * that is laid over the page like that): from which place in the painting
   * order on it hides things all the same, which are those of its own group;
   * its own place where it hides nothing. Undefined: it hides whatever was
   * painted before it.
   */
  hidesFrom?: number;
}

/** One painted path. It may be stroked, filled, or both. */
export interface RawPath extends PaintContext {
  /** A close operator has already been turned into a closing line. */
  subpaths: readonly Subpath[];
  stroke: StrokeStyle | null;
  fill: FillStyle | null;
}

/** A clip region: the inside of these outlines, within the parent region. */
export interface RawClip {
  /** Index into PageContent.clips, or -1. */
  parent: number;
  subpaths: readonly Subpath[];
  evenOdd: boolean;
}

/** What a text says that is on the page as lines only, in page coordinates. */
export interface NotedText {
  str: string;
  /** Around the text as it is drawn. */
  bbox: Rect;
}

export interface PageContent {
  texts: RawText[];
  paths: RawPath[];
  clips: RawClip[];
  /**
   * Texts for which the engine could not tell how they were painted. They are
   * in `texts` as plainly visible; the count is there so it can be reported.
   */
  unplacedTexts: number;
  /**
   * Where pictures were painted (images, inline images, image masks), as
   * bounds in page coordinates, within their clip; none from a layer that is
   * off. Shadings are not pictures. Only to tell how much of a page is a
   * picture: what is in them is not compared but as pixels.
   */
  images: Rect[];
  /**
   * What the file says of text that is drawn as lines, where it does. Where
   * the lines bear it out, the text is compared by it (see lettering.ts); the
   * rest of it serves to name places by (see where/place.ts).
   */
  noted?: NotedText[];
}

/** When a file says it was made and last changed: as written in it, which is not always true. */
export interface FileDates {
  /** ISO 8601, in UTC; null where the file does not say, or says it in a way that cannot be read. */
  created: string | null;
  modified: string | null;
}

export interface ExtractionDocument {
  readonly pages: readonly PageSize[];
  readonly dates: FileDates;
  extract(pageIndex: number): Promise<PageContent>;
  /**
   * The picture of a region of a page as the viewer shows it, on white paper:
   * RGBA, width × height pixels, rows from the top.
   */
  rasterize(region: RasterRegion, width: number, height: number): Promise<Uint8ClampedArray>;
  close(): Promise<void>;
}

export interface ExtractionEngine {
  /** Rejects with PdfOpenError. Takes ownership of `bytes`. */
  open(bytes: Uint8Array): Promise<ExtractionDocument>;
}
