import { useCallback, useEffect, useState } from 'react';
import type { ChangeItem, CompareMode, HistoryText } from '../core/report';
import pipelineWorker from '../worker/pipeline.worker.ts?worker&url';
import type { PipelineEvent, PipelineRequest } from '../worker/protocol';
import { startWorker } from '../worker/spawn';
import {
  EMPTY_COMPARISON,
  applyEvent,
  carryReviews,
  markExported,
  restoreReviews,
  setReview,
  setReviews,
  takeHistory,
  writeHistory,
  type Comparison,
} from './comparison';

export interface ComparisonHandle {
  comparison: Comparison;
  /** Sets an item's review status and/or note. */
  review: (id: string, patch: Partial<ChangeItem['review']>) => void;
  /** …of several items in one go, by their ids. */
  reviewAll: (patches: ReadonlyMap<string, Partial<ChangeItem['review']>>) => void;
  /** The Report as it is now has been exported. */
  exported: () => void;
  /** Puts back the marks of a record of an earlier review, by item id, and what it has of the change history (see matchRecord). */
  restore: (reviews: ReadonlyMap<string, ChangeItem['review']>, histories: ReadonlyMap<string, HistoryText>) => void;
  /** What an AI service wrote for the change history (see takeHistory). */
  take: (texts: ReadonlyMap<string, HistoryText>, asked: readonly ChangeItem[]) => void;
  /** What a person writes for it. */
  write: (id: string, patch: Partial<Omit<HistoryText, 'by'>>) => void;
}

/**
 * Runs the pipeline for two files in a worker and follows its progress.
 * Starts as soon as it is given the files; a new pair, or the same pair
 * compared another way, starts over. `left`: what was left of this same
 * comparison on going to the other way of comparing the files, to go on
 * from. Done (or failed), it is taken as it is; else the files are compared
 * again, and its marks come back on their items as they come in.
 */
export function useComparison(older: File, newer: File, mode: CompareMode | 'auto', left: Comparison | null = null): ComparisonHandle {
  // What was left when this began: not what is given later.
  const [from] = useState(left);
  const ended = from !== null && (from.report !== null || from.failed);
  const [state, setState] = useState<Comparison>(() => (ended ? from : EMPTY_COMPARISON));

  useEffect(() => {
    if (ended) return;
    setState(EMPTY_COMPARISON);
    // Each event, with the marks left that its items had.
    const take = (s: Comparison, event: PipelineEvent) => {
      const next = applyEvent(s, event);
      return from ? carryReviews(next, from, s) : next;
    };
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
      setState((s) => take(s, data));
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
  }, [older, newer, mode, from, ended]);

  const review = useCallback<ComparisonHandle['review']>(
    (id, patch) => setState((s) => setReview(s, id, patch)),
    [],
  );
  const reviewAll = useCallback<ComparisonHandle['reviewAll']>(
    (patches) => setState((s) => setReviews(s, patches)),
    [],
  );
  const exported = useCallback(() => setState(markExported), []);
  const restore = useCallback<ComparisonHandle['restore']>(
    (reviews, histories) => setState((s) => restoreReviews(s, reviews, histories)),
    [],
  );
  const take = useCallback<ComparisonHandle['take']>((texts, asked) => setState((s) => takeHistory(s, texts, asked)), []);
  const write = useCallback<ComparisonHandle['write']>((id, patch) => setState((s) => writeHistory(s, id, patch)), []);

  return { comparison: state, review, reviewAll, exported, restore, take, write };
}
