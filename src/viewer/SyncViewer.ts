import type { Rect, Similarity } from '../core/geometry';
import { applyToRect } from '../core/geometry';
import { MarkerLayer } from './MarkerLayer';
import { pickMarker, type Marker } from './markers';
import { PageSurface, type Greying } from './PageSurface';
import type { Source } from './source';
import {
  arriveAt,
  centerOf,
  clampPan,
  composeView,
  documentWheel,
  fitTransform,
  fitWidthTransform,
  focusCenter,
  lineCenter,
  interpolateView,
  panBy,
  scrollEnds,
  scrollWithin,
  toPagePoint,
  viewFromCenter,
  wheelDelta,
  wheelFactor,
  zoomAt,
  type Size,
  type ViewCenter,
  type ViewTransform,
  type WheelGesture,
} from './viewMath';

/** Something to show, and where it sits in the frame all panes share. */
export interface LayerContent {
  source: Source;
  /** The source's coordinates → shared frame. The new page is the frame itself. */
  frame: Similarity;
}

/** The layers of one pane. One of them is shown at a time (see setActive). */
export type PaneContent = (LayerContent | null)[];

export interface LayerMarks {
  markers: readonly Marker[];
  dim: boolean;
}

interface Layer {
  content: LayerContent | null;
  surface: PageSurface;
  marks: MarkerLayer;
}

interface Pane {
  el: HTMLElement;
  layers: Layer[];
  active: number;
}

// How long the view must stay still before the sharp re-render starts.
const SETTLE_MS = 140;
// A press that moves less than this is a click on a marker, not a drag.
const CLICK_SLOP_PX = 4;
const PICK_SLOP_PX = 5;
const FOCUS_MS = 240;

const ease = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);

/**
 * One or more panes of equal size sharing a single view, so zoom and pan are
 * always in step. Wheel zooms about the cursor, drag pans, double-click fits.
 * A document read page by page (`onTurn`) scrolls with the wheel instead.
 * Each pane holds layers (a page or an overlay, with its markers) placed in
 * one shared frame, which is how an old page lines up with the new one.
 */
export class SyncViewer {
  readonly #panes: Pane[];
  readonly #onPick: (id: string, event: PointerEvent) => void;
  /** What "fitted" is: all of the page, or its width from the top (a document to read). */
  readonly #fitTo: 'page' | 'width';
  readonly #onTurn: ((step: 1 | -1) => void) | null;
  readonly #greying: ((picture: ImageBitmap) => Promise<ImageBitmap | null>) | null;
  readonly #onColour: (has: boolean) => void;
  #coloured = false;
  readonly #resizeObserver: ResizeObserver;
  readonly #abort = new AbortController();
  #paneSize: Size = { width: 0, height: 0 };
  #view: ViewTransform = { scale: 1, tx: 0, ty: 0 };
  /** True while the view is the automatic fit, so resizing re-fits it. */
  #fitted = true;
  #settleTimer: ReturnType<typeof setTimeout> | undefined;
  #animation = 0;
  #selected: string | null = null;
  #picked: ReadonlySet<string> = new Set();
  /** The turn of the wheel going on, for a document. */
  #gesture: WheelGesture | null = null;
  /** Applied once the panes have a size. */
  #pending: {
    center: ViewCenter | null;
    focus: Rect | null;
    at: 'start' | 'end';
    /** A document's view before: its zoom carries over to the next page. */
    keep: ViewTransform | null;
  } | null = null;

  /**
   * `onTurn`: the panes show a document, read page by page. The wheel scrolls
   * it (Ctrl or ⌘ with the wheel, or a pinch, zooms), and turning the wheel
   * on at the bottom or the top of the page asks for the page after or before.
   *
   * `grey`: the pages are shown without their colours, unless `setColoured`
   * says otherwise. `onColour` says whether what is shown has any.
   */
  constructor(
    panes: HTMLElement[],
    options: {
      /** A marker pressed, with the click that did: the keys held are the reader's. */
      onPick: (id: string, event: PointerEvent) => void;
      fit?: 'page' | 'width';
      onTurn?: (step: 1 | -1) => void;
      grey?: (picture: ImageBitmap) => Promise<ImageBitmap | null>;
      onColour?: (has: boolean) => void;
    },
  ) {
    this.#panes = panes.map((el) => ({ el, layers: [], active: 0 }));
    this.#onPick = options.onPick;
    this.#fitTo = options.fit ?? 'page';
    this.#onTurn = options.onTurn ?? null;
    this.#greying = options.grey ?? null;
    this.#onColour = options.onColour ?? (() => {});
    for (const pane of this.#panes) this.#listen(pane);

    const first = panes[0]!;
    this.#resizeObserver = new ResizeObserver(() => {
      const size = { width: first.clientWidth, height: first.clientHeight };
      if (size.width === this.#paneSize.width && size.height === this.#paneSize.height) return;
      const firstLayout = this.#paneSize.width === 0;
      this.#paneSize = size;
      if (size.width === 0) return;
      if (firstLayout) this.#showAll();
      else if (this.#fitted) this.fit();
      else this.#setView(this.#view);
    });
    this.#resizeObserver.observe(first);
  }

  /**
   * One entry per pane. Shows the pages fitted to the pane, or — to carry a
   * view over from before — centred as `center` says. A document shows the
   * top of the page, or with `at: 'end'` the bottom (the page before, turned
   * to from the top of the one after it), and keeps the zoom it was read at.
   */
  show(contents: PaneContent[], center: ViewCenter | null = null, at: 'start' | 'end' = 'start'): void {
    this.#stopAnimation();
    const keep = this.#fitTo === 'width' && !this.#fitted && this.#paneSize.width > 0 ? this.#view : null;
    const greying = this.#greyingOf(contents);
    this.#panes.forEach((pane, i) => {
      for (const layer of pane.layers) {
        layer.surface.destroy();
        layer.marks.destroy();
      }
      pane.layers = (contents[i] ?? []).map((content) => ({
        content,
        surface: new PageSurface(pane.el, greying),
        marks: new MarkerLayer(pane.el),
      }));
      for (const { surface } of pane.layers) surface.setColoured(this.#coloured);
    });
    this.#pending = { center, focus: null, at, keep };
    if (this.#paneSize.width > 0) this.#showAll();
  }

  /**
   * What these pages are shown without their colours by. One page with
   * colours is enough to say that there are some; that there are none, only
   * once all of them are there, so that what depends on it does not go and
   * come back with each page turned.
   */
  #greyingOf(contents: readonly PaneContent[]): Greying | null {
    const grey = this.#greying;
    if (!grey) return null;
    let open = contents.flat().filter((content) => content !== null).length;
    let found = false;
    const onColour = (has: boolean) => {
      open--;
      if (found) return;
      found = has;
      if (found || open === 0) this.#onColour(found);
    };
    return { grey, onColour };
  }

  /** The pages in their own colours, or without them. */
  setColoured(coloured: boolean): void {
    this.#coloured = coloured;
    for (const pane of this.#panes) for (const { surface } of pane.layers) surface.setColoured(coloured);
  }

  /** Markers per pane and layer, in the same shape as the contents. */
  setMarks(marks: (LayerMarks | null)[][]): void {
    this.#panes.forEach((pane, i) => {
      pane.layers.forEach((layer, j) => {
        const entry = marks[i]?.[j];
        layer.marks.setMarkers(entry?.markers ?? [], entry?.dim ?? false);
      });
    });
  }

  /** The item selected, and those picked to be marked in one go: they stand out alike. */
  setSelected(id: string | null, picked: ReadonlySet<string>): void {
    this.#selected = id;
    this.#picked = picked;
    for (const pane of this.#panes) for (const layer of pane.layers) layer.marks.setSelected(id, picked);
  }

  flash(id: string): void {
    for (const pane of this.#panes) for (const layer of pane.layers) layer.marks.flash(id);
  }

  /** Which layer a pane shows. Does nothing if the pane has no such layer. */
  setActive(paneIndex: number, layerIndex: number): void {
    const pane = this.#panes[paneIndex];
    if (!pane || pane.active === layerIndex) return;
    pane.active = layerIndex;
    this.#applyVisibility(pane);
    const layer = pane.layers[this.#shown(pane)];
    if (layer && this.#paneSize.width > 0) {
      layer.surface.renderDetail(
        composeView(this.#view, layer.content?.frame ?? { scale: 1, dx: 0, dy: 0 }),
        this.#paneSize,
        window.devicePixelRatio,
      );
    }
  }

  fit(): void {
    this.#stopAnimation();
    this.#fitted = true;
    this.#apply(this.#fitView());
  }

  #fitView(): ViewTransform {
    return this.#fitTo === 'width'
      ? fitWidthTransform(this.#extent(), this.#paneSize)
      : fitTransform(this.#extent(), this.#paneSize);
  }

  /** Brings `target` (shared-frame coordinates) to the middle, with context. */
  focus(target: Rect, animate: boolean): void {
    if (this.#paneSize.width === 0) {
      if (this.#pending) this.#pending.focus = target;
      return;
    }
    this.#stopAnimation();
    const fitScale = this.#fitView().scale;
    // A document is read at the width of its page: go to the line, and leave
    // the size of the text alone unless the line would not fit.
    const to =
      this.#fitTo === 'width'
        ? lineCenter(target, this.#extent(), this.#paneSize, Math.max(fitScale, this.#view.scale))
        : focusCenter(target, this.#paneSize, fitScale);
    this.#fitted = false;
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (!animate || reduced) {
      this.#setView(viewFromCenter(to, this.#paneSize));
      return;
    }
    const from = centerOf(this.#view, this.#paneSize);
    const start = performance.now();
    const step = (now: number) => {
      const t = Math.min(1, (now - start) / FOCUS_MS);
      this.#setView(viewFromCenter(interpolateView(from, to, ease(t)), this.#paneSize));
      this.#animation = t < 1 ? requestAnimationFrame(step) : 0;
    };
    this.#animation = requestAnimationFrame(step);
  }

  /** The current view, to hand to the next `show`; null while it is the fit. */
  get center(): ViewCenter | null {
    if (this.#fitted || this.#paneSize.width === 0) return null;
    return centerOf(this.#view, this.#paneSize);
  }

  destroy(): void {
    this.#stopAnimation();
    clearTimeout(this.#settleTimer);
    this.#abort.abort();
    this.#resizeObserver.disconnect();
    for (const pane of this.#panes) {
      for (const layer of pane.layers) {
        layer.surface.destroy();
        layer.marks.destroy();
      }
      pane.layers = [];
    }
  }

  /** The layer a pane really shows: the active one, if it exists. */
  #shown(pane: Pane): number {
    return pane.layers[pane.active] ? pane.active : 0;
  }

  #applyVisibility(pane: Pane): void {
    const shown = this.#shown(pane);
    pane.layers.forEach((layer, j) => {
      layer.surface.setVisible(j === shown);
      layer.marks.setVisible(j === shown);
    });
  }

  #showAll(): void {
    for (const pane of this.#panes) {
      for (const layer of pane.layers) {
        const { content } = layer;
        layer.surface.show(content?.source ?? null, this.#paneSize, window.devicePixelRatio);
        layer.marks.setPage(layer.surface.bounds);
        layer.marks.setSelected(this.#selected, this.#picked);
      }
      this.#applyVisibility(pane);
    }
    const pending = this.#pending;
    this.#pending = null;
    if (pending?.center) {
      this.#fitted = false;
      this.#setView(viewFromCenter(pending.center, this.#paneSize));
    } else if (pending && this.#fitTo === 'width' && (pending.keep || pending.at === 'end')) {
      this.#fitted = false;
      this.#setView(arriveAt(pending.keep ?? this.#fitView(), this.#extent(), this.#paneSize, pending.at));
    } else {
      this.fit();
    }
    if (pending?.focus) this.focus(pending.focus, false);
  }

  /** Everything on screen, in the shared frame: what "fit" has to show. */
  #extent(): Rect {
    let x0 = Infinity;
    let y0 = Infinity;
    let x1 = -Infinity;
    let y1 = -Infinity;
    for (const pane of this.#panes) {
      for (const layer of pane.layers) {
        const bounds = layer.surface.bounds;
        if (!bounds || !layer.content) continue;
        const r = applyToRect(layer.content.frame, bounds);
        x0 = Math.min(x0, r.x);
        y0 = Math.min(y0, r.y);
        x1 = Math.max(x1, r.x + r.width);
        y1 = Math.max(y1, r.y + r.height);
      }
    }
    if (x0 === Infinity) return { x: 0, y: 0, width: 1, height: 1 };
    return { x: x0, y: y0, width: x1 - x0, height: y1 - y0 };
  }

  #setView(view: ViewTransform): void {
    this.#apply(clampPan(view, this.#extent(), this.#paneSize));
  }

  #apply(view: ViewTransform): void {
    this.#view = view;
    for (const pane of this.#panes) {
      for (const layer of pane.layers) {
        if (!layer.content) continue;
        const layerView = composeView(view, layer.content.frame);
        layer.surface.setView(layerView);
        layer.marks.setView(layerView, this.#paneSize);
      }
    }
    clearTimeout(this.#settleTimer);
    this.#settleTimer = setTimeout(() => {
      for (const pane of this.#panes) {
        const layer = pane.layers[this.#shown(pane)];
        if (!layer?.content) continue;
        layer.surface.renderDetail(
          composeView(this.#view, layer.content.frame),
          this.#paneSize,
          window.devicePixelRatio,
        );
      }
    }, SETTLE_MS);
  }

  /** A wheel event on a document: scroll it, or turn the page at its top or bottom. */
  #scroll(event: WheelEvent): void {
    const delta = wheelDelta(event, this.#paneSize);
    const extent = this.#extent();
    const ends = scrollEnds(this.#view, extent, this.#paneSize);
    const { gesture, action } = documentWheel(this.#gesture, event.timeStamp, delta.y, ends);
    this.#gesture = gesture;
    if (action === 'next' || action === 'previous') this.#onTurn!(action === 'next' ? 1 : -1);
    if (action !== 'scroll') return;
    const view = scrollWithin(this.#view, extent, this.#paneSize, delta);
    if (view === this.#view) return;
    this.#fitted = false;
    this.#setView(view);
  }

  #stopAnimation(): void {
    if (this.#animation) cancelAnimationFrame(this.#animation);
    this.#animation = 0;
  }

  #pick(pane: Pane, at: { x: number; y: number }, event: PointerEvent): void {
    const layer = pane.layers[this.#shown(pane)];
    if (!layer?.content) return;
    const layerView = composeView(this.#view, layer.content.frame);
    const id = pickMarker(
      layer.marks.markers,
      toPagePoint(layerView, at),
      PICK_SLOP_PX / layerView.scale,
    );
    if (id !== null) this.#onPick(id, event);
  }

  #listen(pane: Pane): void {
    const { el } = pane;
    const signal = this.#abort.signal;
    // Panes are the same size, so a point in one pane is the same page
    // position in the others: pane-local coordinates are all we need.
    const local = (event: MouseEvent) => {
      const rect = el.getBoundingClientRect();
      return { x: event.clientX - rect.left, y: event.clientY - rect.top };
    };

    el.addEventListener(
      'wheel',
      (event) => {
        event.preventDefault();
        this.#stopAnimation();
        if (this.#onTurn && !event.ctrlKey && !event.metaKey) {
          this.#scroll(event);
          return;
        }
        this.#fitted = false;
        this.#setView(zoomAt(this.#view, local(event), wheelFactor(event)));
      },
      { passive: false, signal },
    );

    let drag: { pointerId: number; x: number; y: number; travelled: number } | null = null;
    el.addEventListener(
      'pointerdown',
      (event) => {
        if (event.button !== 0) return;
        this.#stopAnimation();
        drag = { pointerId: event.pointerId, x: event.clientX, y: event.clientY, travelled: 0 };
        el.setPointerCapture(event.pointerId);
      },
      { signal },
    );
    el.addEventListener(
      'pointermove',
      (event) => {
        if (!drag || event.pointerId !== drag.pointerId) return;
        const dx = event.clientX - drag.x;
        const dy = event.clientY - drag.y;
        if (dx === 0 && dy === 0) return;
        drag.x = event.clientX;
        drag.y = event.clientY;
        drag.travelled += Math.abs(dx) + Math.abs(dy);
        if (drag.travelled < CLICK_SLOP_PX) return;
        el.dataset.dragging = 'true';
        this.#fitted = false;
        this.#setView(panBy(this.#view, dx, dy));
      },
      { signal },
    );
    el.addEventListener(
      'pointerup',
      (event) => {
        if (!drag || event.pointerId !== drag.pointerId) return;
        const click = drag.travelled < CLICK_SLOP_PX;
        drag = null;
        delete el.dataset.dragging;
        if (click) this.#pick(pane, local(event), event);
      },
      { signal },
    );
    el.addEventListener(
      'pointercancel',
      (event) => {
        if (!drag || event.pointerId !== drag.pointerId) return;
        drag = null;
        delete el.dataset.dragging;
      },
      { signal },
    );

    el.addEventListener('dblclick', () => this.fit(), { signal });
  }
}
