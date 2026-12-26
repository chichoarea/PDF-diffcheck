import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { PdfDocument } from '../core/engine';
import { IDENTITY, type Rect } from '../core/geometry';
import { DEFAULT_PARAMS } from '../core/params';
import type { Marker, Side } from '../viewer/markers';
import { PictureWorker } from '../viewer/PictureWorker';
import { pageSource } from '../viewer/source';
import { SyncViewer } from '../viewer/SyncViewer';
import { ColourSwitch } from './ColourSwitch';
import { PageNumber } from './PageNumber';
import { useMessages } from './useMessages';
import { printedText, type Printed } from './sheetText';

type Doc = PdfDocument<HTMLCanvasElement>;

/** The markers of each file, by page (see flowMarkers). */
export interface FlowMarks {
  old: ReadonlyMap<number, readonly Marker[]>;
  new: ReadonlyMap<number, readonly Marker[]>;
}

/**
 * "Go to this item": a new object each time, even for the same item. A side
 * that is null stays where it is.
 */
export interface FlowFocusRequest {
  id: string;
  old: Rect | null;
  new: Rect | null;
}

interface Props {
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
  focus: FlowFocusRequest | null;
  /** 単体 only: show the old file for as long as this is true. */
  showOld: boolean;
  /** The pages in their own colours, where they have any (see ColourSwitch). */
  coloured: boolean;
  onColoured: (coloured: boolean) => void;
  /** A marker pressed on a page of one of the files, with the click that did. */
  onPick: (id: string, side: Side, event: PointerEvent) => void;
}

const NONE: readonly Marker[] = [];

/** One file: a bar that says which and pages through it, and one of its pages. */
function FilePane(props: {
  side: Side;
  doc: Doc;
  page: number;
  onPage: (page: number) => void;
  markers: readonly Marker[];
  dim: boolean;
  selectedId: string | null;
  picked: ReadonlySet<string>;
  focus: FlowFocusRequest | null;
  onPick: (id: string, event: PointerEvent) => void;
  /** Said after the file's name: 単体, how to see the other one. */
  hint?: string;
  /** The number printed on each page of this file. */
  printed: readonly (string | undefined)[];
  coloured: boolean;
  /** Whether the page shown has colours. */
  onColour: (has: boolean) => void;
  /** At the end of the bar. */
  end?: ReactNode;
}) {
  const { side, doc, page, onPage, markers, dim, selectedId, picked, focus, coloured } = props;
  const t = useMessages();
  const hostRef = useRef<HTMLDivElement>(null);
  const viewerRef = useRef<SyncViewer | null>(null);
  const onPickRef = useRef(props.onPick);
  onPickRef.current = props.onPick;
  const onColourRef = useRef(props.onColour);
  onColourRef.current = props.onColour;
  /** The page was put up in this very update: arrive in place, do not glide. */
  const fresh = useRef(false);
  /** The page about to be shown was turned to from the top of the one after it. */
  const fromBelow = useRef(false);
  const total = doc.pages.length;
  const shown = Math.min(page, total - 1);
  const onTurnRef = useRef((_step: 1 | -1) => {});
  onTurnRef.current = (step) => {
    const next = shown + step;
    if (next < 0 || next >= total) return;
    fromBelow.current = step < 0;
    onPage(next);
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
    });
    viewerRef.current = viewer;
    return () => {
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
    viewerRef.current!.setSelected(selectedId, picked);
  }, [doc, shown, selectedId, picked]);

  useEffect(() => {
    viewerRef.current!.setColoured(coloured);
  }, [coloured]);

  const target = focus?.[side] ?? null;
  useEffect(() => {
    if (!focus || !target) return;
    viewerRef.current!.focus(target, !fresh.current);
    viewerRef.current!.flash(focus.id);
  }, [focus]);

  useEffect(() => {
    fresh.current = false;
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
            onClick={() => onPage(Math.max(0, shown - 1))}
            disabled={shown === 0}
            aria-label={`${name} ${t.page.previous}`}
          >
            ‹
          </button>
          <span className="pager-position">
            <PageNumber value={shown + 1} total={total} label={`${name} ${t.page.number}`} onGo={(n) => onPage(n - 1)} />
            <span>{t.page.of(total)}</span>
          </span>
          <button
            type="button"
            onClick={() => onPage(Math.min(total - 1, shown + 1))}
            disabled={shown >= total - 1}
            aria-label={`${name} ${t.page.next}`}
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
  const { view, older, newer, pages, onPage, marks, selectedId, focus, showOld, onPick, onColoured } = props;
  const t = useMessages();
  /** The page shown of each file has colours. */
  const [hasColour, setHasColour] = useState({ old: false, new: false });
  const shows: readonly Side[] = view === 'side' ? ['old', 'new'] : [showOld ? 'old' : 'new'];
  const switching = shows.some((side) => hasColour[side]);
  const coloured = props.coloured && switching;
  const pane = (side: Side) => (
    <FilePane
      // 単体 swaps the file in one pane; a pane of its own for each file otherwise.
      key={view === 'single' ? 'single' : side}
      side={side}
      doc={side === 'old' ? older : newer}
      page={pages[side]}
      onPage={(page) => onPage(side, page)}
      markers={marks?.[side].get(pages[side]) ?? NONE}
      dim={view === 'single' && !coloured}
      selectedId={selectedId}
      picked={props.picked}
      focus={focus}
      onPick={(id, event) => onPick(id, side, event)}
      hint={view === 'single' && side === 'new' ? t.view.holdSpace : undefined}
      printed={props.printed[side]}
      coloured={coloured}
      onColour={(has) => setHasColour((before) => (before[side] === has ? before : { ...before, [side]: has }))}
      end={side === shows.at(-1) && switching && <ColourSwitch coloured={coloured} onColoured={onColoured} />}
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
