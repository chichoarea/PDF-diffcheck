import { useCallback, useEffect, useState } from 'react';
import type { ChangeItem, CompareMode } from '../core/report';
import pipelineWorker from '../worker/pipeline.worker.ts?worker&url';
import type { PipelineEvent, PipelineRequest } from '../worker/protocol';
import { startWorker } from '../worker/spawn';
import {
  EMPTY_COMPARISON,
  applyEvent,
  markExported,
  restoreReviews,
  setReview,
  type Comparison,
} from './comparison';

export interface ComparisonHandle {
  comparison: Comparison;
  /** Sets an item's review status and/or note. */
  review: (id: string, patch: Partial<ChangeItem['review']>) => void;
  /** The Report as it is now has been exported. */
  exported: () => void;
  /** Puts back the marks of a record of an earlier review, by item id (see matchRecord). */
  restore: (reviews: ReadonlyMap<string, ChangeItem['review']>) => void;
}

/**
 * Runs the pipeline for two files in a worker and follows its progress.
 * Starts as soon as it is given the files; a new pair, or the same pair
 * compared another way, starts over.
 */
export function useComparison(older: File, newer: File, mode: CompareMode): ComparisonHandle {
  const [state, setState] = useState<Comparison>(EMPTY_COMPARISON);

  useEffect(() => {
    setState(EMPTY_COMPARISON);
    let live = true;
    const worker = startWorker(pipelineWorker, import.meta.url);
    const fail = () => {
      if (live) setState((s) => applyEvent(s, { type: 'error', reason: 'internal', message: '' }));
    };
    // The pages of a long document are read faster than they can be shown:
    // the count on screen follows once a frame.
    let read: PipelineEvent | null = null;
    let frame = 0;
    worker.onmessage = ({ data }: MessageEvent<PipelineEvent>) => {
      if (!live) return;
      if (data.type === 'reading') {
        read = data;
        frame ||= requestAnimationFrame(() => {
          frame = 0;
          if (live && read) setState((s) => applyEvent(s, read!));
        });
        return;
      }
      setState((s) => applyEvent(s, data));
      if (data.type === 'done' || data.type === 'error') worker.terminate();
    };
    worker.onerror = fail;

    // The files are read again here: the display engine took the first copy.
    Promise.all([older.arrayBuffer(), newer.arrayBuffer()]).then(([oldBuffer, newBuffer]) => {
      if (!live) return;
      const request: PipelineRequest = {
        type: 'run',
        old: { name: older.name, bytes: new Uint8Array(oldBuffer) },
        new: { name: newer.name, bytes: new Uint8Array(newBuffer) },
        mode,
        assetBase: new URL('pdfjs/', document.baseURI).href,
      };
      worker.postMessage(request, [oldBuffer, newBuffer]);
    }, fail);

    return () => {
      live = false;
      cancelAnimationFrame(frame);
      worker.terminate();
    };
  }, [older, newer, mode]);

  const review = useCallback<ComparisonHandle['review']>(
    (id, patch) => setState((s) => setReview(s, id, patch)),
    [],
  );
  const exported = useCallback(() => setState(markExported), []);
  const restore = useCallback<ComparisonHandle['restore']>(
    (reviews) => setState((s) => restoreReviews(s, reviews)),
    [],
  );

  return { comparison: state, review, exported, restore };
}
