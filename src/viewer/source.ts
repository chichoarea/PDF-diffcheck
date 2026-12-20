import type { PdfDocument, RenderJob } from '../core/engine';
import type { Rect } from '../core/geometry';
import { unionRect } from '../core/geometry';
import { registerRect, type Registration } from '../core/registration';
import type { OverlayCompositor } from './OverlayCompositor';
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
 * Both are rendered onto the same pixel grid and handed to the compositor,
 * which colours what only one of them has.
 *
 * @param registration old page coordinates → new page coordinates, as the
 *   pages were compared: a sheet plotted a little wider than it is high
 *   lines up all over, not just in the middle.
 */
export function overlaySource(
  older: PageRef,
  registration: Registration,
  newer: PageRef,
  compositor: OverlayCompositor,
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
      const jobs = [
        oldPage.render(oldCanvas, registeredRegionOnPage(window, registration)),
        newPage.render(newCanvas, window),
      ];
      let cancelled = false;

      const compose = async (): Promise<boolean> => {
        const finished = await Promise.all(jobs.map((job) => job.done));
        if (cancelled || finished.includes(false)) return false;
        const [oldBitmap, newBitmap] = await Promise.all([
          createImageBitmap(oldCanvas),
          createImageBitmap(newCanvas),
        ]);
        if (cancelled) {
          oldBitmap.close();
          newBitmap.close();
          return false;
        }
        const picture = await compositor.compose(oldBitmap, newBitmap);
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
