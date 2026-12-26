import {
  GlobalWorkerOptions,
  InvalidPDFException,
  PDFDateString,
  PasswordException,
  RenderingCancelledException,
  getDocument,
  type PDFDocumentProxy,
  type PDFPageProxy,
} from 'pdfjs-dist';
import rendererSrc from 'pdfjs-dist/build/pdf.renderer.min.mjs?url';
import workerSrc from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import {
  PdfOpenError,
  type FileDates,
  type PageSize,
  type PageText,
  type PdfDocument,
  type PdfEngine,
  type RasterRegion,
  type RenderJob,
} from '../core/engine';
import { workerUrl } from '../worker/spawn';
import { datesOf } from './pdfjsDates';
import { toRawText } from './pdfjsText';

// pdf.js keeps only thin proxies on the main thread: parsing runs in
// pdf.worker, rasterising in pdf.renderer (pdf.js ≥ 6 "worker rendering").
// Both scripts and all data files are bundled and served from our own origin.
// pdf.js starts its workers from these addresses: blob: URLs, so that the
// page's policy holds in them too (see spawn.ts).
GlobalWorkerOptions.workerSrc = workerUrl(workerSrc, import.meta.url);
GlobalWorkerOptions.rendererSrc = workerUrl(rendererSrc, import.meta.url);

const assetUrl = (dir: string) => new URL(`pdfjs/${dir}/`, document.baseURI).href;

class PdfjsDocument implements PdfDocument<HTMLCanvasElement> {
  readonly pages: readonly PageSize[];
  readonly dates: FileDates;
  readonly #doc: PDFDocumentProxy;
  readonly #proxies: PDFPageProxy[];

  constructor(doc: PDFDocumentProxy, proxies: PDFPageProxy[], dates: FileDates) {
    this.#doc = doc;
    this.#proxies = proxies;
    this.dates = dates;
    this.pages = proxies.map((page) => {
      const { width, height } = page.getViewport({ scale: 1 });
      return { width, height };
    });
  }

  render(canvas: HTMLCanvasElement, region: RasterRegion): RenderJob {
    const page = this.#proxies[region.pageIndex];
    if (!page) throw new RangeError(`No page ${region.pageIndex}`);
    const scaleY = region.scaleY ?? region.scale;
    // Same approach as pdf.js's own viewer uses for its detail canvas: a
    // full-page viewport plus a translation, clipped by the canvas bounds.
    // The transform also stretches downwards where asked (see RasterRegion).
    const task = page.render({
      canvas,
      viewport: page.getViewport({ scale: region.scale }),
      transform: [1, 0, 0, scaleY / region.scale, -region.x * region.scale, -region.y * scaleY],
    });
    const done = task.promise.then(
      () => true,
      (error: unknown) => {
        if (error instanceof RenderingCancelledException) return false;
        throw error;
      },
    );
    return { done, cancel: () => task.cancel() };
  }

  async texts(pageIndex: number): Promise<PageText[]> {
    const page = this.#proxies[pageIndex];
    if (!page) throw new RangeError(`No page ${pageIndex}`);
    const { items, styles } = await page.getTextContent({ disableNormalization: true });
    const { transform } = page.getViewport({ scale: 1 });
    return items.flatMap((item) => {
      if (!('str' in item) || item.str === '') return [];
      const { str, bbox, angle, size } = toRawText(item, styles[item.fontName], transform);
      return [{ str, bbox, angle, size }];
    });
  }

  release(pageIndex: number): void {
    this.#proxies[pageIndex]?.cleanup();
  }

  async close(): Promise<void> {
    await this.#doc.loadingTask.destroy();
  }
}

export const pdfjsEngine: PdfEngine<HTMLCanvasElement> = {
  async open(bytes) {
    const task = getDocument({
      data: bytes,
      cMapUrl: assetUrl('cmaps'),
      cMapPacked: true,
      standardFontDataUrl: assetUrl('standard_fonts'),
      wasmUrl: assetUrl('wasm'),
      iccUrl: assetUrl('iccs'),
    });
    try {
      const doc = await task.promise;
      const proxies: PDFPageProxy[] = [];
      for (let n = 1; n <= doc.numPages; n++) proxies.push(await doc.getPage(n));
      return new PdfjsDocument(doc, proxies, await datesOf(doc, PDFDateString));
    } catch (error) {
      void task.destroy();
      if (error instanceof PasswordException) throw new PdfOpenError('encrypted', { cause: error });
      if (error instanceof InvalidPDFException) throw new PdfOpenError('corrupt', { cause: error });
      throw new PdfOpenError('unknown', { cause: error });
    }
  },
};
