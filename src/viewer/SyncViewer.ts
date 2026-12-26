import type { Rect, Similarity } from '../core/geometry';
import { applyToRect } from '../core/geometry';
import { Glide, stillness } from './glide';
import { listenGestures, pointIn } from './gestures';
import { MarkerLayer, type Found } from './MarkerLayer';
import { pickMarker, type Marker } from './markers';
import { PageSurface, type Greying } from './PageSurface';
import type { Source } from './source';
import {
  centerOf,
  clampPan,
  composeView,
  fitTransform,
  focusCenter,
  panBy,
  toPagePoint,
  viewFromCenter,
  wheelFactor,
  zoomAt,
  type Size,
  type ViewCenter,
  type ViewTransform,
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
const PICK_SLOP_PX = 5;
const NONE_FOUND: Found = { places: [], at: -1 };

/**
 * One or more panes of equal size sharing a single view, so zoom and pan are
 * always in step. Wheel zooms about the cursor, drag pans, double-click fits.
 * (A document to be read is another matter: see DocumentViewer.)
 * Each pane holds layers (a page or an overlay, with its markers) placed in
 * one shared frame, which is how an old page lines up with the new one.
 */
export class SyncViewer {
  readonly #panes: Pane[];
  readonly #onPick: (id: string, event: PointerEvent) => void;
  readonly #greying: ((picture: ImageBitmap) => Promise<ImageBitmap | null>) | null;
  readonly #onColour: (has: boolean) => void;
  readonly #glide = new Glide((at) => this.#setView(viewFromCenter(at, this.#paneSize)));
  #coloured = false;
  readonly #resizeObserver: ResizeObserver;
  readonly #abort = new AbortController();
  #paneSize: Size = { width: 0, height: 0 };
  #view: ViewTransform = { scale: 1, tx: 0, ty: 0 };
  /** True while the view is the automatic fit, so resizing re-fits it. */
  #fitted = true;
  #settleTimer: ReturnType<typeof setTimeout> | undefined;
  #selected: string | null = null;
  #picked: ReadonlySet<string> = new Set();
  /** Applied once the panes have a size. */
  #pending: { center: ViewCenter | null; focus: Rect | null } | null = null;

  /**
   * `grey`: the pages are shown without their colours, unless `setColoured`
   * says otherwise. `onColour` says whether what is shown has any.
   */
  constructor(
    panes: HTMLElement[],
    options: {
      /** A marker pressed, with the click that did: the keys held are the reader's. */
      onPick: (id: string, event: PointerEvent) => void;
      grey?: (picture: ImageBitmap) => Promise<ImageBitmap | null>;
      onColour?: (has: boolean) => void;
    },
  ) {
    this.#panes = panes.map((el) => ({ el, layers: [], active: 0 }));
    this.#onPick = options.onPick;
    this.#greying = options.grey ?? null;
    this.#onColour = options.onColour ?? (() => {});
    for (const pane of this.#panes) this.#listen(pane);

    const first = panes[0]!;
    // Known at once, not with the observer's first call: what is shown now has its place now.
    this.#paneSize = { width: first.clientWidth, height: first.clientHeight };
    this.#resizeObserver = new ResizeObserver(() => {
      const size = { width: first.clientWidth, height: first.clientHeight };
      if (size.width === this.#paneSize.width && size.height === this.#paneSize.height) return;
      const before = this.#paneSize;
      this.#paneSize = size;
      if (size.width === 0) return;
      if (before.width === 0) this.#showAll();
      else if (this.#fitted) this.fit();
      else this.#setView(this.#view);
    });
    this.#resizeObserver.observe(first);
  }

  /**
   * One entry per pane. Shows the pages fitted to the pane, or — to carry a
   * view over from before — centred as `center` says.
   */
  show(contents: PaneContent[], center: ViewCenter | null = null): void {
    this.#glide.stop();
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
    this.#pending = { center, focus: null };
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

  /** The words looked for, in the same shape as the contents. */
  setFound(found: (Found | null)[][]): void {
    this.#panes.forEach((pane, i) => {
      pane.layers.forEach((layer, j) => layer.marks.setFound(found[i]?.[j] ?? NONE_FOUND));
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

  /** All of the page again, and from now on whenever the panes change their size. */
  fit(): void {
    this.#glide.stop();
    this.#fitted = true;
    this.#apply(this.#fitView());
  }

  /** Larger or smaller about the middle of the pane, by key. */
  zoomBy(factor: number): void {
    if (this.#paneSize.width === 0) return;
    this.#glide.stop();
    this.#move(zoomAt(this.#view, { x: this.#paneSize.width / 2, y: this.#paneSize.height / 2 }, factor));
  }

  #fitView(): ViewTransform {
    return fitTransform(this.#extent(), this.#paneSize);
  }

  /** Brings `target` (shared-frame coordinates) to the middle, with context. */
  focus(target: Rect, animate: boolean): void {
    if (this.#paneSize.width === 0) {
      if (this.#pending) this.#pending.focus = target;
      return;
    }
    this.#glide.stop();
    const to = focusCenter(target, this.#paneSize, this.#fitView().scale);
    this.#fitted = false;
    if (!animate || stillness()) this.#setView(viewFromCenter(to, this.#paneSize));
    else this.#glide.go(centerOf(this.#view, this.#paneSize), to);
  }

  /** The current view, to hand to the next `show`; null while it is the fit. */
  get center(): ViewCenter | null {
    if (this.#fitted || this.#paneSize.width === 0) return null;
    return centerOf(this.#view, this.#paneSize);
  }

  destroy(): void {
    this.#glide.stop();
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

  /** The reader moves what is shown. */
  #move(view: ViewTransform): void {
    this.#fitted = false;
    this.#setView(view);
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
    el.addEventListener(
      'wheel',
      (event) => {
        event.preventDefault();
        this.#glide.stop();
        // Panes are the same size, so a point in one pane is the same page
        // position in the others: pane-local coordinates are all we need.
        this.#move(zoomAt(this.#view, pointIn(el, event), wheelFactor(event)));
      },
      { passive: false, signal },
    );

    listenGestures(
      el,
      {
        onStart: () => this.#glide.stop(),
        onPan: (dx, dy) => this.#move(panBy(this.#view, dx, dy)),
        onZoom: (factor, at) => this.#move(zoomAt(this.#view, at, factor)),
        onClick: (at, event) => this.#pick(pane, at, event),
      },
      signal,
    );

    el.addEventListener('dblclick', () => this.fit(), { signal });
  }
}
