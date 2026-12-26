import type { PdfDocument, RenderJob } from '../core/engine';
import type { Rect } from '../core/geometry';
import { unionRect } from '../core/geometry';
import type { PlacedApart } from '../core/apart';
import { registerRect, type Registration } from '../core/registration';
import type { Palette } from '../core/overlay';
import type { PictureWorker } from './PictureWorker';
import { registeredRegionOnPage, type RenderWindow } from './viewMath';

type Doc = PdfDocument<HTMLCanvasElement>;

/** Something a PageSurface can show: it paints any part of itself on request. */
export interface Source {
  /** What it covers, in the coordinates its layer uses (points). */
  readonly bounds: Rect;
  /** Paints the window into the canvas, whose size the caller has set. */
  render(canvas: HTMLCanvasElement, window: RenderWindow): RenderJob;
  /** Lets go of what was kept for rendering. */
  release(): void;
}

export interface PageRef {
  doc: Doc;
  pageIndex: number;
}

/** One page of one document, in its own page coordinates. */
export function pageSource({ doc, pageIndex }: PageRef): Source {
  const page = doc.pages[pageIndex];
  if (!page) throw new RangeError(`No page ${pageIndex}`);
  return {
    bounds: { x: 0, y: 0, width: page.width, height: page.height },
    render: (canvas, window) => doc.render(canvas, { pageIndex, ...window }),
    release: () => doc.release(pageIndex),
  };
}

function free(canvas: HTMLCanvasElement): void {
  canvas.width = 0;
  canvas.height = 0;
}

/**
 * 重ね: the old and the new page on one sheet, in the new page's coordinates.
 * Both are rendered onto the same pixel grid and handed to the worker,
 * which colours what only one of them has.
 *
 * @param registration old page coordinates → new page coordinates, as the
 *   pages were compared: a sheet plotted a little wider than it is high
 *   lines up all over, not just in the middle.
 * @param apart the figures that were compared by themselves: each is drawn as
 *   that was, or all of it would be coloured and what changed in it not seen.
 * @param palette the colours for what only one of the two has.
 */
export function overlaySource(
  older: PageRef,
  registration: Registration,
  newer: PageRef,
  pictures: PictureWorker,
  apart: readonly PlacedApart[] = [],
  palette: Palette,
): Source {
  const oldPage = pageSource(older);
  const newPage = pageSource(newer);
  return {
    bounds: unionRect(newPage.bounds, registerRect(registration, oldPage.bounds)),

    render(canvas, window) {
      const scratch = () => {
        const c = document.createElement('canvas');
        c.width = canvas.width;
        c.height = canvas.height;
        return c;
      };
      const oldCanvas = scratch();
      const newCanvas = scratch();
      /** An area in the pixels of the picture; those side by side share none and leave none between them. */
      const inPixels = (area: Rect): [number, number, number, number] => {
        const [x0, x1] = [area.x, area.x + area.width].map((x) => Math.round((x - window.x) * window.scale)) as [number, number];
        const [y0, y1] = [area.y, area.y + area.height].map((y) => Math.round((y - window.y) * window.scale)) as [number, number];
        return [x0, y0, x1 - x0, y1 - y0];
      };
      const isSeen = (area: Rect) => {
        const [x, y, w, h] = inPixels(area);
        return x < canvas.width && y < canvas.height && x + w > 0 && y + h > 0;
      };
      // Only those that are to be seen.
      const figures = apart
        .map(({ registration: r, old }) => ({ r, areas: old.map((area) => registerRect(r, area)).filter(isSeen) }))
        .filter(({ areas }) => areas.length > 0)
        .map((figure) => ({ ...figure, canvas: scratch() }));
      const jobs = [
        oldPage.render(oldCanvas, registeredRegionOnPage(window, registration)),
        newPage.render(newCanvas, window),
        ...figures.map(({ r, canvas: own }) => oldPage.render(own, registeredRegionOnPage(window, r))),
      ];
      /** The old page, each figure where it is now and not where it was. */
      const placed = (): HTMLCanvasElement => {
        if (apart.length === 0) return oldCanvas;
        const whole = scratch();
        const context = whole.getContext('2d')!;
        context.drawImage(oldCanvas, 0, 0);
        context.fillStyle = '#fff';
        for (const { old } of apart) for (const area of old) context.fillRect(...inPixels(registerRect(registration, area)));
        // What the sheet has there itself shows through.
        context.globalCompositeOperation = 'darken';
        for (const { areas, canvas: own } of figures) {
          context.save();
          context.beginPath();
          for (const area of areas) context.rect(...inPixels(area));
          context.clip();
          context.drawImage(own, 0, 0);
          context.restore();
        }
        return whole;
      };
      let cancelled = false;

      const compose = async (): Promise<boolean> => {
        const finished = await Promise.all(jobs.map((job) => job.done));
        if (cancelled || finished.includes(false)) return false;
        const laid = placed();
        const [oldBitmap, newBitmap] = await Promise.all([
          createImageBitmap(laid),
          createImageBitmap(newCanvas),
        ]);
        if (laid !== oldCanvas) free(laid);
        if (cancelled) {
          oldBitmap.close();
          newBitmap.close();
          return false;
        }
        const picture = await pictures.compose(oldBitmap, newBitmap, palette);
        if (cancelled) {
          picture.close();
          return false;
        }
        canvas.getContext('bitmaprenderer')!.transferFromImageBitmap(picture);
        return true;
      };
      const done = compose().finally(() => {
        free(oldCanvas);
        free(newCanvas);
        for (const { canvas: own } of figures) free(own);
      });
      return {
        done,
        cancel: () => {
          cancelled = true;
          for (const job of jobs) job.cancel();
        },
      };
    },

    release() {
      oldPage.release();
      newPage.release();
    },
  };
}
