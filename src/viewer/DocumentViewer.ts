import type { PdfDocument } from '../core/engine';
import type { Rect } from '../core/geometry';
import { applyToRect } from '../core/geometry';
import type { FlowPlace, Reading } from './flowPlaces';
import { Glide, stillness } from './glide';
import { isOnControl, listenGestures, pointIn } from './gestures';
import { MarkerLayer, type Found } from './MarkerLayer';
import { pickMarker, type Marker } from './markers';
import { PageSurface, type Greying } from './PageSurface';
import { pageSource } from './source';
import {
  allOfPage,
  arriveAtPage,
  drawOrder,
  drawScale,
  goesAlong,
  nearestPage,
  offTop,
  pageInView,
  pageOf,
  pagesNear,
  singlePage,
  stripOf,
  viewOfPage,
  viewOfStrip,
  type Moved,
  type Strip,
  type StripPage,
} from './strip';
import {
  arriveAt,
  centerOf,
  clampPan,
  documentWheel,
  fitWidthTransform,
  inSight,
  lineCenter,
  onPixels,
  panBy,
  placeAt,
  scrollEnds,
  scrollWithin,
  toPagePoint,
  viewFromCenter,
  viewOfPlace,
  wheelDelta,
  wheelFactor,
  withinPage,
  zoomAt,
  type Point,
  type Size,
  type ViewTransform,
  type WheelGesture,
} from './viewMath';

type Doc = PdfDocument<HTMLCanvasElement>;

/** The markers of a file, by page. */
export type MarksByPage = ReadonlyMap<number, readonly Marker[]>;

/** One of the pages that are there, with its markers. */
interface Sheet {
  on: StripPage;
  surface: PageSurface;
  marks: MarkerLayer;
  /** Some of it is on screen. */
  seen: boolean;
}

// How long the view must stay still before what is not sharp is drawn again.
const SETTLE_MS = 140;
const PICK_SLOP_PX = 5;
/** PageDown: this much of the pane, so that the last lines read are the first ones after it. */
const SCREEN = 0.875;
/** The pages within so many screens of what is on screen are there, drawn before they are scrolled to… */
const AHEAD = 1;
/** …and stay until they are this far away. */
const BEHIND = 1.5;
/** So many pages are drawn at a time: of those on screen, and with one that is not. */
const DRAWN_AT_ONCE = { seen: 2, near: 1 };
/** A page drawn for less than this part of the size it is shown at is drawn again. */
const COARSE = 0.7;
/** An item no further away than so many screens is glided to. */
const GLIDED = 1.5;
/** Page after page: no smaller than this part of the width of the pane. */
const LEAST_ZOOM = 0.25;

const NO_MARKS: MarksByPage = new Map();
const NONE: readonly Marker[] = [];
const NOT_FOUND: Found = { places: [], at: -1 };
const EMPTY: Strip = { pages: [], extent: { x: 0, y: 0, width: 1, height: 1 } };

/**
 * A pane that shows a document to be read: as wide as the pane, scrolled with
 * the wheel (Ctrl or ⌘ with it, or a pinch, zooms). Its pages follow one
 * another (`continuous`), or there is one at a time, and the wheel turned on at
 * its end goes to the next. Both are a strip of pages (see strip.ts), of all
 * of them or of one, so that all else is the same.
 *
 * Only the pages on screen and those near them are there, however many the
 * file has.
 *
 * It says itself which page it shows (`onPage`): what is put into it are
 * places to go to, never the page it is at.
 */
export class DocumentViewer {
  readonly #el: HTMLElement;
  readonly #onPick: (id: string, event: PointerEvent) => void;
  readonly #onPage: (page: number) => void;
  readonly #onMove: () => void;
  readonly #onColour: (has: boolean) => void;
  readonly #grey: (picture: ImageBitmap) => Promise<ImageBitmap | null>;
  readonly #glide = new Glide((at) => this.#setView(viewFromCenter(at, this.#pane)));
  readonly #resizeObserver: ResizeObserver;
  readonly #abort = new AbortController();

  #doc: Doc | null = null;
  #continuous = true;
  #strip: Strip = EMPTY;
  #pane: Size;
  #view: ViewTransform = { scale: 1, tx: 0, ty: 0 };
  /** A page alone: the view is the automatic fit, so resizing fits it again. */
  #fitted = true;
  #page = 0;
  /** Nothing of it was on screen yet: it comes up in place, and is not seen to go there. */
  #unseen = true;
  /** The page that was asked for, as long as the reader has not moved on. */
  #asked: number | null = null;
  /** How far down the pane the reader last moved it; not at all since a page was gone to. */
  #movedBy = 0;
  /** Down (1) or up (-1): the way it was moved last. */
  #way: 1 | -1 = 1;
  /** The turn of the wheel going on, over a page alone. */
  #gesture: WheelGesture | null = null;
  /** Gone to once the pane has a size. */
  #later: (() => void) | null = null;

  readonly #sheets = new Map<number, Sheet>();
  #greying: Greying | null = null;
  /** How many pages are being drawn. */
  #drawing = 0;
  #asksToDraw = false;
  #resting = false;
  #settleTimer: ReturnType<typeof setTimeout> | undefined;

  #marks: MarksByPage = NO_MARKS;
  #dim = false;
  #found: (page: number) => Found | null = () => null;
  #selected: string | null = null;
  #picked: ReadonlySet<string> = new Set();
  #coloured = false;

  constructor(
    el: HTMLElement,
    options: {
      /** A marker pressed, with the click that did: the keys held are the reader's. */
      onPick: (id: string, event: PointerEvent) => void;
      /** Another page is the one shown now, by whatever brought it there. */
      onPage: (page: number) => void;
      /** The reader moved what is shown, by hand or by key; not called for what the page itself asks for (`goTo`, `follow`, `focus`). */
      onMove: () => void;
      /** The pages are shown without their colours, unless `setColoured` says otherwise. */
      grey: (picture: ImageBitmap) => Promise<ImageBitmap | null>;
      /** Whether what is shown has colours. */
      onColour: (has: boolean) => void;
    },
  ) {
    this.#el = el;
    this.#onPick = options.onPick;
    this.#onPage = options.onPage;
    this.#onMove = options.onMove;
    this.#grey = options.grey;
    this.#onColour = options.onColour;
    // Known at once, not with the observer's first call: what is shown now has its place now.
    this.#pane = { width: el.clientWidth, height: el.clientHeight };
    this.#listen();
    this.#resizeObserver = new ResizeObserver(() => this.#resized({ width: el.clientWidth, height: el.clientHeight }));
    this.#resizeObserver.observe(el);
  }

  /** Another file, or the same one read the other way: at the top of a page, as wide as the pane. */
  show(doc: Doc, continuous: boolean, page: number): void {
    this.#glide.stop();
    this.#clear();
    this.#doc = doc;
    this.#continuous = continuous;
    this.#strip = continuous ? stripOf(doc.pages) : EMPTY;
    this.#greying = this.#greyingOf(continuous);
    this.#marks = NO_MARKS;
    this.#found = () => null;
    this.#gesture = null;
    this.#later = null;
    this.#fitted = true;
    this.#unseen = true;
    requestAnimationFrame(() => (this.#unseen = false));
    this.#page = page;
    this.#view = this.#fitView();
    this.#put(page);
  }

  /** The markers of every page; `dim` lowers the contrast of everything else. */
  setMarks(marks: MarksByPage | null, dim: boolean): void {
    this.#marks = marks ?? NO_MARKS;
    this.#dim = dim;
    for (const sheet of this.#sheets.values()) this.#mark(sheet);
  }

  /** The words looked for, on any page. */
  setFound(found: (page: number) => Found | null): void {
    this.#found = found;
    for (const { on, marks } of this.#sheets.values()) marks.setFound(found(on.page) ?? NOT_FOUND);
  }

  /** The item selected, and those picked to be marked in one go: they stand out alike. */
  setSelected(id: string | null, picked: ReadonlySet<string>): void {
    this.#selected = id;
    this.#picked = picked;
    for (const { marks } of this.#sheets.values()) marks.setSelected(id, picked);
  }

  /** The pages in their own colours, or without them. */
  setColoured(coloured: boolean): void {
    this.#coloured = coloured;
    for (const { surface } of this.#sheets.values()) surface.setColoured(coloured);
  }

  flash(id: string): void {
    for (const { marks } of this.#sheets.values()) marks.flash(id);
  }

  /** The page shown, or gone to: the one its number is of. */
  get page(): number {
    return this.#page;
  }

  /** What is on screen, or will be once it has glided there, and the line in the middle of it; null while there is nothing to see. */
  get reading(): Reading | null {
    if (this.#pane.width === 0) return null;
    const view = this.#bound;
    const seen = inSight(view, this.#strip.extent, this.#pane);
    if (!seen) return null;
    const middle = (seen.from + seen.to) / 2;
    const on = nearestPage(this.#strip, middle);
    const own = viewOfPage(view, on);
    return {
      page: on.page,
      from: offTop(on, seen.from),
      to: offTop(on, seen.to),
      scale: own.scale,
      place: placeAt(own, paperOf(on), this.#pane, middle * view.scale + view.ty),
    };
  }

  /** How the reader last moved what is shown. */
  get moved(): Moved {
    const by = this.#movedBy;
    const { start, end } = scrollEnds(this.#view, this.#strip.extent, this.#pane);
    const toEnd = by > 0 ? start && this.#strip.pages[0]?.page === 0 : by < 0 && end && this.#strip.pages.at(-1)?.page === this.#total - 1;
    return { by, toEnd };
  }

  /** The pointer is over it. */
  get hovered(): boolean {
    return this.#el.matches(':hover');
  }

  /** Whether it still stands where `goTo` put it. */
  isAt(at: FlowPlace): boolean {
    if (this.#pane.width === 0 || !pageOf(this.#strip, at.page)) return false;
    const { scale, tx, ty } = this.#clamp(this.#viewOf(at));
    const view = this.#bound;
    return Math.abs(tx - view.tx) < 1 && Math.abs(ty - view.ty) < 1 && Math.abs(scale / view.scale - 1) < 0.001;
  }

  /** To a place on a page, at once; `within`: but with no gap above the first page or below the last. */
  goTo(at: FlowPlace, within = false): void {
    if (this.#waits(() => this.goTo(at, within))) return;
    this.#glide.stop();
    if (!pageOf(this.#strip, at.page)) this.#put(at.page);
    this.#fitted = false;
    this.#movedBy = 0;
    this.#asked = at.named ?? null;
    const there = this.#viewOf(at);
    const view = at.whole ? allOfPage(there, pageOf(this.#strip, at.page)!, this.#pane) : there;
    this.#setView(within ? withinPage(view, this.#strip.extent, this.#pane) : view);
  }

  /** Along with the other file, which was moved: see goesAlong. */
  follow(at: FlowPlace, moved: Moved): void {
    if (this.#pane.width === 0 || !pageOf(this.#strip, at.page)) return this.goTo(at);
    const to = this.#clamp(this.#viewOf(at));
    // As large as it is, too: or it is there at once, as the other one is.
    const how =
      Math.abs(to.scale / this.#view.scale - 1) < 0.001
        ? goesAlong(to.ty - this.#view.ty, moved, this.#pane.height, { gliding: this.#glide.goal !== null, continuous: this.#continuous })
        : 'at once';
    if (how === 'waits') return;
    if (how === 'at once' || stillness()) return this.goTo(at);
    this.#fitted = false;
    this.#asked = null;
    this.#glideTo(to);
  }

  /**
   * Brings a line of a page to the middle, as far as the file goes; or `down`
   * the pane, beside where the other file has it. It is seen to go there,
   * where that is not far.
   */
  focus(page: number, line: Rect, down?: number): void {
    if (this.#waits(() => this.focus(page, line, down))) return;
    this.#glide.stop();
    let glides = !this.#unseen && !stillness();
    if (!pageOf(this.#strip, page)) {
      this.#put(page);
      glides = false;
    }
    // Read at the width of the page: go to the line, and leave the size of
    // the text alone unless the line would not fit.
    const { extent } = this.#strip;
    const scale = Math.max(this.#fitView().scale, this.#view.scale);
    const to = viewFromCenter(lineCenter(applyToRect(pageOf(this.#strip, page)!.frame, line), extent, this.#pane, scale), this.#pane);
    const view =
      down !== undefined
        ? { ...to, ty: to.ty + down - this.#pane.height / 2 }
        : this.#continuous
          ? withinPage(to, extent, this.#pane)
          : to;
    const away = Math.abs(centerOf(view, this.#pane).y - centerOf(this.#view, this.#pane).y) * scale;
    if (this.#continuous && away > GLIDED * this.#pane.height) glides = false;
    this.#fitted = false;
    this.#movedBy = 0;
    this.#asked = page;
    if (glides) this.#glideTo(view);
    else this.#setView(view);
  }

  /** How far down the pane a height on a page is, or will be once it has glided there. */
  downOf(page: number, y: number): number | undefined {
    const on = pageOf(this.#strip, page);
    if (!on || this.#pane.width === 0) return undefined;
    const { scale, ty } = viewOfPage(this.#bound, on);
    return y * scale + ty;
  }

  /** The reader goes to a page: to its top, or its end. */
  turnTo(page: number, at: 'start' | 'end' = 'start'): void {
    if (this.#pane.width === 0 || page < 0 || page >= this.#total || (!this.#continuous && page === this.#page)) return;
    this.#glide.stop();
    this.#put(page, at);
    this.#onMove();
  }

  /** To the beginning of the file, or its end. */
  goToEnd(at: 'start' | 'end'): void {
    const page = at === 'start' ? 0 : this.#total - 1;
    if (this.#continuous || page !== this.#page) return this.turnTo(page, at);
    if (this.#pane.width === 0) return;
    this.#glide.stop();
    this.#move(arriveAt(this.#view, this.#strip.extent, this.#pane, at));
  }

  /** A screen on or back, as PageDown and PageUp do; from the end of a page alone, to the one after it. */
  scrollScreen(step: 1 | -1): void {
    if (this.#pane.width === 0) return;
    const { extent } = this.#strip;
    const ends = scrollEnds(this.#view, extent, this.#pane);
    if (step > 0 ? ends.end : ends.start) return this.#turn(step);
    this.#glide.stop();
    this.#move(scrollWithin(this.#view, extent, this.#pane, { x: 0, y: step * SCREEN * this.#pane.height }));
  }

  /** Larger or smaller about the middle of the pane, by key. */
  zoomBy(factor: number): void {
    if (this.#pane.width === 0) return;
    this.#glide.stop();
    this.#move(this.#zoomed({ x: this.#pane.width / 2, y: this.#pane.height / 2 }, factor));
  }

  /** As wide as the pane again, with the line `down` the pane where it is; without it, the one in the middle. */
  fit(down = this.#pane.height / 2): void {
    if (this.#pane.width === 0) return;
    this.#glide.stop();
    const { extent } = this.#strip;
    const place = { ...placeAt(this.#view, extent, this.#pane, down), across: 0.5, zoom: 1 };
    this.#move(withinPage(viewOfPlace(place, extent, this.#pane), extent, this.#pane));
  }

  destroy(): void {
    this.#glide.stop();
    this.#clear();
    this.#doc = null;
    this.#abort.abort();
    this.#resizeObserver.disconnect();
  }

  get #total(): number {
    return this.#doc?.pages.length ?? 0;
  }

  /** The view as it is, or as it will be once it has glided there. */
  get #bound(): ViewTransform {
    const { goal } = this.#glide;
    return goal ? this.#clamp(viewFromCenter(goal, this.#pane)) : this.#view;
  }

  /** While the pane has no size there is no place to go to: `then` is done once it has. */
  #waits(then: () => void): boolean {
    if (this.#pane.width > 0) return false;
    this.#later = then;
    return true;
  }

  /** A wheel turned on at the end of a page alone, or PageDown there: to the next, or to the end of the one before. */
  #turn(step: 1 | -1): void {
    this.turnTo(this.#page + step, step < 0 ? 'end' : 'start');
  }

  /**
   * To the top of a page, or its end, as large as it was. A page alone is put
   * up in place of the last one; it is fitted, unless the last one was not.
   */
  #put(page: number, at: 'start' | 'end' = 'start'): void {
    this.#movedBy = 0;
    this.#asked = page;
    if (this.#continuous) {
      if (this.#pane.width > 0) this.#setView(arriveAtPage(this.#view, this.#strip, page, this.#pane, at));
      return;
    }
    const keep = this.#fitted ? null : this.#view;
    this.#clear();
    this.#strip = singlePage(this.#doc!.pages, page);
    this.#greying = this.#greyingOf(false);
    if (this.#pane.width === 0) return;
    this.#fitted = !keep && at === 'start';
    this.#setView(this.#fitted ? this.#fitView() : arriveAt(keep ?? this.#fitView(), this.#strip.extent, this.#pane, at));
  }

  #fitView(): ViewTransform {
    return fitWidthTransform(this.#strip.extent, this.#pane);
  }

  /** The view that has a place where it says. */
  #viewOf({ page, place }: FlowPlace): ViewTransform {
    const on = pageOf(this.#strip, page)!;
    const zoom = this.#continuous ? Math.max(LEAST_ZOOM, place.zoom) : place.zoom;
    return viewOfStrip(viewOfPlace({ ...place, zoom }, paperOf(on), this.#pane), on);
  }

  /**
   * A page alone may be moved about as a sheet on a table, as long as some of
   * it stays. Page after page they stay side to side with the pane; a gap
   * above the first page or below the last is there for the file that goes
   * along with another one.
   */
  #clamp(view: ViewTransform): ViewTransform {
    const { extent } = this.#strip;
    const kept = clampPan(view, extent, this.#pane);
    return this.#continuous ? { ...kept, tx: withinPage(kept, extent, this.#pane).tx } : kept;
  }

  #zoomed(at: Point, factor: number): ViewTransform {
    if (!this.#continuous) return zoomAt(this.#view, at, factor);
    const { extent } = this.#strip;
    const least = LEAST_ZOOM * this.#fitView().scale;
    return withinPage(zoomAt(this.#view, at, Math.max(factor, least / this.#view.scale)), extent, this.#pane);
  }

  /** From where it is, or from where it is on its way: what waits for it there is put up at once. */
  #glideTo(view: ViewTransform): void {
    this.#glide.go(centerOf(this.#view, this.#pane), centerOf(view, this.#pane));
    this.#show();
  }

  /** What moves by itself stops where it is. */
  #halt(): void {
    if (!this.#glide.goal) return;
    this.#glide.stop();
    this.#show();
  }

  /** The reader moves what is shown. */
  #move(view: ViewTransform): void {
    const before = this.#view.ty;
    this.#fitted = false;
    this.#asked = null;
    this.#setView(view);
    this.#movedBy = this.#view.ty - before;
    this.#onMove();
  }

  #setView(view: ViewTransform): void {
    const next = this.#clamp(view);
    if (next.ty !== this.#view.ty) this.#way = next.ty < this.#view.ty ? 1 : -1;
    this.#view = next;
    this.#show();
  }

  /** Puts everything where the view has it. Cheap: called for every step of a scroll. */
  #show(): void {
    this.#place();
    this.#name();
    this.#resting = false;
    this.#askToDraw();
    clearTimeout(this.#settleTimer);
    this.#settleTimer = setTimeout(() => this.#settle(), SETTLE_MS);
  }

  /** The pages on screen and near it, each in its place; those left behind are let go of. */
  #place(): void {
    const near = (view: ViewTransform, screens: number) => pagesNear(this.#strip, view, this.#pane, screens * this.#pane.height);
    // Where it glides to, they are drawn by the time it is there.
    const wanted = [...near(this.#view, AHEAD), ...(this.#glide.goal ? near(this.#bound, 0) : [])];
    const kept = new Set([...near(this.#view, BEHIND), ...wanted]);
    for (const [page, sheet] of this.#sheets) {
      if (kept.has(sheet.on)) continue;
      this.#drop(sheet);
      this.#sheets.delete(page);
    }
    const seen = new Set(near(this.#view, 0));
    for (const on of wanted) if (!this.#sheets.has(on.page)) this.#sheets.set(on.page, this.#sheet(on));
    for (const sheet of this.#sheets.values()) {
      const own = this.#ownView(sheet.on);
      sheet.surface.setView(own);
      const isSeen = seen.has(sheet.on);
      if (isSeen) sheet.marks.setView(own, this.#pane);
      if (isSeen === sheet.seen) continue;
      sheet.seen = isSeen;
      sheet.marks.setVisible(isSeen);
      if (!isSeen) sheet.surface.dropDetail();
    }
  }

  /** How a page stands in the pane: on whole pixels, so that what was drawn at this size is sharp while it is moved. */
  #ownView(on: StripPage): ViewTransform {
    return onPixels(viewOfPage(this.#view, on), window.devicePixelRatio);
  }

  /** Says which page is shown, where it is another one now. */
  #name(): void {
    const page = pageInView(this.#bound, this.#strip, this.#pane, this.#asked);
    if (page === this.#page) return;
    this.#page = page;
    this.#onPage(page);
  }

  #sheet(on: StripPage): Sheet {
    const surface = new PageSurface(this.#el, this.#greying);
    surface.setColoured(this.#coloured);
    surface.put(pageSource({ doc: this.#doc!, pageIndex: on.page }));
    const marks = new MarkerLayer(this.#el);
    marks.setVisible(false);
    marks.setPage(on.size);
    marks.setSelected(this.#selected, this.#picked);
    const sheet = { on, surface, marks, seen: false };
    this.#mark(sheet);
    marks.setFound(this.#found(on.page) ?? NOT_FOUND);
    return sheet;
  }

  #mark({ on, marks }: Sheet): void {
    marks.setMarkers(this.#marks.get(on.page) ?? NONE, this.#dim);
  }

  #drop({ surface, marks }: Sheet): void {
    surface.destroy();
    marks.destroy();
  }

  #clear(): void {
    clearTimeout(this.#settleTimer);
    for (const sheet of this.#sheets.values()) this.#drop(sheet);
    this.#sheets.clear();
  }

  /** The pages are drawn once all that is asked for now is there: a file put up and then gone to a place in is drawn at that place. */
  #askToDraw(): void {
    if (this.#asksToDraw) return;
    this.#asksToDraw = true;
    queueMicrotask(() => {
      this.#asksToDraw = false;
      this.#draw();
    });
  }

  /** Draws the pages that are not, a few at a time: those on screen first, then the next ones the way it goes. */
  #draw(): void {
    if (this.#sheets.size === 0) return;
    const seen = inSight(this.#bound, this.#strip.extent, this.#pane) ?? { from: 0, to: 0 };
    const waiting = [...this.#sheets.values()].filter(({ on, surface }) => {
      const { drawnAt } = surface;
      return drawnAt === 0 || (this.#resting && drawnAt < COARSE * this.#drawScale(on));
    });
    for (const page of drawOrder(this.#strip, seen, waiting.map(({ on }) => on.page), this.#way)) {
      const { on, surface, seen: isSeen } = this.#sheets.get(page)!;
      if (this.#drawing >= (isSeen ? DRAWN_AT_ONCE.seen : DRAWN_AT_ONCE.near)) return;
      this.#drawing++;
      void surface.draw(this.#drawScale(on)).finally(() => {
        this.#drawing--;
        this.#askToDraw();
      });
    }
  }

  #drawScale(on: StripPage): number {
    const own = (view: ViewTransform) => viewOfPage(view, on).scale;
    return drawScale(on.size, own(this.#fitView()), own(this.#view), window.devicePixelRatio);
  }

  /** The view has come to rest: what is on screen and was not drawn at this size is drawn at it. */
  #settle(): void {
    const ratio = window.devicePixelRatio;
    for (const { on, surface, seen } of this.#sheets.values()) {
      if (!seen) continue;
      const own = this.#ownView(on);
      if (Math.abs(surface.drawnAt / (own.scale * ratio) - 1) < 1e-5) surface.dropDetail();
      else surface.renderDetail(own, this.#pane, ratio);
    }
    this.#resting = true;
    this.#draw();
  }

  /**
   * What the pages are shown without their colours by. That there are colours
   * is said with the first page that has any. That there are none is only
   * known of a page alone: of a file that is scrolled through there is always
   * more to come, and what depends on it would come and go on the way.
   */
  #greyingOf(continuous: boolean): Greying {
    let found = false;
    const onColour = (has: boolean) => {
      if (found || (continuous && !has)) return;
      found = has;
      this.#onColour(has);
    };
    return { grey: this.#grey, onColour };
  }

  /** The pane has another size: a document stays as wide as it was to the pane, with the same line at the top. */
  #resized(size: Size): void {
    const before = this.#pane;
    if (size.width === before.width && size.height === before.height) return;
    // On its way somewhere: it is there.
    const view = this.#bound;
    this.#glide.stop();
    this.#pane = size;
    if (size.width === 0 || !this.#doc) return;
    const { extent } = this.#strip;
    if (before.width === 0) {
      this.#view = this.#fitView();
      this.#put(this.#page);
      const later = this.#later;
      this.#later = null;
      later?.();
    } else if (this.#fitted && !this.#continuous) this.#setView(this.#fitView());
    else if (size.width !== before.width) this.#setView(viewOfPlace(placeAt(view, extent, before, 0), extent, size));
    else this.#setView(view);
  }

  /** A wheel event: scrolls; or, over a page alone, turns it at its top or bottom. */
  #scroll(event: WheelEvent): void {
    const { extent } = this.#strip;
    const delta = wheelDelta(event, this.#pane);
    if (!this.#continuous) {
      const ends = scrollEnds(this.#view, extent, this.#pane);
      const { gesture, action } = documentWheel(this.#gesture, event.timeStamp, delta.y, ends);
      this.#gesture = gesture;
      if (action === 'next' || action === 'previous') this.#turn(action === 'next' ? 1 : -1);
      if (action !== 'scroll') return;
    }
    const view = scrollWithin(this.#view, extent, this.#pane, delta);
    if (view !== this.#view) this.#move(view);
  }

  #drag(dx: number, dy: number): void {
    this.#move(this.#continuous ? scrollWithin(this.#view, this.#strip.extent, this.#pane, { x: -dx, y: -dy }) : panBy(this.#view, dx, dy));
  }

  #pick(at: Point, event: PointerEvent): void {
    const { page } = nearestPage(this.#strip, toPagePoint(this.#view, at).y);
    const sheet = this.#sheets.get(page);
    if (!sheet) return;
    const own = this.#ownView(sheet.on);
    const id = pickMarker(sheet.marks.markers, toPagePoint(own, at), PICK_SLOP_PX / own.scale);
    if (id !== null) this.#onPick(id, event);
  }

  #listen(): void {
    const el = this.#el;
    const { signal } = this.#abort;
    el.addEventListener(
      'wheel',
      (event) => {
        event.preventDefault();
        this.#halt();
        if (event.ctrlKey || event.metaKey) this.#move(this.#zoomed(pointIn(el, event), wheelFactor(event)));
        else this.#scroll(event);
      },
      { passive: false, signal },
    );
    listenGestures(
      el,
      {
        onStart: () => this.#halt(),
        onPan: (dx, dy) => this.#drag(dx, dy),
        onZoom: (factor, at) => this.#move(this.#zoomed(at, factor)),
        onClick: (at, event) => this.#pick(at, event),
      },
      signal,
    );
    el.addEventListener('dblclick', (event) => !isOnControl(event) && this.fit(pointIn(el, event).y), { signal });
  }
}

/** All of a page, in its own points. */
const paperOf = ({ size }: StripPage): Rect => ({ x: 0, y: 0, ...size });
