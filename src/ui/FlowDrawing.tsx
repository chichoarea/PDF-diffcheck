import { useEffect, useImperativeHandle, useRef, useState, type ReactNode, type Ref, type RefObject } from 'react';
import type { PdfDocument } from '../core/engine';
import type { Rect } from '../core/geometry';
import { DEFAULT_PARAMS } from '../core/params';
import { DocumentViewer, type MarksByPage } from '../viewer/DocumentViewer';
import type { FlowPlace, Reading } from '../viewer/flowPlaces';
import type { Side } from '../viewer/markers';
import type { Found } from '../viewer/MarkerLayer';
import { PictureWorker } from '../viewer/PictureWorker';
import type { Moved } from '../viewer/strip';
import { ColourSwitch } from './ColourSwitch';
import { PageNumber } from './PageNumber';
import { PagingSwitch } from './PagingSwitch';
import type { Paging } from './paging';
import { TogetherSwitch } from './TogetherSwitch';
import { useMessages } from './useMessages';
import { printedText, type Printed } from './sheetText';

type Doc = PdfDocument<HTMLCanvasElement>;

/** The markers of each file, by page (see flowMarkers). */
export type FlowMarks = Record<Side, MarksByPage>;

/**
 * Where a file goes: to a line of a page, which is brought to the middle, or to
 * a place that comes to stand where it says; `within`: with no gap above or
 * below the pages; `level`: beside the line the other file goes to.
 */
export type FlowGoal = { page: number; line: Rect } | (FlowPlace & { within?: boolean; level?: boolean });

/**
 * "Go there": a new object each time, even for the same place. A side that is
 * null stays where it is. `id`: the item it is about, which flashes.
 */
export interface FlowRequest {
  id: string | null;
  old: FlowGoal | null;
  new: FlowGoal | null;
}

/** Where a key takes a file: a screen on or back, a page, or an end of the file. */
export type PageKey = 'screenDown' | 'screenUp' | 'next' | 'previous' | 'first' | 'last';

/** What is on screen, and what the keys do to it. */
export interface FlowDrawingHandle {
  /** What of a file is on screen; null for one that is not shown. */
  reading: (side: Side) => Reading | null;
  /** The page a file is at, by the number over it; null for one that is not shown. */
  page: (side: Side) => number | null;
  /** Whether a file is still where it was put. */
  isAt: (side: Side, at: FlowPlace) => boolean;
  /** A file goes along to a place with the other one, which the reader moved; or, on being told to, wherever that one is (`level`). */
  follow: (side: Side, at: FlowPlace, level?: boolean) => void;
  /** The file the keys are for: the one under the pointer; else the new one, or the only one shown. */
  keyed: () => Side;
  go: (side: Side, key: PageKey) => void;
  /** Larger or smaller by a factor; null: as wide as the pane again. */
  zoom: (side: Side, factor: number | null) => void;
}

interface Props {
  ref: Ref<FlowDrawingHandle>;
  /** 並列: the old file left, the new one right. 単体: the new file alone. */
  view: 'single' | 'side';
  older: Doc;
  newer: Doc;
  /** The page each file is at, as its viewer says (`onPage`); and where one begins that is put up. */
  pages: Record<Side, number>;
  /** The number printed on each page of each file, where it has one (see FlowPageReport.printed). */
  printed: Printed;
  onPage: (side: Side, page: number) => void;
  /** Null until the comparison is done. */
  marks: FlowMarks | null;
  selectedId: string | null;
  /** The items picked, which stand out with the selected one (see Picked). */
  picked: ReadonlySet<string>;
  request: FlowRequest | null;
  /** The words looked for on a page (see useFind). */
  foundOn: (side: Side, page: number) => Found | null;
  /** The pages follow one another, or there is one at a time (see PagingSwitch). */
  paging: Paging;
  onPaging: (paging: Paging) => void;
  /** 単体 only: show the old file for as long as this is true. */
  showOld: boolean;
  /** The pages in their own colours, where they have any (see ColourSwitch). */
  coloured: boolean;
  onColoured: (coloured: boolean) => void;
  /** A marker pressed on a page of one of the files, with the click that did. */
  onPick: (id: string, side: Side, event: PointerEvent) => void;
  /** The reader moved a file: scrolled, dragged or zoomed it, or went to another page of it, which is there now. */
  onMove: (side: Side) => void;
  /** 並列: the two files go together (see TogetherSwitch). */
  together: boolean;
  onTogether: (together: boolean) => void;
}

/** One file: a bar that says which and goes through its pages, and the pages. */
function FilePane(props: {
  side: Side;
  /** Which of the panes this is, and where it leaves its viewer. */
  slot: string;
  viewers: RefObject<Map<string, DocumentViewer>>;
  doc: Doc;
  page: number;
  paging: Paging;
  onPage: (page: number) => void;
  marks: MarksByPage | null;
  dim: boolean;
  selectedId: string | null;
  picked: ReadonlySet<string>;
  foundOn: Props['foundOn'];
  onPick: (id: string, event: PointerEvent) => void;
  /** Said after the file's name: 単体, how to see the other one. */
  hint?: string;
  /** The number printed on each page of this file. */
  printed: readonly (string | undefined)[];
  coloured: boolean;
  /** Whether the pages shown have colours. */
  onColour: (has: boolean) => void;
  onMove: () => void;
  /** At the end of the bar. */
  end?: ReactNode;
  /** In the corner of the pages. */
  corner?: ReactNode;
}) {
  const { side, doc, page, paging, marks, dim, selectedId, picked, foundOn, coloured, slot, viewers } = props;
  const t = useMessages();
  const hostRef = useRef<HTMLDivElement>(null);
  const viewerRef = useRef<DocumentViewer | null>(null);
  const latest = useRef(props);
  latest.current = props;
  /** Where the viewer was as it was taken down; in development React does so once with each new pane, and puts it up again. */
  const left = useRef<FlowPlace | null>(null);

  // The effects below run in this order after every render, so each one
  // finds the viewer and the file that the ones before it set up.
  useEffect(() => {
    const pictures = new PictureWorker(DEFAULT_PARAMS.pixel);
    const viewer = new DocumentViewer(hostRef.current!, {
      onPick: (id, event) => latest.current.onPick(id, event),
      onPage: (page) => latest.current.onPage(page),
      onMove: () => latest.current.onMove(),
      grey: (picture) => pictures.grey(picture),
      onColour: (has) => latest.current.onColour(has),
    });
    viewerRef.current = viewer;
    viewers.current.set(slot, viewer);
    return () => {
      left.current = viewer.reading;
      viewers.current.delete(slot);
      viewer.destroy();
      pictures.destroy();
    };
  }, []);

  // The page is where a file begins that is put up; from then on the viewer
  // says which it is at.
  useEffect(() => {
    const viewer = viewerRef.current!;
    viewer.show(doc, paging === 'continuous', Math.min(page, doc.pages.length - 1));
    if (left.current) viewer.goTo(left.current);
    left.current = null;
  }, [doc, paging]);

  useEffect(() => {
    viewerRef.current!.setMarks(marks, dim);
  }, [doc, paging, marks, dim]);

  useEffect(() => {
    viewerRef.current!.setFound((at) => foundOn(side, at));
  }, [doc, paging, side, foundOn]);

  useEffect(() => {
    viewerRef.current!.setSelected(selectedId, picked);
  }, [selectedId, picked]);

  useEffect(() => {
    viewerRef.current!.setColoured(coloured);
  }, [coloured]);

  const total = doc.pages.length;
  const shown = Math.min(page, total - 1);
  const turnTo = (next: number) => viewerRef.current!.turnTo(next);
  const name = side === 'old' ? t.slot.old : t.slot.new;
  const onPaper = printedText(props.printed, shown, t);
  return (
    <section className="file-pane" data-side={side}>
      <header className="pane-bar">
        <span className="pane-name">
          {name}
          {/* The number on the paper, where it is another than the one in the pager beside it. */}
          {onPaper !== '' && <span className="pane-sheet">{onPaper}</span>}
          {props.hint && <span className="pane-hint">{props.hint}</span>}
        </span>
        <nav className="pager">
          <button
            type="button"
            onClick={() => turnTo(shown - 1)}
            disabled={shown === 0}
            aria-label={`${name} ${t.page.previous}`}
            title={`${t.page.previous} (←)`}
          >
            ‹
          </button>
          <span className="pager-position">
            <PageNumber value={shown + 1} total={total} label={`${name} ${t.page.number}`} onGo={(n) => turnTo(n - 1)} />
            <span>{t.page.of(total)}</span>
          </span>
          <button
            type="button"
            onClick={() => turnTo(shown + 1)}
            disabled={shown >= total - 1}
            aria-label={`${name} ${t.page.next}`}
            title={`${t.page.next} (→)`}
          >
            ›
          </button>
        </nav>
        {props.end}
      </header>
      <div className="pane" ref={hostRef}>
        {props.corner}
      </div>
    </section>
  );
}

const AT_ONCE: Moved = { by: 0, toEnd: false };

/** What a key does to a file. */
const PAGE_KEYS: Record<PageKey, (viewer: DocumentViewer) => void> = {
  screenDown: (viewer) => viewer.scrollScreen(1),
  screenUp: (viewer) => viewer.scrollScreen(-1),
  next: (viewer) => viewer.turnTo(viewer.page + 1),
  previous: (viewer) => viewer.turnTo(viewer.page - 1),
  first: (viewer) => viewer.goToEnd('start'),
  last: (viewer) => viewer.goToEnd('end'),
};

/**
 * The centre of the screen for flowing text: the two files next to each
 * other, each at a page of its own, since the text of one page of the old
 * file may be anywhere in the new one.
 */
export function FlowDrawing(props: Props) {
  const { view, older, newer, pages, onPage, marks, selectedId, request, showOld, onPick, onColoured, paging } = props;
  const t = useMessages();
  /** The pages shown of each file have colours. */
  const [hasColour, setHasColour] = useState({ old: false, new: false });
  const shows: readonly Side[] = view === 'side' ? ['old', 'new'] : [showOld ? 'old' : 'new'];
  const switching = shows.some((side) => hasColour[side]);
  const coloured = props.coloured && switching;
  // 単体 swaps the file in one pane; a pane of its own for each file otherwise.
  const slotOf = (side: Side) => (view === 'single' ? 'single' : side);
  const viewers = useRef(new Map<string, DocumentViewer>());
  /** What shows a file; nothing where it is not shown. */
  const viewer = (side: Side) => (shows.includes(side) ? viewers.current.get(slotOf(side)) : undefined);
  // After the effects of the panes: each has its file by now. The one that
  // goes to a line comes first, of two the new one: at an end of the file the
  // line cannot come to the middle, and the other file has its own beside it.
  useEffect(() => {
    if (!request) return;
    let down: number | undefined;
    for (const side of request.new && 'line' in request.new ? (['new', 'old'] as const) : (['old', 'new'] as const)) {
      const [goal, at] = [request[side], viewer(side)];
      if (!goal || !at) continue;
      if ('line' in goal) {
        at.focus(goal.page, goal.line, down);
        down ??= at.downOf(goal.page, goal.line.y + goal.line.height / 2);
      } else at.goTo(goal.level && down !== undefined ? { ...goal, place: { ...goal.place, down } } : goal, goal.within);
      if (request.id !== null) at.flash(request.id);
    }
  }, [request]);
  useImperativeHandle(props.ref, () => ({
    reading: (side) => viewer(side)?.reading ?? null,
    page: (side) => viewer(side)?.page ?? null,
    isAt: (side, at) => viewer(side)?.isAt(at) === true,
    follow: (side, at, level = false) => {
      const led = viewer(side === 'old' ? 'new' : 'old');
      viewer(side)?.follow(at, level || !led ? AT_ONCE : led.moved);
    },
    keyed: () => shows.find((side) => viewer(side)?.hovered) ?? shows.at(-1)!,
    go: (side, key) => {
      const at = viewer(side);
      if (at) PAGE_KEYS[key](at);
    },
    zoom: (side, factor) => (factor === null ? viewer(side)?.fit() : viewer(side)?.zoomBy(factor)),
  }));
  const pane = (side: Side) => (
    <FilePane
      key={slotOf(side)}
      slot={slotOf(side)}
      viewers={viewers}
      side={side}
      doc={side === 'old' ? older : newer}
      page={pages[side]}
      paging={paging}
      onPage={(page) => onPage(side, page)}
      marks={marks?.[side] ?? null}
      dim={view === 'single' && !coloured}
      selectedId={selectedId}
      picked={props.picked}
      foundOn={props.foundOn}
      onPick={(id, event) => onPick(id, side, event)}
      hint={view === 'single' && side === 'new' ? t.view.holdSpace : undefined}
      printed={props.printed[side]}
      coloured={coloured}
      onColour={(has) => setHasColour((before) => (before[side] === has ? before : { ...before, [side]: has }))}
      onMove={() => props.onMove(side)}
      end={
        <>
          {/* Between the two files: at the end of the first one's bar. */}
          {view === 'side' && side === 'old' && <TogetherSwitch together={props.together} onTogether={props.onTogether} />}
          {side === shows.at(-1) && switching && <ColourSwitch coloured={coloured} onColoured={onColoured} />}
        </>
      }
      corner={side === shows.at(-1) && <PagingSwitch paging={paging} onPaging={props.onPaging} />}
    />
  );
  return (
    <div className="file-panes">
      {view === 'side' ? (
        <>
          {pane('old')}
          {pane('new')}
        </>
      ) : (
        pane(showOld ? 'old' : 'new')
      )}
    </div>
  );
}
