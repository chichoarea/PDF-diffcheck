import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { pairPages } from '../core/align';
import type { PdfDocument } from '../core/engine';
import { IDENTITY } from '../core/geometry';
import { reportToCsv } from '../core/exportCsv';
import { itemNumbers } from '../core/order';
import { DEFAULT_PARAMS } from '../core/params';
import { uniform } from '../core/registration';
import {
  isOnPage,
  outlinedPages,
  picturedPages,
  sidePagesOf,
  suggestedMode,
  textlessPages,
  swappedDates,
  type ChangeItem,
  type CompareMode,
  type ReviewStatus,
} from '../core/report';
import { matchRecord } from '../core/resume';
import { NO_FILTER, filterItems, isFiltered, type ListFilter, type Searchable } from '../state/listFilter';
import { listedItems, nextUnreviewed, stepFromPage, stepItem } from '../state/navigation';
import type { Resume, ResumeNote } from '../state/resume';
import type { OrderedBy, ReadySlot } from '../state/slots';
import { useComparison } from '../state/useComparison';
import { flowFocus, flowMarkers } from '../viewer/flowMarkers';
import { markersFor, referenceBox, type Side } from '../viewer/markers';
import { ChangeList } from './ChangeList';
import { DetailBar } from './DetailBar';
import { downloadText } from './download';
import { tellApart } from './fileNames';
import { itemParts, searchText, withNote } from './itemText';
import { Drawing, type FocusRequest, type PageMarks, type PagePair, type ViewMode } from './Drawing';
import { FlowDrawing, type FlowFocusRequest, type FlowMarks } from './FlowDrawing';
import { PageNumber } from './PageNumber';
import { useMessages } from './useMessages';

export interface LoadedPdf {
  file: File;
  /** Opened for display. The pipeline reads the file on its own. */
  display: PdfDocument<HTMLCanvasElement>;
  pages: PdfDocument<HTMLCanvasElement>['pages'];
}

interface Props {
  older: ReadySlot<LoadedPdf>;
  newer: ReadySlot<LoadedPdf>;
  /** The two were chosen together and put in this order by the tool, by what (see orderingSlotsReducer). */
  ordered?: OrderedBy;
  /** How the two are to be compared. */
  mode: CompareMode;
  /** Compare the same two files the other way. */
  onMode: (mode: CompareMode) => void;
  onSwap: () => void;
  /** Back to the empty page. */
  onNew: () => void;
  /** A record of an earlier review to put back once the files are compared, or why a file put in as one was not taken. */
  resume: Resume | null;
  /** It was put back, or is of other files, or was said why not: it is done with. */
  onResumed: (resume: Resume) => void;
}

const isTyping = (target: EventTarget | null) =>
  target instanceof HTMLElement &&
  (target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName));

/** The keys that take back the last verdict, as this computer writes them. */
const UNDO_KEYS = /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent) ? '⌘Z' : 'Ctrl+Z';

/** A verdict given, which can be taken back: on which item, from what, to what. */
interface Verdict {
  id: string;
  before: ReviewStatus;
  status: ReviewStatus;
}

/**
 * The name of one of the two files. Where there is no room for all of it,
 * its beginning is cut short and the part that tells it from the other stays.
 */
function FileName({ name, parts: [head, tail] }: { name: string; parts: [string, string] }) {
  return (
    <span className="file-name" title={name}>
      <span className="file-name-head">{head}</span>
      {tail !== '' && <span className="file-name-tail">{tail}</span>}
    </span>
  );
}

/** States 2 and 3: the drawing right away, the list filling in page by page. */
export function ResultView({ older, newer, ordered, mode: asked, onMode, onSwap, onNew, resume, onResumed }: Props) {
  const t = useMessages();
  const { comparison, review, exported, restore } = useComparison(older.doc.file, newer.doc.file, asked);
  // How the files are really compared: a file without text is compared page
  // by page whatever was asked for, which shows as soon as pages are paired.
  const compareMode: CompareMode = comparison.report?.mode ?? (comparison.pairs ? 'fixed' : asked);
  const flow = compareMode === 'flow';
  const [exportOpen, setExportOpen] = useState(false);
  // Flowing text is read side by side: no page of one file is a page of the other.
  const [picked, setMode] = useState<ViewMode>(asked === 'flow' ? 'side' : 'single');
  const mode: ViewMode = flow && picked === 'overlay' ? 'side' : picked;
  const [flowPages, setFlowPages] = useState({ old: 0, new: 0 });
  const [flowFocusRequest, setFlowFocusRequest] = useState<FlowFocusRequest | null>(null);
  const [pageIndex, setPageIndex] = useState(0);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [showMoved, setShowMoved] = useState(false);
  /** What the reader narrowed the list to: one kind, words. */
  const [filter, setFilter] = useState<ListFilter>(NO_FILTER);
  const [focus, setFocus] = useState<FocusRequest | null>(null);
  const [showOld, setShowOld] = useState(false);
  /** Counts the presses of ページ全体: each one fits the page again. */
  const [fit, setFit] = useState(0);
  /** The verdicts given, last one last, to be taken back one by one. */
  const [verdicts, setVerdicts] = useState<readonly Verdict[]>([]);
  /** The bar under the drawing is folded down to one line. */
  const [folded, setFolded] = useState(false);

  // Until the pipeline has paired the pages by what is on them, show them by
  // page number.
  const provisional = useMemo(
    () => pairPages(older.doc.pages.length, newer.doc.pages.length),
    [older.doc.pages.length, newer.doc.pages.length],
  );
  const pairs = comparison.pairs ?? provisional;
  const pageCount = pairs.length;
  const report = comparison.pages[pageIndex];
  const shown = Math.min(pageIndex, pageCount - 1);
  const page: PagePair = report
    ? {
        index: pageIndex,
        old: report.old,
        new: report.new,
        transform: report.transform,
        registration: report.registration,
      }
    : { index: shown, ...pairs[shown]!, transform: IDENTITY, registration: uniform(IDENTITY) };

  // The pager counts in each file's own page numbers. Only where both files
  // have the page at the same number, and as many pages, is one count enough.
  const number = (at: number | null) => (at === null ? null : at + 1);
  const oldTotal = older.doc.pages.length;
  const newTotal = newer.doc.pages.length;
  const oneCount = page.old !== null && page.old === page.new && oldTotal === newTotal;

  /**
   * The list goes to the group of the page turned to (see turnTo): a new
   * object for each turn.
   */
  const [listPage, setListPage] = useState<{ page: number } | null>(null);

  // In flowing text a move is a change like any other: nothing is folded away.
  const unfiltered = useMemo(
    () => listedItems(comparison.items, showMoved || flow),
    [comparison.items, showMoved, flow],
  );
  // What a search looks in: the item's words, worked out once for each item
  // that is searched, and its note as it is now.
  const keyOf = useMemo(() => {
    const keys = new Map<string, string>();
    return (item: ChangeItem) => {
      let key = keys.get(item.id);
      if (key === undefined) keys.set(item.id, (key = searchText(item, t)));
      return withNote(key, item);
    };
  }, [t]);
  // Each item's number, the same in the list and the CSV: once the
  // comparison is done, when the items no longer change but for their review.
  const done = comparison.report !== null;
  const numbers = useMemo(() => (done ? itemNumbers(comparison.items, compareMode) : null), [done]);
  const search = useMemo<Searchable>(
    () => ({ keyOf, numberOf: numbers ? (item) => numbers.get(item.id) : undefined }),
    [keyOf, numbers],
  );
  // The keys and the verdicts step through what is listed, and the pages
  // show it: a narrowed list narrows all three.
  const listed = useMemo(() => filterItems(unfiltered, filter, search), [unfiltered, filter, search]);
  const filtered = isFiltered(filter);
  const shownIds = useMemo(() => (filtered ? new Set(listed.map((item) => item.id)) : null), [filtered, listed]);
  const listedIds = useMemo(() => new Set(listed.map((item) => item.id)), [listed]);
  /**
   * The selection is shown, and can be marked, only while the list has it:
   * narrowed or folded away, it would be marked unseen. It comes back with
   * the list that has it.
   */
  const isListed = (id: string | null): id is string => id !== null && listedIds.has(id);

  const pageItems = comparison.itemsByPage[pageIndex];
  const marks = useMemo<PageMarks | null>(() => {
    if (!report || !pageItems) return null;
    const shown = shownIds ? pageItems.filter((item) => shownIds.has(item.id)) : pageItems;
    return {
      old: markersFor(shown, report, 'old', { showMoved }),
      new: markersFor(shown, report, 'new', { showMoved }),
    };
  }, [report, pageItems, showMoved, shownIds]);

  // Flowing text: the markers of every page of each file. 単体 has no old
  // page beside the new one, so there the old value is written on the page.
  const flowMarks = useMemo<FlowMarks | null>(() => {
    if (!flow || comparison.report === null) return null;
    const shown = shownIds ? comparison.items.filter((item) => shownIds.has(item.id)) : comparison.items;
    return {
      old: flowMarkers(shown, 'old', { labels: false }),
      new: flowMarkers(shown, 'new', { labels: mode === 'single' }),
    };
  }, [flow, comparison.report === null, comparison.items, mode, shownIds]);

  /** From the list or the keyboard: go to the item on the drawing. */
  const shownPage = useRef(pageIndex);
  shownPage.current = pageIndex;
  const goTo = useCallback(
    (item: ChangeItem) => {
      setSelectedId(item.id);
      if (flow) {
        // Each file goes to its own page: where the text is there, or would be.
        const at = flowFocus(item);
        setFlowPages((pages) => ({ old: at.old?.page ?? pages.old, new: at.new?.page ?? pages.new }));
        setFlowFocusRequest({ id: item.id, old: at.old?.box ?? null, new: at.new?.box ?? null });
        return;
      }
      // The same change on several pages: where it is on the page on screen, if it is there.
      const at = isOnPage(item, shownPage.current) ? shownPage.current : item.page;
      setPageIndex(at);
      const itemPage = comparison.pages[at];
      const rect = itemPage ? referenceBox(item, itemPage) : null;
      // Glide within a page; on another page, arrive already in place.
      if (rect) setFocus({ id: item.id, rect, animate: shownPage.current === at });
    },
    [comparison.pages, flow],
  );

  /**
   * Page by page: to another page, by the pager, its numbers or ←/→. What was
   * selected on the page left behind is let go, so that the bar under the
   * drawing does not speak of a page no longer on screen; the list goes to
   * the page's group, and the keys step on from there.
   */
  const turnTo = (index: number) => {
    const next = Math.max(0, Math.min(pageCount - 1, index));
    if (next === pageIndex) return;
    setPageIndex(next);
    setListPage({ page: next });
    const item = selectedId === null ? undefined : comparison.items.find((other) => other.id === selectedId);
    if (item && !isOnPage(item, next)) setSelectedId(null);
  };
  /** The page where a file has page `n` (from 1), in that file's numbers. */
  const turnToPageOf = (side: 'old' | 'new', n: number) => {
    const index = pairs.findIndex((pair) => pair[side] === n - 1);
    if (index >= 0) turnTo(index);
  };

  /**
   * Flowing text, from a marker on a page: that file stays where it is and
   * the other one goes to the item's place there.
   */
  const pickOnPage = (id: string, side: Side) => {
    setSelectedId(id);
    const item = comparison.items.find((other) => other.id === id);
    if (!item || mode !== 'side') return;
    const other = side === 'old' ? 'new' : 'old';
    const at = flowFocus(item)[other];
    if (!at) return;
    setFlowPages((pages) => ({ ...pages, [other]: at.page }));
    setFlowFocusRequest({ id, old: null, new: null, [other]: at.box });
  };

  // 単体 of flowing text, Space: the old file is shown at the selected item.
  useEffect(() => {
    if (!flow || mode !== 'single') return;
    const item = comparison.items.find((other) => other.id === selectedId);
    if (!item) return;
    const at = flowFocus(item);
    setFlowFocusRequest({ id: item.id, old: at.old?.box ?? null, new: at.new?.box ?? null });
  }, [showOld]);

  /**
   * Marks the selected item, by key or by the buttons under the drawing.
   * 問題なし and 誤検出 then move on to the next open item. 要対応 stays, with
   * the note to be written: what is to be done is mostly said next, and a
   * note written after moving on was the next item's (Enter in the note then
   * moves on). Unreviewed stays: it was given back to look again.
   */
  const [noteNow, setNoteNow] = useState(0);
  const mark = (status: ReviewStatus) => {
    if (!isListed(selectedId)) return;
    const before = comparison.items.find((item) => item.id === selectedId)?.review.status;
    review(selectedId, { status });
    if (before !== undefined && before !== status) {
      setVerdicts((list) => [...list, { id: selectedId, before, status }]);
    }
    if (status === 'rejected') setNoteNow((n) => n + 1);
    if (status !== 'approved' && status !== 'dismissed') return;
    const next = nextUnreviewed(listed, selectedId);
    if (next) goTo(next);
  };
  /** Takes back the last verdict, and goes back to its item. */
  const undo = () => {
    const last = verdicts[verdicts.length - 1];
    if (!last) return;
    setVerdicts((list) => list.slice(0, -1));
    review(last.id, { status: last.before });
    const item = comparison.items.find((other) => other.id === last.id);
    if (item) goTo(item);
  };
  /** To the next item listed that is not reviewed yet: from the selection, or the top of the page on screen. */
  const goNext = () => {
    const next = nextUnreviewed(listed, isListed(selectedId) ? selectedId : null, flow ? undefined : pageIndex);
    if (next) goTo(next);
  };
  // What the button that takes back the last verdict says it does.
  const lastVerdict = verdicts[verdicts.length - 1];
  const lastItem = lastVerdict && comparison.items.find((item) => item.id === lastVerdict.id);
  const undoHint = lastItem
    ? (() => {
        const { body, tail } = itemParts(lastItem, t);
        return t.list.undoHint(t.review[lastVerdict.status], body + tail, UNDO_KEYS);
      })()
    : null;

  // Keyboard. The handler reads the latest state through a ref, so the
  // listeners are attached once.
  const keys = useRef({ listed, selectedId, goTo, mark, flow, pageIndex, turnTo, undo, goNext });
  keys.current = { listed, selectedId, goTo, mark, flow, pageIndex, turnTo, undo, goNext };
  useEffect(() => {
    const step = (delta: 1 | -1) => {
      const { listed, selectedId, goTo, flow, pageIndex } = keys.current;
      // Nothing selected in the list: page by page, from the page on screen.
      const from = selectedId !== null && listed.some((item) => item.id === selectedId);
      const next = from || flow ? stepItem(listed, selectedId, delta) : stepFromPage(listed, pageIndex, delta);
      if (next) goTo(next);
    };
    const turn = (delta: 1 | -1) => {
      const { flow, pageIndex, turnTo } = keys.current;
      if (!flow) turnTo(pageIndex + delta);
    };
    // A key held down repeats: one press is one verdict, or holding A would
    // approve item after item, each the moment it comes up.
    const mark = (status: ReviewStatus, event: KeyboardEvent) => {
      if (!event.repeat) keys.current.mark(status);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (isTyping(event.target)) return;
      // Ctrl+Z, ⌘Z: the last verdict is taken back. In a box, the text's own.
      if ((event.ctrlKey || event.metaKey) && !event.altKey && !event.shiftKey && event.key.toLowerCase() === 'z') {
        if (!event.repeat) keys.current.undo();
        event.preventDefault();
        return;
      }
      if (event.ctrlKey || event.metaKey || event.altKey) return;
      switch (event.key) {
        case 'ArrowDown':
        case 'j':
        case 'J':
          step(1);
          break;
        case 'ArrowUp':
        case 'k':
        case 'K':
          step(-1);
          break;
        case 'ArrowLeft':
          turn(-1);
          break;
        case 'ArrowRight':
          turn(1);
          break;
        case ' ':
          if (!event.repeat) setShowOld(true);
          break;
        case '1':
          setMode('single');
          break;
        case '2':
          setMode('side');
          break;
        case '3':
          if (!keys.current.flow) setMode('overlay');
          break;
        case 'a':
        case 'A':
          mark('approved', event);
          break;
        case 'r':
        case 'R':
          mark('rejected', event);
          break;
        case 'f':
        case 'F':
          mark('dismissed', event);
          break;
        case 'u':
        case 'U':
          mark('unreviewed', event);
          break;
        case 'n':
        case 'N':
          keys.current.goNext();
          break;
        default:
          return;
      }
      event.preventDefault();
    };
    const onKeyUp = (event: KeyboardEvent) => {
      if (event.key !== ' ') return;
      setShowOld(false);
      if (!isTyping(event.target)) event.preventDefault(); // or it would press a focused button
    };
    const release = () => setShowOld(false);
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', release);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', release);
    };
  }, []);

  const running = comparison.report === null && !comparison.failed;
  // Flowing text: the pages read so far, of both files; else the pairs compared.
  const progress = flow
    ? (comparison.reading ?? { done: 0, total: older.doc.pages.length + newer.doc.pages.length })
    : { done: comparison.pages.length, total: pageCount };

  // Marks that were not exported would be lost with the page: ask first.
  useEffect(() => {
    if (!comparison.unsaved) return;
    const ask = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', ask);
    return () => window.removeEventListener('beforeunload', ask);
  }, [comparison.unsaved]);

  // Swapping compares afresh, which drops every mark: ask first, like above.
  const swap = () => {
    if (!comparison.unsaved || window.confirm(t.slot.swapDiscards)) onSwap();
  };
  // So does comparing the other way.
  const switchMode = (next: CompareMode) => {
    if (next === asked) return;
    if (!comparison.unsaved || window.confirm(t.mode.switchDiscards)) onMode(next);
  };
  // So does going back to the empty page.
  const startNew = () => {
    if (!comparison.unsaved || window.confirm(t.newComparison.discards)) onNew();
  };

  // 出力: both files are written here from the Report and from nothing else.
  const finished = comparison.report;
  /** `shown`: the CSV of what the list shows only. */
  const exportAs = (kind: 'json' | 'csv', shown = false) => {
    if (!finished) return;
    // The name says how the files were compared: as documents, figures were not.
    const name = t.export.fileName(
      finished.files.old.name,
      finished.files.new.name,
      t.mode.options[finished.mode].short,
    );
    if (kind === 'json') {
      downloadText(`${name}.json`, 'application/json', `${JSON.stringify(finished, null, 2)}\n`);
      // Only the record can be read back: a CSV does not keep the marks for another day.
      exported();
    } else {
      const csv = reportToCsv(finished, { ...t.csv, status: t.review }, shown ? (item) => listedIds.has(item.id) : undefined);
      downloadText(`${name}${shown ? t.export.shownSuffix : ''}.csv`, 'text/csv;charset=utf-8', csv);
    }
    setExportOpen(false);
  };
  // The list leaves some out (narrowed, or 移動のみ folded): the CSV can be of all, or of those.
  const partial = finished !== null && listed.length !== finished.items.length;
  /** 移動のみ folded away: how many of all are those, which the list does not show at all. */
  const movedFolded = finished === null || flow || showMoved ? 0 : finished.items.filter((item) => item.kind === 'moved').length;
  // A record of an earlier review is matched once the files are compared:
  // every item is there then. One of the same two files the other way round,
  // or compared the other way, is kept for when they are (see App).
  const [resumed, setResumed] = useState<ResumeNote | null>(null);
  const seen = useRef<Resume | null>(null);
  useEffect(() => {
    if (resume === null || seen.current === resume) return;
    if (resume.kind !== 'record') {
      seen.current = resume;
      setResumed(resume);
      onResumed(resume);
      return;
    }
    if (!finished) return;
    seen.current = resume;
    const { name } = resume;
    const outcome = matchRecord(finished, resume.record);
    if (outcome.kind === 'applied') {
      restore(outcome.reviews);
      setResumed({ kind: 'applied', name, applied: outcome.reviews.size, missing: outcome.missing, switched: resume.switched });
    } else {
      setResumed(outcome.kind === 'otherMode' ? { kind: 'otherMode', name, mode: outcome.mode } : { kind: outcome.kind, name });
    }
    if (outcome.kind === 'applied' || outcome.kind === 'otherFiles') onResumed(resume);
  }, [resume, finished, restore, onResumed]);
  // With the record back, the review goes on where it stopped: at the first
  // item still open, from the top of the list. Not where one was chosen
  // meanwhile (items can be marked while the comparison runs). This runs
  // after the render that has the verdicts back, with the list of that render.
  const resumedAt = useRef<ResumeNote | null>(null);
  useEffect(() => {
    if (resumed?.kind !== 'applied' || resumedAt.current === resumed) return;
    resumedAt.current = resumed;
    if (isListed(selectedId)) return;
    const next = nextUnreviewed(listed, null);
    if (next) goTo(next);
    // Once for each record, with what this render has: not again as the list changes.
  }, [resumed]);

  // The files look as if they were made for the other way of comparing: said
  // beside the list, with a way to do so. Never switched on its own. Not
  // where flowing text was asked for and a file has no text for it.
  const noText = asked === 'flow' && finished?.mode === 'fixed';
  const suggestion = useMemo(() => (finished && !noText ? suggestedMode(finished) : null), [finished, noText]);
  // Pages that were not compared as text: as flowing text, those with no text
  // to compare; page by page, those whose text is drawn as shapes.
  const textless = useMemo(() => (finished ? textlessPages(finished) : null), [finished]);
  const outlined = useMemo(() => (finished ? outlinedPages(finished) : null), [finished]);
  const pictured = useMemo(() => (finished ? picturedPages(finished) : null), [finished]);
  // The old file says it is the newer one: said as soon as both are open,
  // before anything is marked, with a way to swap them.
  const dates = finished ? finished.files : comparison.dates;
  const swapped = useMemo(
    () => (dates ? swappedDates(dates, (finished?.params ?? DEFAULT_PARAMS).suggest.swappedAfter) : null),
    [dates, finished?.params],
  );
  const exportRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!exportOpen) return;
    // Closes on Escape and on a press anywhere outside the menu.
    const close = (event: Event) => {
      const away =
        event instanceof KeyboardEvent
          ? event.key === 'Escape'
          : !exportRef.current?.contains(event.target as Node);
      if (away) setExportOpen(false);
    };
    window.addEventListener('pointerdown', close);
    window.addEventListener('keydown', close);
    return () => {
      window.removeEventListener('pointerdown', close);
      window.removeEventListener('keydown', close);
    };
  }, [exportOpen]);

  const selected = isListed(selectedId) ? comparison.items.find((item) => item.id === selectedId) : undefined;
  // The same change on several pages is shown where it is on the page on screen.
  const selectedPage = selected
    ? comparison.pages[isOnPage(selected, pageIndex) ? pageIndex : selected.page]
    : undefined;

  // Two names that differ near their end stay apart when they are cut short.
  const names = tellApart(older.name, newer.name);

  return (
    <div className="result">
      <header className="top-bar">
        <div className="files">
          <span className="file-tag">{t.slot.old}</span>
          <FileName name={older.name} parts={names[0]} />
          <button type="button" className="swap" onClick={swap} aria-label={t.slot.swap} title={t.slot.swap}>
            ⇄
          </button>
          <span className="file-tag">{t.slot.new}</span>
          <FileName name={newer.name} parts={names[1]} />
          <div className="mode-switch" role="group" aria-label={t.mode.label}>
            {(['fixed', 'flow'] as const).map((value) => (
              <button
                key={value}
                type="button"
                aria-pressed={compareMode === value}
                title={`${t.mode.described(t.mode.options[value].title, t.mode.options[value].hint)}\n${t.mode.options[value].compares}`}
                onClick={() => switchMode(value)}
              >
                {t.mode.options[value].short}
              </button>
            ))}
          </div>
        </div>
        {flow ? (
          // Each file is paged on its own, above its page.
          <span />
        ) : (
          <nav className="pager">
            <button
              type="button"
              onClick={() => turnTo(pageIndex - 1)}
              disabled={pageIndex === 0}
              aria-label={t.page.previous}
              title={`${t.page.previous} (←)`}
            >
              ‹
            </button>
            {oneCount ? (
              <span className="pager-position">
                <PageNumber value={page.old! + 1} total={oldTotal} label={t.page.number} onGo={(n) => turnToPageOf('new', n)} />
                <span>{t.page.of(oldTotal)}</span>
              </span>
            ) : (
              (['old', 'new'] as const).map((side) => (
                <span className="pager-position" key={side}>
                  <span className="pager-side">{t.slot[side]}</span>
                  <PageNumber
                    value={number(page[side])}
                    total={side === 'old' ? oldTotal : newTotal}
                    label={side === 'old' ? t.page.numberOld : t.page.numberNew}
                    onGo={(n) => turnToPageOf(side, n)}
                  />
                  <span>{t.page.of(side === 'old' ? oldTotal : newTotal)}</span>
                </span>
              ))
            )}
            <button
              type="button"
              onClick={() => turnTo(pageIndex + 1)}
              disabled={pageIndex >= pageCount - 1}
              aria-label={t.page.next}
              title={`${t.page.next} (→)`}
            >
              ›
            </button>
          </nav>
        )}
        <div className="tools">
          {!flow && (
            <button type="button" className="fit-button" title={t.view.fitHint} onClick={() => setFit((n) => n + 1)}>
              {t.view.fit}
            </button>
          )}
          <div className="view-switch">
            {(['single', 'side', 'overlay'] as const).map((value) => (
              <button
                key={value}
                type="button"
                aria-pressed={mode === value}
                // Laid over each other, two pages of flowing text show nothing.
                disabled={flow && value === 'overlay'}
                title={value !== 'overlay' ? undefined : flow ? t.view.noOverlay : t.view.overlayHint}
                onClick={() => setMode(value)}
              >
                {t.view[value]}
              </button>
            ))}
          </div>
          <div className="export" ref={exportRef}>
            <button
              type="button"
              className="export-button"
              disabled={!finished}
              aria-haspopup="menu"
              aria-expanded={exportOpen}
              onClick={() => setExportOpen((open) => !open)}
            >
              {t.export.button}
            </button>
            {exportOpen && (
              <div className="export-menu" role="menu">
                {/* The one a person reads comes first. Where the list leaves some
                    out, what it shows comes first: that is what was narrowed to.
                    The two differ from their first word, which is what is read. */}
                {partial ? (
                  <>
                    <button type="button" role="menuitem" onClick={() => exportAs('csv', true)}>
                      {t.export.csvShown(listed.length)}
                    </button>
                    <button type="button" role="menuitem" onClick={() => exportAs('csv')}>
                      {t.export.csvAll(finished.items.length, movedFolded)}
                    </button>
                  </>
                ) : (
                  <button type="button" role="menuitem" onClick={() => exportAs('csv')}>
                    {t.export.csv}
                  </button>
                )}
                <button type="button" role="menuitem" onClick={() => exportAs('json')}>
                  {t.export.json}
                </button>
              </div>
            )}
          </div>
          <button type="button" className="new-button" onClick={startNew}>
            {t.newComparison.button}
          </button>
        </div>
      </header>
      <div className="result-body">
        {running && (
          <div className="progress">
            <div className="progress-track">
              <div
                className="progress-fill"
                style={{ width: `${(progress.done / Math.max(1, progress.total)) * 100}%` }}
              />
            </div>
            <span className="progress-label">{t.progress(progress.done, progress.total)}</span>
          </div>
        )}
        {flow ? (
          <FlowDrawing
            view={mode === 'single' ? 'single' : 'side'}
            older={older.doc.display}
            newer={newer.doc.display}
            pages={flowPages}
            onPage={(side, at) => setFlowPages((pages) => ({ ...pages, [side]: at }))}
            marks={flowMarks}
            selectedId={selectedId}
            focus={flowFocusRequest}
            showOld={showOld}
            onPick={pickOnPage}
          />
        ) : (
          <Drawing
            mode={mode}
            older={older.doc.display}
            newer={newer.doc.display}
            page={page}
            marks={marks}
            selectedId={selectedId}
            focus={focus}
            fit={fit}
            showOld={showOld}
            onPick={setSelectedId}
          />
        )}
        <ChangeList
          mode={compareMode}
          // Asked for as flowing text, compared page by page: a file has no text.
          noText={noText}
          suggestion={suggestion}
          onSuggestion={switchMode}
          swapped={swapped}
          ordered={ordered ? { by: ordered, older: older.name, newer: newer.name } : null}
          onSwap={swap}
          resumed={resumed}
          showPage={flow ? null : listPage}
          textless={textless}
          outlined={outlined}
          pictured={pictured}
          timedOut={comparison.timedOut}
          items={comparison.items}
          pages={comparison.pages}
          unfiltered={unfiltered}
          listed={listed}
          filter={filter}
          onFilter={setFilter}
          search={search}
          numbers={numbers}
          showMoved={showMoved}
          onToggleMoved={() => {
            // Folded away, there is no 移動のみ to narrow the list to.
            if (showMoved) setFilter((before) => (before.kind === 'moved' && !flow ? { ...before, kind: null } : before));
            setShowMoved((v) => !v);
          }}
          onNext={goNext}
          undo={undoHint}
          onUndo={undo}
          selectedId={selectedId}
          onSelect={goTo}
          done={comparison.report !== null}
          failed={comparison.failed}
          running={running ? progress : null}
          imageOnly={finished && { old: finished.files.old.imageOnly, new: finished.files.new.imageOnly }}
          identical={finished !== null && finished.files.old.sha256 === finished.files.new.sha256}
          onNew={startNew}
        />
      </div>
      {selected && (selectedPage || flow) && (
        <DetailBar
          item={selected}
          number={numbers?.get(selected.id)}
          folded={folded}
          onFold={() => setFolded((v) => !v)}
          page={flow ? null : selectedPage!}
          onPages={!flow && selected.repeats ? sidePagesOf(selected, comparison.pages) : null}
          older={older.doc.display}
          newer={newer.doc.display}
          onReview={review}
          onStatus={mark}
          noteNow={noteNow}
          onNext={goNext}
        />
      )}
    </div>
  );
}
