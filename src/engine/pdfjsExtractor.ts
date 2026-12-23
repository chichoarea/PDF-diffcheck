import type { PDFDocumentProxy, getDocument } from 'pdfjs-dist';
import type {
  ExtractionDocument,
  ExtractionEngine,
  FileDates,
  PageContent,
  PageSize,
  RawText,
  RasterRegion,
} from '../core/engine';
import { toOpenError } from './openError';
import { datesOf, type PdfDateReader } from './pdfjsDates';
import { contextOfItems, interpretOperators, type OpsTable } from './pdfjsGraphics';
import { notedTexts, type PdfjsAnnotation } from './pdfjsNoted';
import { toRawText, type PdfjsTextItem, type PdfjsTextStyle, type TextGeometry } from './pdfjsText';

type GetDocument = typeof getDocument;
type InitParameters = Exclude<Parameters<GetDocument>[0], string | URL | ArrayBuffer | ArrayBufferView>;

/** The parts of pdf.js that are used; they are imported per environment. */
export interface PdfjsApi {
  getDocument: GetDocument;
  /** Operator name → code. */
  OPS: OpsTable;
  /** Reads the dates of the document information dictionary. */
  PDFDateString: PdfDateReader;
}

/** pdf.js's canvas factory, as far as it is used here. */
interface CanvasFactory {
  create(width: number, height: number): CanvasAndContext;
  destroy(target: CanvasAndContext): void;
}
interface CanvasAndContext {
  canvas: unknown;
  context: {
    getImageData(x: number, y: number, width: number, height: number): { data: Uint8ClampedArray };
  };
}

// pdf.js's AnnotationMode.DISABLE: annotations are not part of the drawing.
const WITHOUT_ANNOTATIONS = 0;
// Painted on top of everything: nothing can be said to hide it.
const UNPLACED = { order: Number.MAX_SAFE_INTEGER, layerOn: true, clip: -1, invisible: false };

/**
 * Where this environment keeps pdf.js's data files, and (in a browser Worker)
 * the parse worker to use. Called once per opened document.
 */
export type ExtractorSetup = () => {
  params: Partial<InitParameters>;
  /** Runs after the document is closed, e.g. to stop a worker. */
  dispose?: () => void;
};

/**
 * pdf.js keeps what it loaded for a page (fonts above all) until the document
 * is told to let go; over a few hundred pages that grows to a gigabyte. So
 * every so many pages it is told to.
 */
const CLEANUP_EVERY = 24;

class PdfjsExtractionDocument implements ExtractionDocument {
  readonly pages: readonly PageSize[];
  readonly dates: FileDates;
  readonly #doc: PDFDocumentProxy;
  readonly #ops: OpsTable;
  readonly #dispose: (() => void) | undefined;
  #layers: ReturnType<PDFDocumentProxy['getOptionalContentConfig']> | null = null;
  /** What is being done to the document: one thing at a time. */
  #queue: Promise<unknown> = Promise.resolve();
  #sinceCleanup = 0;

  constructor(
    doc: PDFDocumentProxy,
    ops: OpsTable,
    pages: PageSize[],
    dates: FileDates,
    dispose: (() => void) | undefined,
  ) {
    this.#doc = doc;
    this.#ops = ops;
    this.pages = pages;
    this.dates = dates;
    this.#dispose = dispose;
  }

  /**
   * Runs one after the other whatever is asked of the document, so that the
   * clean-up never falls into the middle of a page being read or drawn.
   */
  #inTurn<T>(work: () => Promise<T>): Promise<T> {
    const run = async () => {
      try {
        return await work();
      } finally {
        if (++this.#sinceCleanup >= CLEANUP_EVERY) {
          this.#sinceCleanup = 0;
          await this.#doc.cleanup().catch(() => {});
        }
      }
    };
    const result = this.#queue.then(run, run);
    this.#queue = result.catch(() => {});
    return result;
  }

  extract(pageIndex: number): Promise<PageContent> {
    return this.#inTurn(() => this.#extract(pageIndex));
  }

  rasterize(region: RasterRegion, width: number, height: number): Promise<Uint8ClampedArray> {
    return this.#inTurn(() => this.#rasterize(region, width, height));
  }

  async #extract(pageIndex: number): Promise<PageContent> {
    const page = await this.#doc.getPage(pageIndex + 1);
    try {
      const viewport = page.getViewport({ scale: 1 }).transform as number[];
      this.#layers ??= this.#doc.getOptionalContentConfig();
      const [content, operators, layers, annotations] = await Promise.all([
        // Raw strings: Unicode normalisation is the pipeline's job (NFKC).
        page.getTextContent({ disableNormalization: true }),
        page.getOperatorList({ annotationMode: WITHOUT_ANNOTATIONS }),
        this.#layers,
        // Only for what is noted beside a drawing: a page reads without it.
        page.getAnnotations().catch(() => []) as Promise<PdfjsAnnotation[]>,
      ]);

      const graphics = interpretOperators(operators, this.#ops, viewport, (group) =>
        layers.isVisible(group as Parameters<typeof layers.isVisible>[0]),
      );

      const styles = content.styles as Record<string, PdfjsTextStyle>;
      const lines: TextGeometry[] = [];
      for (const item of content.items) {
        if ('str' in item) lines.push(toRawText(item as PdfjsTextItem, styles[item.fontName], viewport));
      }
      // Text positions come from the text content, how each run was painted
      // and where in it each character stands from the operator list; the two
      // are matched by their characters.
      const contexts = contextOfItems(lines, graphics.runs);
      let unplacedTexts = 0;
      const texts: RawText[] = lines.map(({ length: _, ...text }, i) => {
        const context = contexts[i];
        if (!context && text.str.trim() !== '') unplacedTexts++;
        return { ...text, ...(context ?? UNPLACED) };
      });
      const noted = notedTexts(annotations, viewport);
      return { texts, paths: graphics.paths, clips: graphics.clips, unplacedTexts, images: graphics.images, ...(noted.length > 0 ? { noted } : {}) };
    } finally {
      page.cleanup();
    }
  }

  async #rasterize(region: RasterRegion, width: number, height: number): Promise<Uint8ClampedArray> {
    const page = await this.#doc.getPage(region.pageIndex + 1);
    // The document's own canvas factory: an OffscreenCanvas in a browser
    // Worker, a native canvas in Node.
    const factory = this.#doc.canvasFactory as CanvasFactory;
    const target = factory.create(width, height);
    const scaleY = region.scaleY ?? region.scale;
    try {
      // Drawn as the viewer draws it (annotations included), on white.
      await page.render({
        canvas: target.canvas as never,
        canvasContext: target.context as never,
        viewport: page.getViewport({ scale: region.scale }),
        // Applied after the viewport: stretches downwards where asked, and
        // brings the region's corner to the origin.
        transform: [1, 0, 0, scaleY / region.scale, -region.x * region.scale, -region.y * scaleY],
      }).promise;
      return target.context.getImageData(0, 0, width, height).data;
    } finally {
      factory.destroy(target);
      page.cleanup();
    }
  }

  async close(): Promise<void> {
    try {
      await this.#queue;
      await this.#doc.loadingTask.destroy();
    } finally {
      this.#dispose?.();
    }
  }
}

/**
 * Extraction through pdf.js. pdf.js itself is passed in because its entry
 * point differs by environment (browser Worker, Node), while this code does
 * not.
 */
export function createPdfjsExtractor(pdfjs: PdfjsApi, setup: ExtractorSetup): ExtractionEngine {
  return {
    async open(bytes) {
      const { params, dispose } = setup();
      const task = pdfjs.getDocument({ ...params, data: bytes });
      try {
        const doc = await task.promise;
        const pages: PageSize[] = [];
        for (let n = 1; n <= doc.numPages; n++) {
          const page = await doc.getPage(n);
          const { width, height } = page.getViewport({ scale: 1 });
          pages.push({ width, height });
        }
        return new PdfjsExtractionDocument(doc, pdfjs.OPS, pages, await datesOf(doc, pdfjs.PDFDateString), dispose);
      } catch (error) {
        await task.destroy().catch(() => {});
        dispose?.();
        throw toOpenError(error);
      }
    },
  };
}
