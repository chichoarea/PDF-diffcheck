import { useEffect, useImperativeHandle, useRef, useState, type ReactNode, type Ref, type RefObject } from 'react';
import type { PdfDocument } from '../core/engine';
import { IDENTITY, type Rect } from '../core/geometry';
import { DEFAULT_PARAMS } from '../core/params';
import type { FlowPlace, Reading } from '../viewer/flowPlaces';
import type { Marker, Side } from '../viewer/markers';
import type { Found } from '../viewer/MarkerLayer';
import { PictureWorker } from '../viewer/PictureWorker';
import { pageSource } from '../viewer/source';
import { SyncViewer } from '../viewer/SyncViewer';
import type { PagePlace } from '../viewer/viewMath';
import { ColourSwitch } from './ColourSwitch';
import { PageNumber } from './PageNumber';
import { TogetherSwitch } from './TogetherSwitch';
import { useMessages } from './useMessages';
import { printedText, type Printed } from './sheetText';

type Doc = PdfDocument<HTMLCanvasElement>;

/** The markers of each file, by page (see flowMarkers). */
export interface FlowMarks {
  old: ReadonlyMap<number, readonly Marker[]>;
  new: ReadonlyMap<number, readonly Marker[]>;
}

/**
 * Where a file goes on its page: a line that is brought to the middle, or one
 * that comes to stand where it says (`within`: with no gap above or below the page).
 */
export type FlowGoal = { line: Rect } | { place: PagePlace; within?: boolean };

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
  /** Whether a file is still where it was put. */
  isAt: (side: Side, at: FlowPlace) => boolean;
  /** A file goes along with the other one, to a place of the page it shows; false where it shows another page, or is not shown. */
  put: (side: Side, at: FlowPlace) => boolean;
  /** The file the keys are for: the one under the pointer; else the new one, or the only one shown. */
  keyed: () => Side;
  go: (side: Side, key: PageKey) => void;
  /** Larger or smaller by a factor; null: as wide as the pane again. */
  zoom: (side: Side, factor: number | null) => void;
}

/** What a pane leaves for its parent: its viewer, and how a key turns its pages. */
interface PaneHandle {
  viewer: SyncViewer;
  go: (key: PageKey) => void;
}

interface Props {
  ref: Ref<FlowDrawingHandle>;
  /** 並列: the old file left, the new one right. 単体: the new file alone. */
  view: 'single' | 'side';
  older: Doc;
  newer: Doc;
  /** The page of each file that is shown: each file is paged on its own. */
  pages: { old: number; new: number };
  /** The number printed on each page of each file, where it has one (see FlowPageReport.printed). */
  printed: Printed;
  onPage: (side: Side, page: number) => void;
  /** Null until the comparison is done. */
  marks: FlowMarks | null;
  selectedId: string | null;
  /** The items picked, which stand out with the selected one (see Picked). */
  picked: ReadonlySet<string>;
  request: FlowRequest | null;
  /** The words looked for on the page shown of each file (see useFind). */
  found: Record<Side, Found | null>;
  /** 単体 only: show the old file for as long as this is true. */
  showOld: boolean;
  /** The pages in their own colours, where they have any (see ColourSwitch). */
  coloured: boolean;
  onColoured: (coloured: boolean) => void;
  /** A marker pressed on a page of one of the files, with the click that did. */
  onPick: (id: string, side: Side, event: PointerEvent) => void;
  /** The reader moved a file: scrolled, dragged or zoomed it, or turned to another page of it, which is there now. */
  onMove: (side: Side) => void;
  /** 並列: the two files go together (see TogetherSwitch). */
  together: boolean;
  onTogether: (together: boolean) => void;
}

const NONE: readonly Marker[] = [];

/** One file: a bar that says which and pages through it, and one of its pages. */
function FilePane(props: {
  side: Side;
  /** Which of the panes this is, and where it leaves its handle. */
  slot: string;
  handles: RefObject<Map<string, PaneHandle>>;
  doc: Doc;
  page: number;
  onPage: (page: number) => void;
  markers: readonly Marker[];
  dim: boolean;
  selectedId: string | null;
  picked: ReadonlySet<string>;
  request: FlowRequest | null;
  found: Found | null;
  onPick: (id: string, event: PointerEvent) => void;
  /** Said after the file's name: 単体, how to see the other one. */
  hint?: string;
  /** The number printed on each page of this file. */
  printed: readonly (string | undefined)[];
  coloured: boolean;
  /** Whether the page shown has colours. */
  onColour: (has: boolean) => void;
  onMove: () => void;
  /** At the end of the bar. */
  end?: ReactNode;
}) {
  const { side, doc, page, onPage, markers, dim, selectedId, picked, request, found, coloured, slot, handles } = props;
  const t = useMessages();
  const hostRef = useRef<HTMLDivElement>(null);
  const viewerRef = useRef<SyncViewer | null>(null);
  const onPickRef = useRef(props.onPick);
  onPickRef.current = props.onPick;
  const onColourRef = useRef(props.onColour);
  onColourRef.current = props.onColour;
  const onMoveRef = useRef(props.onMove);
  onMoveRef.current = props.onMove;
  /** The page was put up in this very update: arrive in place, do not glide. */
  const fresh = useRef(false);
  /** The page about to be shown was turned to from the top of the one after it, or is gone to for the end of the file. */
  const fromBelow = useRef(false);
  /** …and it was the reader who did: once it is there, that is a move like any other. */
  const byReader = useRef(false);
  const total = doc.pages.length;
  const shown = Math.min(page, total - 1);
  /** The reader goes to another page: to its top, or its bottom. */
  const turnTo = (next: number, at: 'start' | 'end' = 'start') => {
    if (next < 0 || next >= total || next === shown) return;
    fromBelow.current = at === 'end';
    byReader.current = true;
    onPage(next);
  };
  const onTurnRef = useRef((_step: 1 | -1) => {});
  onTurnRef.current = (step) => turnTo(shown + step, step < 0 ? 'end' : 'start');
  const goRef = useRef((_key: PageKey) => {});
  goRef.current = (key) => {
    const viewer = viewerRef.current!;
    /** To an end of the file. */
    const goTo = (next: number, at: 'start' | 'end') => (next === shown ? viewer.scrollTo(at) : turnTo(next, at));
    switch (key) {
      case 'screenDown':
        return viewer.scrollScreen(1);
      case 'screenUp':
        return viewer.scrollScreen(-1);
      case 'next':
        return turnTo(shown + 1);
      case 'previous':
        return turnTo(shown - 1);
      case 'first':
        return goTo(0, 'start');
      case 'last':
        return goTo(total - 1, 'end');
    }
  };

  // The effects below run in this order after every render, so each one
  // finds the viewer and the page that the ones before it set up.
  useEffect(() => {
    const pictures = new PictureWorker(DEFAULT_PARAMS.pixel);
    const viewer = new SyncViewer([hostRef.current!], {
      onPick: (id, event) => onPickRef.current(id, event),
      fit: 'width',
      onTurn: (step) => onTurnRef.current(step),
      grey: (picture) => pictures.grey(picture),
      onColour: (has) => onColourRef.current(has),
      onMove: () => onMoveRef.current(),
    });
    viewerRef.current = viewer;
    handles.current.set(slot, { viewer, go: (key) => goRef.current(key) });
    return () => {
      handles.current.delete(slot);
      viewer.destroy();
      pictures.destroy();
    };
  }, []);

  useEffect(() => {
    const at = fromBelow.current ? 'end' : 'start';
    fromBelow.current = false;
    viewerRef.current!.show([[{ source: pageSource({ doc, pageIndex: shown }), frame: IDENTITY }]], null, at);
    fresh.current = true;
  }, [doc, shown]);

  useEffect(() => {
    viewerRef.current!.setMarks([[{ markers, dim }]]);
  }, [doc, shown, markers, dim]);

  useEffect(() => {
    viewerRef.current!.setFound([[found]]);
  }, [doc, shown, found]);

  useEffect(() => {
    viewerRef.current!.setSelected(selectedId, picked);
  }, [doc, shown, selectedId, picked]);

  useEffect(() => {
    viewerRef.current!.setColoured(coloured);
  }, [coloured]);

  const goal = request?.[side] ?? null;
  useEffect(() => {
    if (!request || !goal) return;
    const viewer = viewerRef.current!;
    if ('place' in goal) viewer.goTo(goal.place, goal.within);
    else viewer.focus(goal.line, !fresh.current);
    if (request.id !== null) viewer.flash(request.id);
  }, [request]);

  useEffect(() => {
    fresh.current = false;
    if (!byReader.current) return;
    byReader.current = false;
    onMoveRef.current();
  });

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
      <div className="pane" ref={hostRef} />
    </section>
  );
}

/**
 * The centre of the screen for flowing text: the two files next to each
 * other, each at a page of its own, since the text of one page of the old
 * file may be anywhere in the new one.
 */
export function FlowDrawing(props: Props) {
  const { view, older, newer, pages, onPage, marks, selectedId, request, showOld, onPick, onColoured } = props;
  const t = useMessages();
  /** The page shown of each file has colours. */
  const [hasColour, setHasColour] = useState({ old: false, new: false });
  const shows: readonly Side[] = view === 'side' ? ['old', 'new'] : [showOld ? 'old' : 'new'];
  const switching = shows.some((side) => hasColour[side]);
  const coloured = props.coloured && switching;
  // 単体 swaps the file in one pane; a pane of its own for each file otherwise.
  const slotOf = (side: Side) => (view === 'single' ? 'single' : side);
  const handles = useRef(new Map<string, PaneHandle>());
  useImperativeHandle(props.ref, () => {
    const page = (side: Side) => Math.min(pages[side], (side === 'old' ? older : newer).pages.length - 1);
    const pane = (side: Side) => (shows.includes(side) ? handles.current.get(slotOf(side)) : undefined);
    const viewer = (side: Side) => pane(side)?.viewer;
    return {
      reading: (side) => {
        const reading = viewer(side)?.reading;
        return reading ? { page: page(side), ...reading } : null;
      },
      isAt: (side, at) => page(side) === at.page && viewer(side)?.isAt(at.place) === true,
      put: (side, at) => {
        const there = page(side) === at.page ? viewer(side) : undefined;
        there?.follow(at.place, viewer(side === 'old' ? 'new' : 'old')?.movedBy ?? 0);
        return there !== undefined;
      },
      keyed: () => shows.find((side) => viewer(side)?.hovered) ?? shows.at(-1)!,
      go: (side, key) => pane(side)?.go(key),
      zoom: (side, factor) => (factor === null ? viewer(side)?.refit() : viewer(side)?.zoomBy(factor)),
    };
  });
  const pane = (side: Side) => (
    <FilePane
      key={slotOf(side)}
      slot={slotOf(side)}
      handles={handles}
      side={side}
      doc={side === 'old' ? older : newer}
      page={pages[side]}
      onPage={(page) => onPage(side, page)}
      markers={marks?.[side].get(pages[side]) ?? NONE}
      dim={view === 'single' && !coloured}
      selectedId={selectedId}
      picked={props.picked}
      request={request}
      found={props.found[side]}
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
