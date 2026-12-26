import type { RenderJob } from '../core/engine';
import type { Rect } from '../core/geometry';
import type { Source } from './source';
import { detailRegion, type Size, type ViewTransform } from './viewMath';

// Long edge of the whole-page base image, in device pixels.
const BASE_MIN_PX = 1024;
const BASE_MAX_PX = 4096;

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

/** What is drawn of the source, and the same without its colours, where it has any. */
interface Picture {
  canvas: HTMLCanvasElement;
  grey: HTMLCanvasElement | null;
}

function discard(...canvases: (HTMLCanvasElement | null | undefined)[]): void {
  for (const canvas of canvases) {
    if (!canvas) continue;
    canvas.remove();
    canvas.width = 0; // frees the backing store right away
    canvas.height = 0;
  }
}

const parts = (picture: Picture | null): HTMLCanvasElement[] =>
  picture ? [picture.canvas, ...(picture.grey ? [picture.grey] : [])] : [];

/** How a source is shown without its colours. */
export interface Greying {
  /** The picture without its colours, null where it has none (see PictureWorker). Takes over the bitmap. */
  grey(picture: ImageBitmap): Promise<ImageBitmap | null>;
  /** Whether the source has colours, each time more of it is known. */
  onColour(has: boolean): void;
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
 *
 * With `greying`, each of the two is shown without its colours. The coloured
 * one is kept beside it, so that going from one to the other is instant.
 */
export class PageSurface {
  readonly #paper: HTMLDivElement;
  #source: Source | null = null;
  #base: Picture | null = null;
  #detail: Picture | null = null;
  #baseJob: RenderJob | null = null;
  #detailJob: RenderJob | null = null;
  #visible = true;
  readonly #greying: Greying | null;

  constructor(host: HTMLElement, greying: Greying | null = null) {
    this.#greying = greying;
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
    this.#drawn(canvas, job).then(
      (picture) => {
        if (!picture || this.#baseJob !== job) return discard(canvas, picture?.grey);
        this.#baseJob = null;
        this.#base = picture;
        this.#paper.prepend(...parts(picture));
        this.#greying?.onColour(picture.grey !== null);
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

  /** In its own colours, or without them. */
  setColoured(coloured: boolean): void {
    this.#paper.classList.toggle('is-coloured', coloured);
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
    this.#drawn(canvas, job).then(
      (picture) => {
        if (!picture || this.#detailJob !== job) return discard(canvas, picture?.grey);
        this.#detailJob = null;
        // Swap only now, so the previous detail stays up until this is ready.
        discard(...parts(this.#detail));
        this.#detail = picture;
        this.#paper.append(...parts(picture));
        // Of a part without colours, nothing follows for the rest.
        if (picture.grey) this.#greying?.onColour(true);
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

  /** The picture once it is drawn, and without its colours; null if that was called off. */
  async #drawn(canvas: HTMLCanvasElement, job: RenderJob): Promise<Picture | null> {
    if (!(await job.done)) return null;
    let bitmap: ImageBitmap | null = null;
    try {
      bitmap = (await this.#greying?.grey(await createImageBitmap(canvas))) ?? null;
    } catch (error) {
      // Closed in the meantime; or else the page in its colours is better than none.
      if (this.#source) console.error(error);
    }
    if (!bitmap) return { canvas, grey: null };
    const grey = document.createElement('canvas');
    grey.width = bitmap.width;
    grey.height = bitmap.height;
    grey.style.cssText = canvas.style.cssText;
    grey.className = 'without-colours';
    canvas.className = 'with-colours';
    grey.getContext('bitmaprenderer')!.transferFromImageBitmap(bitmap);
    return { canvas, grey };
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
    discard(...parts(this.#base), ...parts(this.#detail));
    this.#base = null;
    this.#detail = null;
    this.#source?.release();
    this.#source = null;
  }
}
