import type { RenderJob } from '../core/engine';
import type { Rect } from '../core/geometry';
import type { Source } from './source';
import { detailRegion, type Size, type ViewTransform } from './viewMath';

// Long edge of the whole-page base image, in device pixels.
const BASE_MIN_PX = 1024;
const BASE_MAX_PX = 4096;

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

function discard(canvas: HTMLCanvasElement | null): void {
  if (!canvas) return;
  canvas.remove();
  canvas.width = 0; // frees the backing store right away
  canvas.height = 0;
}

/**
 * One source (a page, or the overlay of two) inside one pane, drawn in two
 * layers:
 *
 * - base: the whole of it at roughly fit resolution. It is only ever moved and
 *   scaled with a CSS transform, so zooming and panning stay instant.
 * - detail: just the visible part, rendered at the exact current scale once
 *   the view has come to rest. This is what keeps lines sharp when zoomed in.
 *
 * Both sit inside `paper`, a box of 1 CSS px per PDF point that covers the
 * source's bounds, so a single transform on the paper places everything.
 */
export class PageSurface {
  readonly #paper: HTMLDivElement;
  #source: Source | null = null;
  #base: HTMLCanvasElement | null = null;
  #detail: HTMLCanvasElement | null = null;
  #baseJob: RenderJob | null = null;
  #detailJob: RenderJob | null = null;
  #visible = true;

  constructor(host: HTMLElement) {
    this.#paper = document.createElement('div');
    this.#paper.className = 'paper';
    this.#paper.hidden = true;
    host.append(this.#paper);
  }

  /** What is shown covers this, in the layer's coordinates. */
  get bounds(): Rect | null {
    return this.#source?.bounds ?? null;
  }

  /** Switches to another source (or to nothing) and starts the base render. */
  show(source: Source | null, pane: Size, devicePixelRatio: number): void {
    this.#clear();
    this.#source = source;
    this.#paper.hidden = !source || !this.#visible;
    if (!source) return;

    const { bounds } = source;
    this.#paper.style.width = `${bounds.width}px`;
    this.#paper.style.height = `${bounds.height}px`;

    const longEdge = Math.max(bounds.width, bounds.height);
    const targetPx = clamp(
      Math.max(pane.width, pane.height) * devicePixelRatio,
      BASE_MIN_PX,
      BASE_MAX_PX,
    );
    const scale = targetPx / longEdge;
    const canvas = document.createElement('canvas');
    canvas.width = Math.ceil(bounds.width * scale);
    canvas.height = Math.ceil(bounds.height * scale);
    canvas.style.width = `${canvas.width / scale}px`;
    canvas.style.height = `${canvas.height / scale}px`;

    const job = source.render(canvas, { scale, x: bounds.x, y: bounds.y });
    this.#baseJob = job;
    job.done.then(
      (finished) => {
        if (!finished || this.#baseJob !== job) return discard(canvas);
        this.#baseJob = null;
        this.#base = canvas;
        this.#paper.prepend(canvas);
      },
      (error: unknown) => {
        discard(canvas);
        if (this.#baseJob === job) console.error(error);
      },
    );
  }

  /** A hidden surface keeps its base image, so showing it again is instant. */
  setVisible(visible: boolean): void {
    this.#visible = visible;
    this.#paper.hidden = !this.#source || !visible;
  }

  /** Cheap: called on every wheel and pointer event. */
  setView(view: ViewTransform): void {
    const local = this.#local(view);
    this.#paper.style.transform = `translate(${local.tx}px, ${local.ty}px) scale(${local.scale})`;
  }

  /** Re-renders the visible part at the exact scale. Call when the view rests. */
  renderDetail(view: ViewTransform, pane: Size, devicePixelRatio: number): void {
    this.#detailJob?.cancel();
    this.#detailJob = null;
    const source = this.#source;
    if (!source) return;
    const { bounds } = source;
    // In paper coordinates: the bounds' corner is the origin.
    const region = detailRegion(this.#local(view), bounds, pane, devicePixelRatio);
    if (!region) return;

    const canvas = document.createElement('canvas');
    canvas.width = region.pxWidth;
    canvas.height = region.pxHeight;
    canvas.style.left = `${region.x}px`;
    canvas.style.top = `${region.y}px`;
    canvas.style.width = `${region.width}px`;
    canvas.style.height = `${region.height}px`;

    const job = source.render(canvas, {
      scale: region.scale,
      x: bounds.x + region.x,
      y: bounds.y + region.y,
    });
    this.#detailJob = job;
    job.done.then(
      (finished) => {
        if (!finished || this.#detailJob !== job) return discard(canvas);
        this.#detailJob = null;
        // Swap only now, so the previous detail stays up until this is ready.
        discard(this.#detail);
        this.#detail = canvas;
        this.#paper.append(canvas);
      },
      (error: unknown) => {
        discard(canvas);
        if (this.#detailJob === job) console.error(error);
      },
    );
  }

  destroy(): void {
    this.#clear();
    this.#paper.remove();
  }

  /** The view for paper coordinates, whose origin is the bounds' corner. */
  #local(view: ViewTransform): ViewTransform {
    const bounds = this.#source?.bounds;
    if (!bounds) return view;
    return {
      scale: view.scale,
      tx: view.tx + bounds.x * view.scale,
      ty: view.ty + bounds.y * view.scale,
    };
  }

  #clear(): void {
    this.#baseJob?.cancel();
    this.#detailJob?.cancel();
    this.#baseJob = null;
    this.#detailJob = null;
    discard(this.#base);
    discard(this.#detail);
    this.#base = null;
    this.#detail = null;
    this.#source?.release();
    this.#source = null;
  }
}
