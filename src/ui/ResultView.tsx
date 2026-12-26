import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { pairPages } from '../core/align';
import { countParts, sameChange, tallyChanges } from '../core/alike';
import { draftOf } from '../core/draft';
import type { PdfDocument } from '../core/engine';
import { IDENTITY, applyToRect, unionRect, type Rect } from '../core/geometry';
import { reportToCsv } from '../core/exportCsv';
import { itemNumbers } from '../core/order';
import { DEFAULT_PARAMS } from '../core/params';
import { uniform } from '../core/registration';
import {
  isOnPage,
  outlinedPages,
  picturedPages,
  repennedPages,
  throughTextPages,
  pagesOf,
  sidePagesOf,
  suggestedMode,
  textlessPages,
  swappedDates,
  type ChangeItem,
  type CompareMode,
  type PageSpan,
  type ReviewStatus,
} from '../core/report';
import { matchRecord } from '../core/resume';
import { draftLanguage, languageShown, messages } from '../i18n';
import { markedCount, type Comparison } from '../state/comparison';
import { NO_FILTER, filterItems, isFiltered, type ListFilter, type Searchable } from '../state/listFilter';
import { listedItems, nextUnreviewed, onPage, onPlace, stepFrom, stepItem } from '../state/navigation';
import {
  NONE,
  OVERVIEW,
  allPicked,
  pickAgain,
  pickAll,
  pickNoneOf,
  pickOnly,
  rangeTo,
  setAside,
  takeUp,
  toggle,
  toggleAll,
  type Picked,
} from '../state/picked';
import { isRecordFile, type Resume, type ResumeNote } from '../state/resume';
import type { OrderedBy, ReadySlot } from '../state/slots';
import { useComparison } from '../state/useComparison';
import { flowFocus, flowMarkers } from '../viewer/flowMarkers';
import {
  atEnds,
  besideItem,
  besideText,
  goesOn,
  isInSight,
  pagesOfStretches,
  topInSight,
  type FlowPlace,
  type Reading,
  type Strips,
} from '../viewer/flowPlaces';
import { markersFor, oldOnNew, referenceBox, type Side } from '../viewer/markers';
import { stripOf } from '../viewer/strip';
import { EmptyBar } from './BarParts';
import { ChangeList } from './ChangeList';
import { DetailBar } from './DetailBar';
import { AiDialog } from './AiDialog';
import { drawClipping } from './clipping';
import { downloadText } from './download';
import { tellApart } from './fileNames';
import { itemText, searchText, withNote } from './itemText';
import { oldPart } from './listLine';
import { DropAsk } from './DropAsk';
import { Drawing, type DrawingHandle, type FocusRequest, type PageMarks, type PagePair, type ViewMode } from './Drawing';
import { FlowDrawing, type FlowDrawingHandle, type FlowGoal, type FlowMarks, type FlowRequest, type PageKey } from './FlowDrawing';
import { FindBar } from './FindBar';
import { NOT_HELD, heldIn, type Held } from './keys';
import { PageNumber } from './PageNumber';
import { PickedBar, SummaryBar } from './SeveralBar';
import { useAi, type AiSettings } from './useAi';
import { useFind, type Hit } from './useFind';
import { usePaging, type Paging } from './paging';
import { usePalette } from './palette';
import { useMessages } from './useMessages';
import { printedOf, sheetOfPair, sheetText, sheetsOfPages } from './sheetText';
import { whereText } from './whereText';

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
  /** How the two are to be compared; 'auto': as they look, which the tool finds out (see core/kind.ts). */
  mode: CompareMode | 'auto';
  /**
   * Compare the same two files the other way: with what is left of this way
   * (`from`), to come back to; null where it was not known yet which way
   * this is.
   */
  onMode: (mode: CompareMode, left: LeftView, from: CompareMode | null) => void;
  /** What was left of this way of comparing the two files, to go on from. */
  back?: LeftView;
  /** What was left of the other way, where they were compared that way too: its marks are kept. */
  other?: LeftView;
  onSwap: () => void;
  /** Back to the empty page. */
  onNew: () => void;
  /** A record of an earlier review to put back once the files are compared, or why a file put in as one was not taken. */
  resume: Resume | null;
  /** It was put back, or is of other files, or was said why not: it is done with. */
  onResumed: (resume: Resume) => void;
  /** Files dropped on this page, other PDFs among them: whether to compare those instead is asked. */
  dropped: readonly File[] | null;
  onTakeDropped: () => void;
  onLeaveDropped: () => void;
  /** The AI service its user filled in. */
  aiSettings: AiSettings;
  onAiSettings: (settings: AiSettings) => void;
}

const isTyping = (target: EventTarget | null) =>
  target instanceof HTMLElement &&
  (target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName));

/** How long what was said of a key stays. */
const SAID_MS = 5000;

/** How much larger one press of + makes the page. */
const ZOOM_STEP = 1.25;

const IS_MAC = /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);
/** The keys that take back the last verdict, as this computer writes them. */
const UNDO_KEYS = IS_MAC ? '⌘Z' : 'Ctrl+Z';
/** ⌘F, Ctrl+F: as it is on this computer, since Ctrl+F on a Mac goes one letter on in a box. */
const isFindKey = (event: KeyboardEvent) =>
  (IS_MAC ? event.metaKey && !event.ctrlKey : event.ctrlKey && !event.metaKey) && !event.altKey && !event.shiftKey && event.key.toLowerCase() === 'f';

/** A verdict given, which can be taken back: on which items, what each had before, and the verdict. */
interface Verdict {
  before: readonly { id: string; status: ReviewStatus; note: string }[];
  status: ReviewStatus;
  /** It was given to several in one go: where they were picked (see Picked), the item shown then, and what was written for all of them after it. */
  picked: { at: string | null; shown: string | null; notes: ReadonlyMap<string, { note: string }> } | null;
}

/**
 * What is left of the result page on going to the other way of comparing
 * the same two files, to come back to: the comparison with its marks, and
 * where the review was.
 */
export interface LeftView {
  comparison: Comparison;
  selectedId: string | null;
  /** Page by page: the pair of pages on screen. */
  page: number;
  /** The page of each file on screen; null for a file that has none there. */
  at: Record<Side, number | null>;
  /** Flowing text: where on those pages. */
  places: FlowRequest | null;
  filter: ListFilter;
  showMoved: boolean;
  view: ViewMode;
  together: boolean;
  verdicts: readonly Verdict[];
  picked: Picked;
}

/** Where one or both files of flowing text are. */
type FlowPlaces = Partial<Record<Side, FlowPlace>>;

/** A page for each file: where one of them has none there, the page of the same number. */
const pageOfEach = ({ old, new: now }: LeftView['at']) => ({ old: old ?? now ?? 0, new: now ?? old ?? 0 });

/** What the items still open come to, by what changed; null where each of them says a change of its own. */
function summaryOf(items: readonly ChangeItem[]) {
  const open = items.filter((item) => item.review.status === 'unreviewed');
  const changes = tallyChanges(open);
  return changes[0] && changes[0].items.length > 1 ? { count: open.length, changes } : null;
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
export function ResultView({
  older,
  newer,
  ordered,
  mode: asked,
  onMode,
  back,
  other,
  onSwap,
  onNew,
  dropped,
  onTakeDropped,
  onLeaveDropped,
  resume,
  onResumed,
  aiSettings,
  onAiSettings,
}: Props) {
  const t = useMessages();
  const { palette } = usePalette();
  const { paging, onPaging } = usePaging();
  const { comparison, review, reviewAll, exported, restore, take, write } = useComparison(older.doc.file, newer.doc.file, asked, back?.comparison);
  // What the tool took the files for, where it was left to find out.
  const recognized = comparison.report?.recognized ?? comparison.recognized;
  /** The tool cannot tell how to compare the files: its user is asked, and nothing is compared until then. */
  const asking = comparison.asking && comparison.report === null;
  /** It is known how the files are compared: said, or found out by now. */
  const known = asked !== 'auto' || comparison.report !== null || (recognized !== null && recognized.sure && !asking);
  // How the files are really compared: a file without text is compared page
  // by page whatever was asked for, which shows as soon as pages are paired.
  // Until the tool has found out, the page is laid out as for page by page.
  const compareMode: CompareMode =
    comparison.report?.mode ?? recognized?.mode ?? (asked === 'auto' || comparison.pairs ? 'fixed' : asked);
  const flow = compareMode === 'flow';
  const [exportOpen, setExportOpen] = useState(false);
  // Flowing text is read side by side: no page of one file is a page of the other.
  const [view, setMode] = useState<ViewMode>(back?.view ?? (asked === 'flow' ? 'side' : 'single'));
  const mode: ViewMode = flow && view === 'overlay' ? 'side' : view;
  /** The pages in their own colours, not in grey (see ColourSwitch). It stays from page to page. */
  const [coloured, setColoured] = useState(false);
  // …and so are files the tool takes for flowing text, once it says so.
  const foundFlow = asked === 'auto' && !back && comparison.recognized?.mode === 'flow';
  useEffect(() => {
    if (foundFlow) setMode('side');
  }, [foundFlow]);
  /**
   * The first time the files are compared this way: from the pages that were
   * on screen the other way. Page by page that is the page of the same
   * number, until it is known which pages belong together.
   */
  const startAt = useRef(back ? null : (other?.at ?? null));
  /** The page of each file on screen, by the number over it: the viewers say it, and it is where a file begins that is put up. */
  const [flowPages, setFlowPages] = useState(() => {
    // One file may be shorter than the page of the other.
    const at = pageOfEach(back?.at ?? startAt.current ?? { old: 0, new: 0 });
    return { old: Math.min(at.old, older.doc.pages.length - 1), new: Math.min(at.new, newer.doc.pages.length - 1) };
  });
  const [flowRequest, setFlowRequest] = useState<FlowRequest | null>(back?.places ?? null);
  /** Flowing text, 並列: scrolled in one file, the other goes along (see TogetherSwitch). */
  const [together, setTogether] = useState(back?.together ?? true);
  /** The file the reader moved last, since an item was gone to. */
  const lead = useRef<Side | null>(null);
  /** The page of the new file the list was taken to, by an item or by the page on screen. */
  const listAt = useRef(flowPages.new);
  const [pageIndex, setPageIndex] = useState(() => back?.page ?? pageOfEach(startAt.current ?? { old: 0, new: 0 }).new);
  const [selectedId, setSelectedId] = useState<string | null>(back?.selectedId ?? null);
  /**
   * Back from the other way of comparing: the item that was selected, to be
   * shown again once it is there. Where the files are compared again, that
   * is when its page is; turning to another page meanwhile lets it be.
   * Flowing text is where it was left, which may be further on.
   */
  const cameBack = useRef(back?.places ? null : (back?.selectedId ?? null));
  const [showMoved, setShowMoved] = useState(back?.showMoved ?? false);
  /** What the reader narrowed the list to: one kind, words. */
  const [filter, setFilter] = useState<ListFilter>(back?.filter ?? NO_FILTER);
  /** The items picked to be marked in one go. */
  const [picked, setPicked] = useState<Picked>(back?.picked ?? NONE);
  /** What was just marked in one go: said over the drawing until the reader goes on. */
  const [said, setSaid] = useState<{ count: number; status: ReviewStatus } | null>(null);
  /**
   * The items being marked, and what the list was narrowed to then: they stay
   * in the list until the reader goes on, whatever the mark makes of them.
   */
  const [marking, setMarking] = useState<{ ids: ReadonlySet<string>; filter: ListFilter } | null>(null);
  const [focus, setFocus] = useState<FocusRequest | null>(null);
  const [showOld, setShowOld] = useState(false);
  /**
   * Said over the drawing for a while, with a way to 単体: Space was held where
   * it shows nothing; or 単体 was left, to show words found in the old file.
   */
  const [viewSaid, setViewSaid] = useState<'space' | 'found' | null>(null);
  useEffect(() => {
    if (!viewSaid || showOld) return;
    const timer = setTimeout(() => setViewSaid(null), SAID_MS);
    return () => clearTimeout(timer);
  }, [viewSaid, showOld]);
  /** Counts the presses of ページ全体: each one fits the page again. */
  const [fit, setFit] = useState(0);
  /** The verdicts given, last one last, to be taken back one by one. */
  const [verdicts, setVerdicts] = useState<readonly Verdict[]>(back?.verdicts ?? []);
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
        apart: report.apart,
      }
    : { index: shown, ...pairs[shown]!, transform: IDENTITY, registration: uniform(IDENTITY) };

  // Flowing text: the number printed on each page of each file.
  const printed = useMemo(() => printedOf(comparison.report?.flow), [comparison.report]);
  // What the sheet shown is called in each file, for the label over it.
  const sheets = useMemo(
    () => ({
      old: report && report.old !== null ? sheetText(report.sheet?.old, report.old + 1, t) : '',
      new: report && report.new !== null ? sheetText(report.sheet?.new, report.new + 1, t) : '',
    }),
    [report, t],
  );

  // Come here from the other way of comparing: to the pages it showed, now
  // that it is known where they are. Not once the reader has gone on.
  useEffect(() => {
    const at = startAt.current;
    if (!at || flow || !comparison.pairs) return;
    startAt.current = null;
    const index = comparison.pairs.findIndex((pair) => (at.new !== null ? pair.new === at.new : pair.old === at.old));
    if (index >= 0) setPageIndex(index);
  }, [comparison.pairs]);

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
  /** What many items say, for the lines that have no room for all that changed (see listLine). */
  const often = useMemo(() => (done ? countParts(comparison.items) : undefined), [done]);
  const search = useMemo<Searchable>(
    () => ({ keyOf, numberOf: numbers ? (item) => numbers.get(item.id) : undefined }),
    [keyOf, numbers],
  );
  // The keys and the verdicts step through what is listed, and the pages
  // show it: a narrowed list narrows all three.
  const staying =
    marking !== null &&
    marking.filter === filter &&
    ((selectedId !== null && marking.ids.has(selectedId)) || (picked.on && [...picked.ids].some((id) => marking.ids.has(id))))
      ? marking.ids
      : null;
  const listed = useMemo(() => filterItems(unfiltered, filter, search, staying), [unfiltered, filter, search, staying]);
  const filtered = isFiltered(filter);
  const shownIds = useMemo(() => (filtered ? new Set(listed.map((item) => item.id)) : null), [filtered, listed]);
  const listedIds = useMemo(() => new Set(listed.map((item) => item.id)), [listed]);
  /**
   * The selection is shown, and can be marked, only while the list has it:
   * narrowed or folded away, it would be marked unseen. It comes back with
   * the list that has it.
   */
  const isListed = (id: string | null): id is string => id !== null && listedIds.has(id);
  const selected = isListed(selectedId) ? comparison.items.find((item) => item.id === selectedId) : undefined;

  // The items picked, as far as the list has them: hidden by a filter, they
  // would be marked unseen. They are ticked still when it has them again.
  const pickedItems = useMemo(
    () => (picked.ids.size === 0 ? [] : listed.filter((item) => picked.ids.has(item.id))),
    [listed, picked.ids],
  );
  /** Those picked besides the item shown. */
  const others = selected && picked.ids.has(selected.id) ? pickedItems.length - 1 : pickedItems.length;
  /** The bar and the keys act on all that are picked; else on the item shown. */
  const several = others > 0 && (picked.on || !selected);
  /** What stands out on the page beside the item shown. */
  const standing = several ? picked.ids : NONE.ids;

  // What the items still open come to, where some of them say the same
  // change: under the drawing while nothing is selected. Once the comparison
  // is done: until then every page would change it.
  const summary = useMemo(() => (done ? summaryOf(listed) : null), [done, listed]);
  /** The items still open that say the same change as the one shown, it too. */
  const same = useMemo(
    () => (selected && !several ? sameChange(selected, listed).filter((item) => item.review.status === 'unreviewed') : []),
    [selected, several, listed],
  );

  const pageItems = comparison.itemsByPage[pageIndex];
  const marks = useMemo<PageMarks | null>(() => {
    if (!report || !pageItems) return null;
    const shown = shownIds ? pageItems.filter((item) => shownIds.has(item.id)) : pageItems;
    return {
      old: markersFor(shown, report, 'old', { showMoved }),
      new: markersFor(shown, report, 'new', { showMoved, part: oldPart }),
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
      startAt.current = null;
      if (flow) {
        // Each file goes to its own page: where the text is there, or would be.
        const at = flowFocus(item);
        lead.current = null;
        listAt.current = at.new?.page ?? item.page;
        setFlowPages((pages) => ({ old: at.old?.page ?? pages.old, new: at.new?.page ?? pages.new }));
        const goal = (span: PageSpan | null): FlowGoal | null => span && { page: span.page, line: span.box };
        setFlowRequest({ id: item.id, old: goal(at.old), new: goal(at.new) });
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
    cameBack.current = null;
    startAt.current = null;
    setSaid(null);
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
  const showBeside = (item: ChangeItem, side: Side) => {
    setSelectedId(item.id);
    lead.current = null;
    listAt.current = flowFocus(item).new?.page ?? item.page;
    if (mode !== 'side') return;
    const other = side === 'old' ? 'new' : 'old';
    const at = flowFocus(item)[other];
    if (!at) return;
    setFlowPages((pages) => ({ ...pages, [other]: at.page }));
    setFlowRequest({ id: item.id, old: null, new: null, [other]: { page: at.page, line: at.box } });
  };

  const sheetRef = useRef<DrawingHandle>(null);
  // Flowing text: from one file to the same place in the other.
  const drawing = useRef<FlowDrawingHandle>(null);
  const stretches = comparison.report?.flow?.shared;
  const shared = useMemo(() => (stretches ? pagesOfStretches(stretches) : null), [stretches]);
  const strips = useMemo<Strips>(() => ({ old: stripOf(older.doc.pages), new: stripOf(newer.doc.pages) }), [older.doc.pages, newer.doc.pages]);
  /**
   * Where the other file has what is on screen of one: the item selected, as
   * long as it is in sight; else the text in the middle of the screen. Until
   * the files are compared, the page of the same number. `now`: what the other
   * file has on screen, for it to go along from there.
   */
  const beside = (from: Side, reading: Reading, now?: Reading | null): FlowPlace => {
    const item = selected && besideItem(flowFocus(selected), from, reading, strips);
    if (item) return item;
    const text = shared && besideText(shared, from, reading, strips, now ? { page: now.page, y: now.place.y } : undefined);
    if (text) return now ? atEnds(text, from, reading, strips) : text;
    const total = (from === 'old' ? newer : older).doc.pages.length;
    return { page: Math.min(reading.page, total - 1), place: reading.place };
  };
  const goToPlaces = (to: FlowPlaces, within = false) => {
    const goal = (at: FlowPlace | undefined) => (at ? { ...at, within } : null);
    setFlowPages((pages) => ({ old: to.old?.page ?? pages.old, new: to.new?.page ?? pages.new }));
    setFlowRequest({ id: null, old: goal(to.old), new: goal(to.new) });
  };
  /** Where a file on screen is; null for one that is not. */
  const placeOf = (side: Side): FlowPlace | null => {
    const reading = drawing.current?.reading(side);
    return reading ? { page: reading.page, place: reading.place, named: drawing.current?.page(side) ?? reading.page } : null;
  };
  /** Where the files on screen are. */
  const placesNow = (): FlowPlaces => {
    const at = (side: Side) => {
      const place = placeOf(side);
      return place ? { [side]: place } : {};
    };
    return { ...at('old'), ...at('new') };
  };
  /** Nothing was moved since the files were put there. */
  const areAt = (places: FlowPlaces) => {
    const known = (['old', 'new'] as const).filter((side) => places[side]);
    return known.length > 0 && known.every((side) => drawing.current?.isAt(side, places[side]!) === true);
  };

  /**
   * Flowing text: the reader moved one of the files. The other one goes
   * along, where they go together; and on another page, the list goes to that
   * page's group.
   */
  const moved = (side: Side) => {
    const view = drawing.current;
    const reading = view?.reading(side);
    if (!view || !reading) return;
    lead.current = side;
    const other = side === 'old' ? 'new' : 'old';
    const along = together && mode === 'side';
    const there = beside(side, reading, along ? view.reading(other) : null);
    if (along) view.follow(other, there);
    // The page the new file is at; read by itself, the old one is where the new one has the same.
    const page = (side === 'new' || along ? view.page('new') : null) ?? there.page;
    if (page === listAt.current) return;
    listAt.current = page;
    setListPage({ page });
  };
  const goTogether = (next: boolean) => {
    setTogether(next);
    const side = lead.current ?? 'new';
    const reading = next ? drawing.current?.reading(side) : null;
    if (reading) drawing.current?.follow(side === 'old' ? 'new' : 'old', beside(side, reading), true);
  };
  /** The file the reader moved last; the other one where it went out of sight since, as from 並列 to 単体. */
  const ledBy = (): Side | null => {
    const side = lead.current;
    return side && !drawing.current?.reading(side) ? (side === 'old' ? 'new' : 'old') : side;
  };
  /**
   * What the keys go on from, with no item selected on it. Flowing text: from
   * the file moved last, where the new one has what is on screen of it.
   */
  const onScreen = () => {
    if (!flow) return onPage(pageIndex);
    const side = ledBy() ?? (mode === 'side' || !showOld ? 'new' : 'old');
    const reading = drawing.current?.reading(side);
    if (!reading) return onPage(flowPages.new);
    const { page, place } = side === 'new' ? reading : beside('old', reading);
    // From the top of what is in sight, not from the line in the middle.
    const from = side === 'new' ? reading.from : place.y - (reading.place.y - reading.from);
    return onPlace(listed, paging === 'continuous' ? topInSight(strips.new, { page, from }) : { page, y: from }, (item) => flowFocus(item).new);
  };
  /**
   * Flowing text: the reader has gone on to another page than that of the
   * item selected, which is out of sight. It stays selected, to be marked
   * having read on; the keys go on from what is on screen. Page by page it is
   * let go of (see turnTo).
   */
  const readOn = () => {
    const side = ledBy();
    if (!flow || !selected || !side) return false;
    const at = flowFocus(selected)[side];
    const reading = drawing.current?.reading(side);
    return at !== null && at.page !== flowPages[side] && !(reading && isInSight(strips[side], reading, at));
  };

  /**
   * To a place where the words looked for are: the page turns, and they come
   * to the middle. Words of the old file cannot be seen in 単体, where only
   * the new one is: there the two are put side by side. The other file of a
   * document goes along, where they go together.
   */
  const goToHit = ({ side, page: at, boxes }: Hit) => {
    const rect = boxes.reduce(unionRect);
    setSaid(null);
    if (!flow) {
      const index = pairs.findIndex((pair) => pair[side] === at);
      const pair = pairs[index];
      if (!pair) return;
      const both = pair.old !== null && pair.new !== null;
      const turning = side === 'old' && both && mode === 'single';
      if (turning) {
        setMode('side');
        setViewSaid('found');
      }
      turnTo(index);
      // In 重ね each figure of the old page lies where it is now; beside the
      // new one the old page is as it was, moved as a whole.
      const there = comparison.pages[index];
      const inFrame = (box: Rect) => (!there ? box : mode === 'overlay' ? oldOnNew(there, box) : applyToRect(there.transform, box));
      setFocus({ id: '', rect: side === 'old' && both ? inFrame(rect) : rect, animate: index === pageIndex && !turning });
      return;
    }
    const other = side === 'old' ? 'new' : 'old';
    const turning = side === 'old' && mode === 'single';
    if (turning) {
      setMode('side');
      setViewSaid('found');
      turned.current = null;
    }
    const now = drawing.current?.reading(side) ?? drawing.current?.reading(other);
    const there =
      now && (turning || (mode === 'side' && together))
        ? beside(side, { page: at, from: rect.y, to: rect.y + rect.height, scale: now.scale, place: { ...now.place, y: rect.y + rect.height / 2 } }, drawing.current?.reading(other))
        : null;
    lead.current = side;
    setFlowPages((pages) => ({ ...pages, [side]: at, ...(there && { [other]: there.page }) }));
    setFlowRequest({ id: null, old: null, new: null, [side]: { page: at, line: rect }, [other]: there && { ...there, level: true } });
    const page = side === 'new' ? at : (there?.page ?? listAt.current);
    if (page === listAt.current) return;
    listAt.current = page;
    setListPage({ page });
  };
  const inSight = flow ? flowPages : { old: page.old, new: page.new };
  const find = useFind({ old: older.doc.display, new: newer.doc.display }, !flow, () => pageOfEach(inSight), goToHit);
  /** Counts the presses of ⌘F, Ctrl+F. */
  const [findAsked, setFindAsked] = useState(0);
  const openFind = (words?: string) => {
    find.show(words);
    setFindAsked((n) => n + 1);
  };
  const [foundOld, foundNew] = [find.foundOn('old', inSight.old), find.foundOn('new', inSight.new)];
  const found = useMemo(() => ({ old: foundOld, new: foundNew }), [foundOld, foundNew]);

  /** 単体, Space: where the new file was left, and where the old one came up for it. */
  const peeked = useRef<{ left: FlowPlace; shown: FlowPlace } | null>(null);
  /**
   * Space down and up. Page by page both pages lie in the same place. Flowing
   * text goes to the place in the old file of what is on screen, and back to
   * where it was; or, having gone on in the old file, to that place.
   */
  const peek = (held: boolean) => {
    if (held === showOld) return;
    setShowOld(held);
    // Both files are on screen: said, or the key would seem not to work.
    if (held) setViewSaid(mode === 'single' ? null : 'space');
    const before = peeked.current;
    peeked.current = null;
    if (!flow || mode !== 'single' || !drawing.current) return;
    const reading = drawing.current.reading(held ? 'new' : 'old');
    if (held) {
      if (!reading) return;
      const shown = beside('new', reading);
      peeked.current = { left: placeOf('new')!, shown };
      goToPlaces({ old: shown });
    } else if (before && (!reading || drawing.current.isAt('old', before.shown))) goToPlaces({ new: before.left });
    else if (reading) goToPlaces({ new: beside('old', reading) });
  };
  /** Flowing text: how it was shown before, where the files were then, and where they came up as it is shown now. */
  const turned = useRef<{ view: ViewMode; paging: Paging; left: FlowPlaces; shown: FlowPlaces | null } | null>(null);
  /**
   * Flowing text shown in another way goes on at the same place; back in the
   * way before, where nothing was moved meanwhile, it is as it was there.
   */
  const goOnAs = (next: { view: ViewMode; paging: Paging }) => {
    const before = turned.current;
    turned.current = { view: mode, paging, left: placesNow(), shown: null };
    if (before?.view === next.view && before.paging === next.paging && before.shown && areAt(before.shown)) {
      goToPlaces(before.left);
      return;
    }
    const from = (side: Side): FlowPlace | null => {
      const reading = drawing.current?.reading(side);
      if (!reading) return null;
      const [item, named] = [selected ? flowFocus(selected)[side] : null, drawing.current?.page(side) ?? reading.page];
      return goesOn(shared, side, reading, strips[side], { item, named, alone: next.paging === 'single' });
    };
    const old = drawing.current?.reading('old');
    const at = from('new') ?? (old && beside('old', old));
    // Each read on its own, the two stay where they are; else the old one comes up beside the new one (see below).
    const own = next.view === mode && mode === 'side' && !together ? { old: from('old') ?? undefined } : {};
    if (at) goToPlaces({ new: at, ...own }, true);
  };
  /** 単体, 並列, 重ね. */
  const changeView = (next: ViewMode) => {
    if (next === mode || (flow && next === 'overlay')) return;
    setMode(next);
    setViewSaid(null);
    if (flow) goOnAs({ view: next, paging });
  };
  /** The pages of a document one after the other, or one at a time. */
  const changePaging = (next: Paging) => {
    if (next === paging) return;
    onPaging(next);
    goOnAs({ view: mode, paging: next });
  };
  // …and once the new file is there, the old one comes up beside it.
  useEffect(() => {
    const here = turned.current;
    if (!here || here.shown) return;
    const reading = mode === 'side' && !flowRequest?.old ? drawing.current?.reading('new') : null;
    if (reading) goToPlaces({ old: { ...beside('new', reading), named: here.left.old?.named } });
    else here.shown = placesNow();
  }, [flowRequest]);

  /**
   * Those picked have just been marked, and the bar still has them (要対応
   * asks what is to be done). What the reader does next is not about them:
   * another item picked then is the first of others. Unless it is one of them.
   */
  const justMarked =
    several && marking !== null && pickedItems.every(({ id, review }) => marking.ids.has(id) && review.status !== 'unreviewed');
  const pickedFor = (item?: ChangeItem) =>
    justMarked && !(item && picked.ids.has(item.id)) ? pickNoneOf(picked, pickedItems) : picked;
  /** Several items picked, or let go of, where one of them is on the page already or is gone to. */
  const pick = (next: Picked, goTowards: readonly ChangeItem[] = []) => {
    setSaid(null);
    setPicked(next);
    if (selectedId !== null && next.ids.has(selectedId)) return;
    const first = goTowards.find((item) => next.ids.has(item.id));
    if (first) goTo(first);
  };
  /** One item more, which is shown then, or let go of. */
  const pickOne = (item: ChangeItem, before: Picked, show: (item: ChangeItem) => void) => {
    const next = toggle(before, item.id);
    setSaid(null);
    setPicked(next);
    if (next.ids.has(item.id)) show(item);
    // Let go of, it does not stand out on the page as one of the others does.
    else if (item.id === selectedId && next.ids.size > 0) setSelectedId(null);
  };
  /** From the item picked last, or shown, to this one. */
  const stretch = (to: ChangeItem) => {
    const before = pickedFor(to);
    setSaid(null);
    setPicked(rangeTo(before.on ? before : setAside(before), listed, selected?.id ?? null, to.id));
    goTo(to);
  };
  /**
   * A line of the list or a marker on the page pressed: the item is shown.
   * With ⌘ or Ctrl it is picked too, or let go of, with Shift all from the
   * last one to it are. Without, those picked stay ticked, and the bar is
   * about this item alone, unless it is one of them.
   */
  const press = (item: ChangeItem, held: Held, show: (item: ChangeItem) => void = goTo) => {
    if (held.shift) {
      stretch(item);
    } else if (held.command) {
      // The first one more: with the item shown, which looks picked already.
      const alone = picked.ids.size === 0 && selected && selected.id !== item.id;
      pickOne(item, alone ? toggle(NONE, selected.id) : pickedFor(item), show);
    } else {
      setSaid(null);
      setPicked(picked.ids.has(item.id) ? takeUp(picked) : setAside(pickedFor(item)));
      show(item);
    }
  };
  /** The box of a line. */
  const tick = (item: ChangeItem, held: Held) => {
    if (held.shift) stretch(item);
    else pickOne(item, pickedFor(item), goTo);
  };
  /** All of a group, or all that is listed: what is open of them. */
  const pickSeveral = (items: readonly ChangeItem[]) =>
    pick(toggleAll(allPicked(picked, items) ? picked : pickedFor(), items), items);
  /** Lets go of those picked; back to where they were picked, where that was the summary. */
  const clear = () => {
    setSaid(null);
    setPicked(NONE);
    if (several && picked.at === OVERVIEW) setSelectedId(null);
  };
  /** On the page there is no line of items to pick a stretch of: Shift is as ⌘ there. */
  const pressMarker = (id: string, event: PointerEvent, show: (item: ChangeItem) => void) => {
    const item = comparison.items.find((other) => other.id === id);
    const held = heldIn(event);
    if (item) press(item, { shift: false, command: held.shift || held.command }, show);
  };
  const lineHandlers = useRef({ press, tick });
  lineHandlers.current = { press, tick };
  const onPress = useCallback((item: ChangeItem, held: Held) => lineHandlers.current.press(item, held), []);
  const onTick = useCallback((item: ChangeItem, held: Held) => lineHandlers.current.tick(item, held), []);

  /**
   * On to the next item still open after `from`, with these dealt with: they
   * are no longer picked. Those that are, are passed over, to be marked in
   * one go; they come up once nothing else is open.
   */
  const goOn = (dealt: readonly ChangeItem[], from: string | null) => {
    const left = setAside(pickNoneOf(picked, dealt));
    const passed = new Set([...left.ids, ...dealt.map((item) => item.id)]);
    const next = nextUnreviewed(listed, from, onScreen(), passed);
    setPicked(left);
    if (next) goTo(next);
    else if (listed.some((item) => left.ids.has(item.id))) pick(takeUp(left), listed);
    else setMarking(null);
  };
  /** Those picked are marked: on from where they were picked, or back to the summary of what is left. */
  const leavePicked = () => {
    const { at } = picked;
    const marked = new Set(pickedItems.map((item) => item.id));
    if (at === OVERVIEW && summaryOf(listed.filter((item) => !marked.has(item.id)))) {
      setPicked(setAside(pickNoneOf(picked, pickedItems)));
      setMarking(null);
      setSelectedId(null);
    } else goOn(pickedItems, isListed(at) ? at : pickedItems[0]!.id);
  };
  /** To the next item listed that is not reviewed yet: from the selection, or from what is on screen. */
  const goNext = () => {
    if (several && pickedItems.every((item) => item.review.status !== 'unreviewed')) leavePicked();
    else goOn(selected && selected.review.status !== 'unreviewed' ? [selected] : [], readOn() ? null : (selected?.id ?? null));
  };

  /** Counts up when what is to be done is to be asked for. */
  const [askNote, setAskNote] = useState(0);
  /**
   * Marks the selected item, or all that are picked, by key or by the
   * buttons under the drawing. 問題なし and 誤検出 then move on to the next
   * open item. 要対応 first asks what is to be done, in a box of its own that
   * says for what (see NoteAsk), and moves on from there: a note written after
   * moving on was the next item's, and keys pressed into a note box that took
   * the cursor unseen were written into the note. Unreviewed stays: it was
   * given back to look again.
   */
  const mark = (status: ReviewStatus) => {
    const items = several ? pickedItems : selected ? [selected] : [];
    if (items.length === 0) return;
    reviewAll(new Map(items.map(({ id }) => [id, { status }])));
    if (items.some((item) => item.review.status !== status)) {
      const before = items.map(({ id, review }) => ({ id, ...review }));
      const asPicked = several ? { at: picked.at, shown: selectedId, notes: new Map() } : null;
      setVerdicts((list) => [...list, { before, status, picked: asPicked }]);
    }
    setSaid(several ? { count: items.length, status } : null);
    if (status === 'rejected') setAskNote((n) => n + 1);
    if (status !== 'approved' && status !== 'dismissed') setMarking({ ids: new Set(items.map((item) => item.id)), filter });
    else if (several) leavePicked();
    else goOn(items, items[0]!.id);
  };
  /** A note written in the bar: the item stays, also where the list is narrowed to what the note says. */
  const annotate = (id: string, patch: Partial<ChangeItem['review']>) => {
    setMarking({ ids: new Set([id]), filter });
    review(id, patch);
  };
  /** …for all that are picked. After their verdict, it is taken back with it. */
  const annotateAll = (notes: ReadonlyMap<string, { note: string }>) => {
    setMarking({ ids: new Set(notes.keys()), filter });
    reviewAll(notes);
    setVerdicts((list) => {
      const last = list[list.length - 1];
      const theirs = last?.picked && last.before.every(({ id }) => notes.has(id));
      return theirs ? [...list.slice(0, -1), { ...last, picked: { ...last.picked!, notes } }] : list;
    });
  };
  /**
   * Takes back the last verdict, and goes back to its item. Given to several
   * in one go: they are as they were and picked again, without the note
   * written for all of them; one written for a single one since stays.
   */
  const undo = () => {
    const last = verdicts[verdicts.length - 1];
    if (!last) return;
    setVerdicts((list) => list.slice(0, -1));
    setSaid(null);
    if (last.picked) {
      const { at, notes } = last.picked;
      const now = new Map(comparison.items.map((item) => [item.id, item.review.note]));
      reviewAll(
        new Map(last.before.map(({ id, status, note }) => [id, notes.get(id)?.note === now.get(id) ? { status, note } : { status }])),
      );
      setPicked(pickAgain(last.before.map(({ id }) => id), at));
    } else {
      const { id, status } = last.before[0]!;
      review(id, { status });
      setPicked(setAside(picked));
    }
    const shown = last.picked?.shown ?? last.before[0]!.id;
    const item = comparison.items.find((other) => other.id === shown);
    if (item) goTo(item);
  };
  // What the button that takes back the last verdict says it does.
  const lastVerdict = verdicts[verdicts.length - 1];
  const lastItem = lastVerdict && comparison.items.find((item) => item.id === lastVerdict.before[0]!.id);
  const undoHint =
    lastVerdict && lastVerdict.before.length > 1
      ? t.several.undoHint(t.review[lastVerdict.status], lastVerdict.before.length, UNDO_KEYS)
      : lastItem
        ? t.list.undoHint(t.review[lastVerdict.status], itemText(lastItem, t), UNDO_KEYS)
        : null;

  // Keyboard. The handler reads the latest state through a ref, so the
  // listeners are attached once.
  /** The item `delta` lines on: of those picked, while the bar is about them, to look them over; with Shift, all up to it are picked. */
  const step = (delta: 1 | -1, shift: boolean) => {
    const among = several && !shift ? pickedItems : listed;
    // Nothing selected in the list, or read on from there: from what is on screen.
    const next = several || (selected && !readOn()) ? stepItem(among, selectedId, delta) : stepFrom(among, onScreen(), delta);
    if (!next) return;
    if (shift) {
      stretch(next);
      return;
    }
    setSaid(null);
    goTo(next);
  };
  /** Escape: closes the search; else lets go of those picked, or else of the item shown, where there is a summary to go back to. */
  const escape = (): boolean => {
    if (find.open) find.close();
    else if (pickedItems.length > 0) clear();
    else if (selected && summary) backToSummary();
    else return false;
    return true;
  };
  const backToSummary = () => {
    setSaid(null);
    setSelectedId(null);
  };
  /** The keys that turn the pages: of a drawing, of both files; of a document, of the file under the pointer. */
  const turn = (key: PageKey) => {
    if (flow) {
      const view = drawing.current;
      view?.go(view.keyed(), key);
    } else turnTo({ next: pageIndex + 1, screenDown: pageIndex + 1, previous: pageIndex - 1, screenUp: pageIndex - 1, first: 0, last: pageCount - 1 }[key]);
  };
  /** Larger or smaller; null: all of the page (a document: its width). */
  const zoom = (factor: number | null) => {
    const view = drawing.current;
    if (flow) view?.zoom(view.keyed(), factor);
    else sheetRef.current?.zoom(factor);
  };
  const keys = useRef({ step, mark, turn, zoom, undo, goNext, escape, peek, changeView, find: () => {}, pickAll: () => {} });
  keys.current = {
    step,
    mark,
    turn,
    zoom,
    undo,
    goNext: () => {
      setSaid(null);
      goNext();
    },
    escape,
    peek,
    changeView,
    find: () => openFind(),
    pickAll: () => {
      if (listed.length > 0) pick(pickAll(pickedFor(), listed), listed);
    },
  };
  useEffect(() => {
    // A key held down repeats: one press is one verdict, or holding A would
    // approve item after item, each the moment it comes up.
    const mark = (status: ReviewStatus, event: KeyboardEvent) => {
      if (!event.repeat) keys.current.mark(status);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      // The words on the pages, which the browser does not see: in place of its own search.
      if (isFindKey(event)) {
        if (!event.repeat) keys.current.find();
        event.preventDefault();
        return;
      }
      if (isTyping(event.target)) return;
      // Ctrl+Z, ⌘Z: the last verdict is taken back. In a box, the text's own.
      if ((event.ctrlKey || event.metaKey) && !event.altKey && !event.shiftKey && event.key.toLowerCase() === 'z') {
        if (!event.repeat) keys.current.undo();
        event.preventDefault();
        return;
      }
      // Ctrl+A, ⌘A: all that is listed, not the text of the page.
      if ((event.ctrlKey || event.metaKey) && !event.altKey && !event.shiftKey && event.key.toLowerCase() === 'a') {
        if (!event.repeat) keys.current.pickAll();
        event.preventDefault();
        return;
      }
      if (event.ctrlKey || event.metaKey || event.altKey) return;
      switch (event.key) {
        case 'ArrowDown':
        case 'j':
        case 'J':
          keys.current.step(1, event.shiftKey);
          break;
        case 'ArrowUp':
        case 'k':
        case 'K':
          keys.current.step(-1, event.shiftKey);
          break;
        case 'Escape':
          // Held down it is one: it closes one thing at a time.
          if (event.repeat || !keys.current.escape()) return;
          break;
        case 'ArrowLeft':
          keys.current.turn('previous');
          break;
        case 'ArrowRight':
          keys.current.turn('next');
          break;
        case 'PageUp':
          keys.current.turn('screenUp');
          break;
        case 'PageDown':
          keys.current.turn('screenDown');
          break;
        case 'Home':
          keys.current.turn('first');
          break;
        case 'End':
          keys.current.turn('last');
          break;
        case '+':
        case '=':
          keys.current.zoom(ZOOM_STEP);
          break;
        case '-':
          keys.current.zoom(1 / ZOOM_STEP);
          break;
        case '0':
          keys.current.zoom(null);
          break;
        case ' ':
          if (!event.repeat) keys.current.peek(true);
          break;
        case '1':
          keys.current.changeView('single');
          break;
        case '2':
          keys.current.changeView('side');
          break;
        case '3':
          keys.current.changeView('overlay');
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
      keys.current.peek(false);
      if (!isTyping(event.target)) event.preventDefault(); // or it would press a focused button
    };
    const release = () => keys.current.peek(false);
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

  // Marks that were not exported would be lost with the page, those given
  // the other way of comparing the files too: ask first.
  const unsaved = comparison.unsaved || other?.comparison.unsaved === true;
  useEffect(() => {
    if (!unsaved) return;
    const ask = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', ask);
    return () => window.removeEventListener('beforeunload', ask);
  }, [unsaved]);

  // Swapping compares afresh, which drops every mark: ask first, like above.
  const swap = () => {
    if (!unsaved || window.confirm(t.slot.swapDiscards)) onSwap();
  };
  // Comparing the other way drops nothing: this way is kept as it is, to come back to.
  const switchMode = (next: CompareMode) => {
    if (asked === 'auto' ? known && next === compareMode : next === asked) return;
    const from = asked === 'auto' ? (known ? compareMode : null) : asked;
    const at = flow ? flowPages : { old: page.old, new: page.new };
    const places = flow ? { id: null, old: placeOf('old'), new: placeOf('new') } : null;
    onMode(next, { comparison, selectedId, page: pageIndex, at, places, filter, showMoved, view, together, verdicts, picked }, from);
  };
  // Going back to the empty page drops every mark, like swapping.
  const startNew = () => {
    if (!unsaved || window.confirm(t.newComparison.discards)) onNew();
  };
  // Marks given the other way, kept: said above the list, which has none of them.
  const otherMarked = other ? markedCount(other.comparison) : 0;
  const otherKept =
    other && otherMarked > 0
      ? { mode: asked === 'flow' ? ('fixed' as const) : ('flow' as const), count: otherMarked, unsaved: other.comparison.unsaved }
      : null;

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
      const labels = { ...t.csv, status: t.review, placeOf: (item: ChangeItem) => whereText(item, t) };
      const csv = reportToCsv(finished, labels, shown ? (item) => listedIds.has(item.id) : undefined);
      downloadText(`${name}${shown ? t.export.shownSuffix(filtered) : ''}.csv`, 'text/csv;charset=utf-8', csv);
    }
    setExportOpen(false);
  };
  // The list leaves some out (narrowed, or 移動のみ folded): the CSV can be
  // of all, or of those it has, if any: a list of nothing is no use.
  const partial = finished !== null && listed.length !== finished.items.length;
  const someShown = partial && listed.length > 0;
  /** 移動のみ folded away: how many of all are those, which the list does not show at all. */
  const movedFolded = finished === null || flow || showMoved ? 0 : finished.items.filter((item) => item.kind === 'moved').length;
  const exportAll = finished && (
    <button type="button" role="menuitem" onClick={() => exportAs('csv')}>
      {partial ? t.export.csvAll(finished.items.length, movedFolded) : t.export.csv}
    </button>
  );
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
      restore(outcome.reviews, outcome.histories);
      setResumed({ kind: 'applied', name, applied: outcome.reviews.size, written: outcome.histories.size, missing: outcome.missing, switched: resume.switched });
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

  // AI: a service its user has a key for writes what each change is (see
  // core/ai). Nothing of it is loaded, and nothing sent, until it is started.
  const [aiOpen, setAiOpen] = useState(false);
  /** How many pictures of each page are still to be drawn for it. */
  const toDraw = useRef(new Map<number, number>());
  const ai = useAi({
    numberOf: (item) => numbers?.get(item.id) ?? 0,
    language: new Intl.DisplayNames(['en'], { type: 'language' }).of(document.documentElement.lang) ?? 'English',
    onWritten: take,
    subjectOf: async (item, no) => {
      const { kind, oldValue, newValue, context = null, page: at } = item;
      const itemPage = comparison.pages[at];
      // One that cannot be drawn is asked about in words, and the rest go on.
      const picture = flow || !itemPage ? null : await drawClipping(item, itemPage, older.doc.display, newer.doc.display).catch(() => null);
      const left = (toDraw.current.get(at) ?? 1) - 1;
      toDraw.current.set(at, left);
      // A page that is not on screen is let go of once the last of its pictures is drawn.
      if (itemPage && left === 0 && at !== shownPage.current) {
        if (itemPage.old !== null) older.doc.display.release(itemPage.old);
        if (itemPage.new !== null) newer.doc.display.release(itemPage.new);
      }
      return { no, kind, said: itemText(item, t), place: whereText(item, t), sheet: flow ? '' : sheetOfPair(itemPage, t), oldValue, newValue, context, picture };
    },
  });
  // What the tool can write by itself, in the language of the sheets; of running text it writes nothing.
  const { pages } = comparison;
  const written = comparison.report?.language;
  const draft = useMemo(() => {
    if (flow) return null;
    const words = messages[draftLanguage(written, languageShown(t))].draft;
    return (item: ChangeItem) => draftOf(item, pages[item.page], words);
  }, [flow, pages, written, t]);
  const aiEnd = ai.state.kind === 'ended' ? ai.state.end : null;
  /** How it ended was read: in the window, or where it was said over the drawing. */
  const [aiRead, setAiRead] = useState<typeof aiEnd>(null);
  useEffect(() => {
    if (aiOpen && aiEnd) setAiRead(aiEnd);
  }, [aiOpen, aiEnd]);
  // Once something is written, the bar has a place for it; also where that is emptied again by hand.
  const [told, setTold] = useState(false);
  useEffect(() => {
    if (!told && comparison.items.some((item) => item.history)) setTold(true);
  }, [told, comparison.items]);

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
  const repenned = useMemo(() => (finished ? repennedPages(finished) : null), [finished]);
  const throughText = useMemo(() => (finished ? throughTextPages(finished) : null), [finished]);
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
    // Closes on Escape and on a press anywhere outside the menu. The key
    // before the page has it: one Escape closes one thing.
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.stopPropagation();
      setExportOpen(false);
    };
    const onPointer = (event: Event) => {
      if (!exportRef.current?.contains(event.target as Node)) setExportOpen(false);
    };
    window.addEventListener('pointerdown', onPointer);
    window.addEventListener('keydown', onKey, true);
    return () => {
      window.removeEventListener('pointerdown', onPointer);
      window.removeEventListener('keydown', onKey, true);
    };
  }, [exportOpen]);

  // Back from the other way of comparing: the item that was selected is shown again.
  useEffect(() => {
    const id = cameBack.current;
    const item = id === null ? undefined : comparison.items.find((other) => other.id === id);
    if (!item) return;
    cameBack.current = null;
    if (selectedId === id) goTo(item);
  }, [comparison.items]);

  // The same change on several pages is shown where it is on the page on screen.
  const selectedPage = selected
    ? comparison.pages[isOnPage(selected, pageIndex) ? pageIndex : selected.page]
    : undefined;

  // Two names that differ near their end stay apart when they are cut short.
  const names = tellApart(older.name, newer.name);

  return (
    <div className="result" data-told={told || undefined}>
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
                aria-pressed={known && compareMode === value}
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
                title={value !== 'overlay' ? undefined : flow ? t.view.noOverlay : t.view.overlayHint[palette]}
                onClick={() => changeView(value)}
              >
                {t.view[value]}
              </button>
            ))}
          </div>
          <button
            type="button"
            className="ai-button"
            title={t.ai.hint}
            disabled={!finished || finished.items.length === 0}
            aria-haspopup="dialog"
            onClick={() => setAiOpen(true)}
          >
            {ai.state.kind === 'running' ? t.ai.working(ai.state.done, ai.state.total) : t.ai.button}
          </button>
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
                    The two differ from their first word, which is what is read.
                    The record stays second: put third once the list was narrowed,
                    it was missed and a list saved in its place (by two in a trial). */}
                {someShown ? (
                  <button type="button" role="menuitem" onClick={() => exportAs('csv', true)}>
                    {t.export.csvShown(listed.length)}
                  </button>
                ) : (
                  exportAll
                )}
                <button type="button" role="menuitem" onClick={() => exportAs('json')}>
                  {t.export.json}
                </button>
                {someShown && exportAll}
              </div>
            )}
          </div>
          <button type="button" className="new-button" onClick={startNew}>
            {t.newComparison.button}
          </button>
        </div>
      </header>
      <div className="result-body">
        {running && !asking && (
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
            ref={drawing}
            view={mode === 'single' ? 'single' : 'side'}
            older={older.doc.display}
            newer={newer.doc.display}
            pages={flowPages}
            printed={printed}
            onPage={(side, at) => setFlowPages((pages) => ({ ...pages, [side]: at }))}
            onMove={moved}
            together={together}
            onTogether={goTogether}
            marks={flowMarks}
            selectedId={selectedId}
            picked={standing}
            request={flowRequest}
            foundOn={find.foundOn}
            paging={paging}
            onPaging={changePaging}
            showOld={showOld}
            coloured={coloured}
            onColoured={setColoured}
            onPick={(id, side, event) => pressMarker(id, event, (item) => showBeside(item, side))}
          />
        ) : (
          <Drawing
            ref={sheetRef}
            mode={mode}
            older={older.doc.display}
            newer={newer.doc.display}
            page={page}
            marks={marks}
            selectedId={selectedId}
            picked={standing}
            focus={focus}
            fit={fit}
            showOld={showOld}
            coloured={coloured}
            onColoured={setColoured}
            sheets={sheets}
            found={found}
            foundIn={find.side}
            onPick={(id, event) => pressMarker(id, event, (item) => setSelectedId(item.id))}
          />
        )}
        {find.open && <FindBar find={find} asked={findAsked} onClose={find.close} />}
        {viewSaid && mode !== 'single' && !(said && !several) && (
          <p className="said" role="status">
            {viewSaid === 'space' ? t.view.spaceOnlySingle : t.view.turnedForOld}
            <button type="button" onClick={() => changeView('single')}>
              {t.view.toSingle}
              <kbd>1</kbd>
            </button>
          </p>
        )}
        {said && !several && (
          <p className="said" role="status">
            {t.several.said(said.count, t.review[said.status])}
            <button type="button" onClick={undo}>
              {t.list.undo}
              <kbd>{UNDO_KEYS}</kbd>
            </button>
          </p>
        )}
        {aiEnd && aiEnd !== aiRead && !aiOpen && !said && !(viewSaid && mode !== 'single') && (
          <p className="said" role="status">
            {aiEnd.aborted ? t.ai.aborted(aiEnd.written) : t.ai.ended(aiEnd.written, aiEnd.unsure, aiEnd.failed)}
            {aiEnd.stopped && (
              <button type="button" onClick={() => setAiOpen(true)}>
                {t.ai.details}
              </button>
            )}
            <button type="button" onClick={() => setAiRead(aiEnd)}>
              {t.ai.close}
            </button>
          </p>
        )}
        <ChangeList
          mode={compareMode}
          printed={printed.new}
          // Asked for as flowing text, compared page by page: a file has no text.
          noText={noText}
          // What the tool took the files for, where they are compared so.
          recognized={recognized && recognized.sure && recognized.mode === compareMode ? recognized : null}
          asking={asking}
          suggestion={suggestion}
          onSuggestion={switchMode}
          swapped={swapped}
          ordered={ordered ? { by: ordered, older: older.name, newer: newer.name } : null}
          onSwap={swap}
          resumed={resumed}
          otherKept={otherKept}
          showPage={listPage}
          textless={textless}
          outlined={outlined}
          pictured={pictured}
          repenned={repenned}
          throughText={throughText}
          timedOut={comparison.timedOut}
          items={comparison.items}
          pages={comparison.pages}
          unfiltered={unfiltered}
          listed={listed}
          filter={filter}
          onFilter={(change) => {
            setSaid(null);
            setFilter(change);
          }}
          search={search}
          onFind={(words) => {
            openFind(words);
            // A list of nothing would leave the pages without their marks.
            if (listed.length === 0) setFilter((before) => ({ ...before, query: '' }));
          }}
          numbers={numbers}
          often={often}
          showMoved={showMoved}
          onToggleMoved={() => {
            // Folded away, there is no 移動のみ to narrow the list to.
            if (showMoved) setFilter((before) => (before.kind === 'moved' && !flow ? { ...before, kind: null } : before));
            setShowMoved((v) => !v);
          }}
          onNext={keys.current.goNext}
          undo={undoHint}
          onUndo={undo}
          selectedId={selectedId}
          onPress={onPress}
          picked={picked}
          onTick={onTick}
          onPickAll={pickSeveral}
          done={comparison.report !== null}
          failed={comparison.failed}
          running={running ? progress : null}
          imageOnly={finished && { old: finished.files.old.imageOnly, new: finished.files.new.imageOnly }}
          identical={finished !== null && finished.files.old.sha256 === finished.files.new.sha256}
          onNew={startNew}
        />
      </div>
      {several && (
        <PickedBar
          items={pickedItems}
          left={picked.left}
          often={often}
          selectedId={selectedId}
          folded={folded}
          onFold={() => setFolded((v) => !v)}
          onShow={goTo}
          onDrop={(items) => {
            const left = pickNoneOf(picked, items);
            pick(left, listed);
          }}
          onClear={clear}
          onStatus={mark}
          onNotes={annotateAll}
          askNote={askNote}
          onNext={goNext}
        />
      )}
      {!several && !selected && summary && (
        <SummaryBar
          count={summary.count}
          changes={summary.changes}
          often={often}
          filtered={filtered}
          folded={folded}
          onFold={() => setFolded((v) => !v)}
          onPick={(items) => {
            if (items.length > 1) pick(pickOnly(items, OVERVIEW), items);
            else press(items[0]!, NOT_HELD);
          }}
        />
      )}
      {/* Always there, but where nothing changed and there is nothing to pick,
          and while the tool asks how to compare: there is no list to pick from yet. */}
      {!several && !selected && !summary && !asking && (running || comparison.items.length > 0) && (
        <EmptyBar folded={folded} onFold={() => setFolded((v) => !v)} />
      )}
      {!several && selected && (selectedPage || flow) && (
        <DetailBar
          item={selected}
          number={numbers?.get(selected.id)}
          folded={folded}
          onFold={() => setFolded((v) => !v)}
          page={flow ? null : selectedPage!}
          onPages={!flow && selected.repeats ? sidePagesOf(selected, comparison.pages) : null}
          onSheets={!flow && selected.repeats ? sheetsOfPages(comparison.pages, pagesOf(selected), t) : ''}
          printed={printed}
          older={older.doc.display}
          newer={newer.doc.display}
          onReview={annotate}
          told={told}
          onWrite={(id, patch) => {
            // It stays in a list narrowed to words it no longer has.
            setMarking({ ids: new Set([id]), filter });
            write(id, patch);
          }}
          onStatus={mark}
          askNote={askNote}
          onNext={goNext}
          offer={
            others > 0 ? (
              <>
                {t.several.others(others)}
                <button type="button" onClick={() => pick(takeUp(picked), listed)}>
                  {t.several.back}
                </button>
              </>
            ) : same.length > 1 ? (
              <button type="button" onClick={() => pick(pickOnly(same, selected.id), same)}>
                {t.several.same(same.length)}
              </button>
            ) : null
          }
          onSummary={summary ? backToSummary : null}
        />
      )}
      {dropped && (
        <DropAsk
          // Dropped anew, it is asked anew.
          key={dropped.map((file) => file.name).join('\n')}
          names={dropped.filter((file) => !isRecordFile(file)).map((file) => file.name)}
          unsaved={unsaved}
          onStart={onTakeDropped}
          onLeave={onLeaveDropped}
        />
      )}
      {finished && (
        <AiDialog
          open={aiOpen}
          onClose={() => setAiOpen(false)}
          settings={aiSettings}
          onSettings={onAiSettings}
          listed={listed}
          narrowed={filtered}
          pictures={!flow}
          draft={draft}
          onWrite={(texts) => take(texts, listed)}
          state={ai.state}
          onStart={(service, settings, plan) => {
            toDraw.current = new Map();
            for (const { page: at } of plan.ask) toDraw.current.set(at, (toDraw.current.get(at) ?? 0) + 1);
            ai.start(service, settings, plan);
          }}
          onStop={ai.stop}
        />
      )}
    </div>
  );
}
