/// <reference lib="webworker" />
import { OPS, PDFDateString, PDFWorker, getDocument } from 'pdfjs-dist';
import parseWorkerSrc from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { PdfOpenError } from '../core/engine';
import { FlowTimeoutError } from '../core/flow/diff';
import { runPipeline } from '../core/pipeline';
import { createPdfjsExtractor } from '../engine/pdfjsExtractor';
import { NoFilterFactory, OffscreenCanvasFactory } from '../engine/workerCanvas';
import type { PipelineEvent, PipelineRequest } from './protocol';
import { startWorker } from './spawn';

// The whole comparison runs here, off the main thread: bytes in, Report out.
// pdf.js parses in a worker of its own, nested under this one. Both are
// started from blob: URLs, so that the page's policy holds in them (see spawn.ts).

declare const self: DedicatedWorkerGlobalScope;

const send = (event: PipelineEvent) => self.postMessage(event);

self.onmessage = async ({ data }: MessageEvent<PipelineRequest>) => {
  if (data.type !== 'run') return;
  const asset = (dir: string) => new URL(`${dir}/`, data.assetBase).href;

  const engine = createPdfjsExtractor({ getDocument, OPS, PDFDateString }, () => {
    const parser = startWorker(parseWorkerSrc, import.meta.url);
    const worker = PDFWorker.create({ port: parser });
    return {
      params: {
        worker,
        // Without this pdf.js resolves URLs against `document`, which a
        // Worker does not have.
        useWorkerFetch: true,
        cMapUrl: asset('cmaps'),
        cMapPacked: true,
        standardFontDataUrl: asset('standard_fonts'),
        wasmUrl: asset('wasm'),
        iccUrl: asset('iccs'),
        // For the pixel comparison: pages are drawn here, on OffscreenCanvas.
        // Glyphs are drawn as paths, since a Worker has no document to load
        // fonts into; both versions are drawn the same way.
        CanvasFactory: OffscreenCanvasFactory,
        FilterFactory: NoFilterFactory,
        disableFontFace: true,
      },
      dispose: () => {
        worker.destroy();
        parser.terminate();
      },
    };
  });

  try {
    const report = await runPipeline(
      data.old,
      data.new,
      {
        engine,
        tool: { name: 'pdf-sabun', version: __APP_VERSION__ },
        now: () => new Date(),
        mode: data.mode,
      },
      {
        onOpen: (dates) => send({ type: 'opened', dates }),
        onKind: (recognized) => send({ type: 'kind', recognized }),
        // The page asks its user, and starts over with the answer: this run ends here, waiting.
        onUnsure: () => {
          send({ type: 'ask' });
          return new Promise<never>(() => undefined);
        },
        onRead: (done, total) => send({ type: 'reading', done, total }),
        onStart: (pairs) => send({ type: 'started', pairs: [...pairs] }),
        onPage: (page, items, repeated, absorbed) => send({ type: 'page', page, items, repeated, absorbed }),
      },
    );
    send({ type: 'done', report });
  } catch (error) {
    send({
      type: 'error',
      reason:
        error instanceof PdfOpenError
          ? error.reason
          : error instanceof FlowTimeoutError
            ? 'timeout'
            : 'internal',
      message: error instanceof Error ? error.message : String(error),
    });
  }
};
