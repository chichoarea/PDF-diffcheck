import { useEffect, useRef } from 'react';
import type { PdfDocument } from '../core/engine';
import { IDENTITY, type Rect, type Similarity } from '../core/geometry';
import { DEFAULT_PARAMS } from '../core/params';
import type { PlacedApart } from '../core/apart';
import type { Registration } from '../core/registration';
import type { Marker } from '../viewer/markers';
import { OverlayCompositor } from '../viewer/OverlayCompositor';
import { overlaySource, pageSource } from '../viewer/source';
import { SyncViewer, type LayerMarks, type PaneContent } from '../viewer/SyncViewer';
import type { ViewCenter } from '../viewer/viewMath';
import { useMessages } from './useMessages';

type Doc = PdfDocument<HTMLCanvasElement>;

export type ViewMode = 'single' | 'side' | 'overlay';

/** Which page of each file is on screen, and how the old one lines up. */
export interface PagePair {
  index: number;
  old: number | null;
  new: number | null;
  /** How the two pages are shown together (one scale). */
  transform: Similarity;
  /** How they were compared (a scale for each direction): 重ね draws the old page so. */
  registration: Registration;
  /** The figures that were compared by themselves (see apart.ts). */
  apart?: readonly PlacedApart[] | undefined;
}

export interface PageMarks {
  old: readonly Marker[];
  new: readonly Marker[];
}

/** "Go to this item": a new object each time, even for the same item. */
export interface FocusRequest {
  id: string;
  /** In the shared frame (see referenceBox). */
  rect: Rect;
  animate: boolean;
}

interface Props {
  mode: ViewMode;
  older: Doc;
  newer: Doc;
  page: PagePair;
  /** Null until this page has been compared. */
  marks: PageMarks | null;
  selectedId: string | null;
  /** The items picked, which stand out with the selected one (see Picked). */
  picked: ReadonlySet<string>;
  focus: FocusRequest | null;
  /** Each new number shows all of the page again. */
  fit: number;
  /** 単体 only: show the old page for as long as this is true. */
  showOld: boolean;
  /** What the sheet shown is called on its own paper in each file (see sheetText); '' where it does not say. */
  sheets: { old: string; new: string };
  /** A marker pressed, with the click that did. */
  onPick: (id: string, event: PointerEvent) => void;
}

function contentsFor(
  mode: ViewMode,
  older: Doc,
  newer: Doc,
  page: PagePair,
  compositor: OverlayCompositor | null,
): PaneContent[] {
  const oldRef = page.old !== null ? { doc: older, pageIndex: page.old } : null;
  const newRef = page.new !== null ? { doc: newer, pageIndex: page.new } : null;
  const both = oldRef !== null && newRef !== null;
  const oldLayer = oldRef && { source: pageSource(oldRef), frame: both ? page.transform : IDENTITY };
  const newLayer = newRef && { source: pageSource(newRef), frame: IDENTITY };
  if (mode === 'side') return [[oldLayer], [newLayer]];
  // 重ね: both pages composed into one picture, in the new page's frame.
  if (mode === 'overlay' && both && compositor) {
    return [[{ source: overlaySource(oldRef, page.registration, newRef, compositor, page.apart), frame: IDENTITY }]];
  }
  // 単体: the new page, with the old one underneath for the Space key. A
  // page only one file has is shown as it is, in every mode.
  if (mode === 'single' && both) return [[newLayer, oldLayer]];
  return [[newLayer ?? oldLayer]];
}

function marksFor(mode: ViewMode, page: PagePair, marks: PageMarks | null): (LayerMarks | null)[][] {
  if (!marks) return [];
  if (mode === 'side') {
    return [[{ markers: marks.old, dim: false }], [{ markers: marks.new, dim: false }]];
  }
  // 単体 lowers the contrast around the changes; 重ね already shows them in
  // colour, so the picture is left as it is.
  const dim = mode === 'single';
  const newSide = { markers: marks.new, dim };
  const oldSide = { markers: marks.old, dim };
  if (mode === 'single' && page.old !== null && page.new !== null) return [[newSide, oldSide]];
  return [[page.new !== null ? newSide : oldSide]];
}

/** The centre of the screen: the drawing, with its change markers. */
export function Drawing(props: Props) {
  const { mode, older, newer, page, marks, selectedId, picked, focus, fit, showOld, sheets } = props;
  const t = useMessages();
  const hostRef = useRef<HTMLDivElement>(null);
  const viewerRef = useRef<SyncViewer | null>(null);
  const compositorRef = useRef<OverlayCompositor | null>(null);
  const onPickRef = useRef(props.onPick);
  onPickRef.current = props.onPick;
  /** The view of the viewer that was just replaced (the mode changed). */
  const carried = useRef<ViewCenter | null>(null);
  const shown = useRef<{ viewer: SyncViewer; older: Doc; newer: Doc; index: number } | null>(null);

  // The effects below run in this order after every render, so each one
  // finds the viewer and the page that the ones before it set up.
  useEffect(() => {
    const panes = [...hostRef.current!.children] as HTMLElement[];
    const viewer = new SyncViewer(panes, { onPick: (id, event) => onPickRef.current(id, event) });
    viewerRef.current = viewer;
    // Fixed defaults, the same ones the Report records.
    const compositor = mode === 'overlay' ? new OverlayCompositor(DEFAULT_PARAMS.pixel) : null;
    compositorRef.current = compositor;
    return () => {
      carried.current = viewer.center;
      viewer.destroy();
      compositor?.destroy();
    };
  }, [mode]);

  const { scale, dx, dy } = page.transform;
  const r = page.registration;
  const pageKey = [mode, older, newer, page.index, page.old, page.new, scale, dx, dy, r.scaleX, r.scaleY, r.dx, r.dy, page.apart];

  useEffect(() => {
    const viewer = viewerRef.current!;
    const last = shown.current;
    // Another page starts fitted. The same page — in another view mode, or
    // with its alignment now known — keeps what the user was looking at.
    const samePage =
      last !== null && last.older === older && last.newer === newer && last.index === page.index;
    const center = samePage ? (last.viewer === viewer ? viewer.center : carried.current) : null;
    viewer.show(contentsFor(mode, older, newer, page, compositorRef.current), center);
    shown.current = { viewer, older, newer, index: page.index };
  }, pageKey);

  useEffect(() => {
    viewerRef.current!.setMarks(marksFor(mode, page, marks));
  }, [...pageKey, marks]);

  useEffect(() => {
    viewerRef.current!.setSelected(selectedId, picked);
  }, [mode, selectedId, picked]);

  useEffect(() => {
    if (!focus) return;
    viewerRef.current!.focus(focus.rect, focus.animate);
    viewerRef.current!.flash(focus.id);
  }, [focus]);

  useEffect(() => {
    if (fit > 0) viewerRef.current!.fit();
  }, [fit]);

  useEffect(() => {
    viewerRef.current!.setActive(0, mode === 'single' && showOld ? 1 : 0);
  }, [mode, showOld]);

  // Each pane says which file it shows. 単体: the new page, or while Space is
  // held the old one, and how to see it; a page only one file has, that
  // file. 重ね: what its colours mean. It draws its frames thin (app.css):
  // the picture itself shows in colour what changed.
  // And after the file, what the sheet is called on its own paper: turning
  // the pages, that is what says which sheet this is.
  const both = page.old !== null && page.new !== null;
  const sheet = (side: 'old' | 'new') => sheets[side] !== '' && <span className="pane-sheet">{sheets[side]}</span>;
  const shows = (both ? !showOld || mode !== 'single' : page.new !== null) ? 'new' : 'old';
  const label =
    mode === 'side' ? (
      <span className="pane-label">
        {t.slot.old}
        {sheet('old')}
      </span>
    ) : mode === 'overlay' && both ? (
      <span className="pane-label pane-legend">
        <span className="legend-swatch" data-side="old" />
        {t.view.legend.oldOnly}
        <span className="legend-swatch" data-side="new" />
        {t.view.legend.newOnly}
        <span className="legend-swatch" data-side="both" />
        {t.view.legend.both}
        {sheet('new')}
      </span>
    ) : (
      <span className="pane-label">
        {t.slot[shows]}
        {sheet(shows)}
        {both && mode === 'single' && !showOld && <span className="pane-hint">{t.view.holdSpace}</span>}
      </span>
    );
  return (
    <div className="panes" ref={hostRef} data-view={mode}>
      <div className="pane">{label}</div>
      {mode === 'side' && (
        <div className="pane">
          <span className="pane-label">
            {t.slot.new}
            {sheet('new')}
          </span>
        </div>
      )}
    </div>
  );
}
