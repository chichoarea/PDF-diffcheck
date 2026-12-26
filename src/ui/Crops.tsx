import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { PdfDocument, RenderJob, RenderRegion } from '../core/engine';
import type { Size } from '../core/geometry';
import { DEFAULT_PARAMS } from '../core/params';
import type { ChangeItem, PageReport } from '../core/report';
import { cropRegions, flowCropRegions, lookAt, regionSeen, type Look } from '../viewer/crop';
import { flowMarkers } from '../viewer/flowMarkers';
import { listenGestures, pointIn } from '../viewer/gestures';
import { caretPath, pad } from '../viewer/MarkerLayer';
import { cropMarks, largestFirst, markClass, type Marker } from '../viewer/markers';
import { PictureWorker } from '../viewer/PictureWorker';
import { wheelFactor, type ViewTransform } from '../viewer/viewMath';
import { printedText, sheetText, type Printed } from './sheetText';
import { usePalette } from './palette';
import { useMessages } from './useMessages';

export type Doc = PdfDocument<HTMLCanvasElement>;

type Side = 'old' | 'new';

const NO_MARKS: readonly Marker[] = [];
/** Around the region of a 未説明 item, the pixels that differ are marked this far out too (points). */
const MASK_MARGIN = 2;
/** The crops as they come up. */
const AS_FIRST: ViewTransform = { scale: 1, tx: 0, ty: 0 };
/** Zoomed or dragged: for so long nothing more comes before the crop is drawn sharp. */
const SETTLE_MS = 140;

/** What a picture of one part of a page has to be moved by to stand for another part. */
const moveOf = (of: RenderRegion, now: RenderRegion) =>
  `matrix(${now.scale / of.scale}, 0, 0, ${now.scale / of.scale}, ${(of.x - now.x) * now.scale}, ${(of.y - now.y) * now.scale})`;

/**
 * A region of a page, drawn sharp for this screen, in its own colours: that
 * something was black and is red now is only seen here. `marks` (page
 * coordinates) are drawn over it: in running text, the words in question; in
 * a table, the cells.
 */
function Crop(props: {
  /** What the picture is of: the item's id. */
  subject: string;
  label: string;
  doc: Doc;
  region: RenderRegion | null;
  size: Size | null;
  marks?: readonly Marker[];
  /** Called with the canvas each time a picture is drawn, and what of the page is on it. */
  onPicture?: (canvas: HTMLCanvasElement, of: RenderRegion) => void;
  /** Laid over the picture: what differs, in colour (see Crops), for a part of the page. */
  tint?: { picture: ImageBitmap; of: RenderRegion } | null;
}) {
  const { subject, label, doc, region, size, marks = NO_MARKS, tint = null } = props;
  const hostRef = useRef<HTMLDivElement>(null);
  const onPicture = useRef(props.onPicture);
  onPicture.current = props.onPicture;
  const tintRef = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = tintRef.current;
    if (!canvas || !tint) return;
    canvas.width = tint.picture.width;
    canvas.height = tint.picture.height;
    canvas.getContext('2d')!.drawImage(tint.picture, 0, 0);
  }, [tint?.picture]);
  // The picture of the item before is gone before the screen is drawn: it
  // must not stand under the words of this one while the new one is made.
  // (For the same item at another size, the old picture stays until then.)
  const drawn = useRef<{ subject: string; of: RenderRegion; width: number; height: number } | null>(null);
  useLayoutEffect(() => {
    hostRef.current!.replaceChildren();
    drawn.current = null;
  }, [subject]);
  const { pageIndex, scale, x, y } = region ?? { pageIndex: -1, scale: 0, x: 0, y: 0 };
  const width = size?.width ?? 0;
  const height = size?.height ?? 0;

  // Zoomed or dragged, the picture there is goes along at once; it is drawn
  // sharp again when that stops.
  const last = drawn.current;
  const going = last !== null && last.subject === subject && last.of.pageIndex === pageIndex && last.width === width && last.height === height;
  useLayoutEffect(() => {
    if (region && going) hostRef.current!.style.transform = moveOf(last.of, region);
  }, [scale, x, y]);

  useEffect(() => {
    const host = hostRef.current!;
    if (pageIndex < 0 || width < 1 || height < 1) {
      host.replaceChildren();
      return;
    }
    const dpr = window.devicePixelRatio || 1;
    // A canvas of its own for each picture; it replaces the last one when done.
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
    let live = true;
    let job: RenderJob | null = null;
    const draw = () => {
      job = doc.render(canvas, { pageIndex, scale: scale * dpr, x, y });
      job.done.then(
        (finished) => {
          if (!live || !finished) return;
          const of = { pageIndex, scale, x, y };
          host.replaceChildren(canvas);
          host.style.transform = '';
          drawn.current = { subject, of, width, height };
          onPicture.current?.(canvas, of);
        },
        (error: unknown) => {
          if (live) console.error(error);
        },
      );
    };
    const timer = going ? setTimeout(draw, SETTLE_MS) : 0;
    if (!going) draw();
    return () => {
      live = false;
      clearTimeout(timer);
      job?.cancel();
    };
  }, [doc, pageIndex, scale, x, y, width, height]);

  return (
    <figure className="crop">
      <figcaption className="crop-label">{label}</figcaption>
      <div className="crop-picture" ref={hostRef} />
      {tint && region && <canvas className="crop-tint" ref={tintRef} style={{ transform: moveOf(tint.of, region) }} />}
      {/* Folded away, the picture has no size, and so no place for them. */}
      {region && width >= 1 && height >= 1 && marks.length > 0 && (
        <svg className="crop-marks" aria-hidden>
          <g transform={`matrix(${scale} 0 0 ${scale} ${-x * scale} ${-y * scale})`}>
            {largestFirst(marks).map((mark, n) =>
              mark.caret ? (
                <path key={n} className={markClass(mark)} data-kind={mark.kind} d={caretPath(mark.box)} />
              ) : (
                <rect key={n} className={markClass(mark)} data-kind={mark.kind} {...pad(mark.box)} />
              ),
            )}
          </g>
        </svg>
      )}
    </figure>
  );
}

/**
 * The item in the old file and in the new one, side by side under the page.
 * The wheel makes both larger or smaller, a drag moves both, a double click
 * or the button that is there from then on puts them back; another item is
 * shown as it comes up.
 */
export function Crops(props: {
  item: ChangeItem;
  /** The pair of pages the item is shown of; null for flowing text. */
  page: PageReport | null;
  printed: Printed;
  older: Doc;
  newer: Doc;
  /** Over the foot of the two. */
  children?: ReactNode;
}) {
  const { item, page, printed, older, newer } = props;
  const t = useMessages();
  const cropsRef = useRef<HTMLDivElement>(null);
  const frameRef = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState<Size | null>(null);

  // Both crops have the size of this one.
  useEffect(() => {
    const frame = frameRef.current!;
    const measure = () => {
      const { width, height } = frame.getBoundingClientRect();
      setSize((last) =>
        last && last.width === width && last.height === height ? last : { width, height },
      );
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(frame);
    return () => observer.disconnect();
  }, []);

  // The crops follow the item's place, not its review: from there, what the
  // reader looks at, the same in both.
  const { id, oldBox, newBox, target } = item;
  const first = useMemo(
    () =>
      size
        ? page
          ? cropRegions(item, page, size)
          : flowCropRegions(item, size)
        : { old: null, new: null },
    [id, oldBox, newBox, target, page, size],
  );
  const [look, setLook] = useState<{ from: typeof first; view: ViewTransform } | null>(null);
  const view = look?.from === first ? look.view : AS_FIRST;
  const regions = useMemo(
    () => ({ old: first.old && regionSeen(first.old, view), new: first.new && regionSeen(first.new, view) }),
    [first, view],
  );
  const looking = useRef((_look: Look) => {});
  looking.current = (look) => {
    const at = first.new ?? first.old;
    if (!at || !size) return;
    const sheet = (first.new ? newer : older).pages[at.pageIndex]!;
    setLook((last) => ({ from: first, view: lookAt(last?.from === first ? last.view : AS_FIRST, look, at, sheet, size) }));
  };
  useEffect(() => {
    const abort = new AbortController();
    const { signal } = abort;
    for (const frame of cropsRef.current!.querySelectorAll<HTMLElement>('.crop-frame')) {
      frame.addEventListener(
        'wheel',
        (event) => {
          event.preventDefault();
          looking.current({ at: pointIn(frame, event), factor: wheelFactor(event) });
        },
        { passive: false, signal },
      );
      listenGestures(
        frame,
        {
          onPan: (dx, dy) => looking.current({ dx, dy }),
          onZoom: (factor, at) => looking.current({ at, factor }),
        },
        signal,
      );
      frame.addEventListener('dblclick', () => setLook(null), { signal });
    }
    return () => abort.abort();
  }, []);

  // Flowing text: a crop is a piece of a paragraph, so the words are marked
  // in it; and each file is at a page of its own, which the label names. Page
  // by page, the cells of a row of a table (see cropMarks).
  const marks = useMemo(() => {
    const of = (side: Side) =>
      page
        ? cropMarks(item, page, side)
        : (flowMarkers([item], side, { labels: false }).get(first[side]?.pageIndex ?? -1) ?? NO_MARKS);
    return { old: of('old'), new: of('new') };
  }, [id, page, first]);

  // 未説明: nothing in the list says what differs there. Within its region,
  // the pixels that differ are marked on both crops in the colours of 重ね,
  // red on the old one and green on the new one, once both are drawn; worked
  // out by the picture worker.
  const unexplained = page !== null && item.kind === 'unexplained' && item.newBox !== null;
  // Of one item in one set of colours: what comes back of another is let go.
  const { palette } = usePalette();
  const tinted = `${id} ${palette}`;
  const subject = useRef(tinted);
  subject.current = tinted;
  /** The pictures drawn last, of one item seen in one way: the one of the other side may be of the way before. */
  const drawn = useRef<{ seen: string } & Partial<Record<Side, { canvas: HTMLCanvasElement; of: RenderRegion }>>>({ seen: '' });
  const pictures = useRef<PictureWorker | null>(null);
  const [tints, setTints] = useState<({ subject: string } & Record<Side, { picture: ImageBitmap; of: RenderRegion }>) | null>(null);
  useEffect(() => () => pictures.current?.destroy(), []);
  useEffect(
    () => () => {
      tints?.old.picture.close();
      tints?.new.picture.close();
    },
    [tints],
  );
  const onPicture = (side: Side) => (canvas: HTMLCanvasElement, of: RenderRegion) => {
    const seen = [id, view.scale, view.tx, view.ty].join(' ');
    if (drawn.current.seen !== seen) drawn.current = { seen };
    drawn.current[side] = { canvas, of };
    tintBoth();
  };
  const tintBoth = () => {
    const { old: before, new: after } = drawn.current;
    if (!unexplained || !before || !after || !size) return;
    const [old, now, region] = [before.canvas, after.canvas, after.of];
    if (old.width !== now.width || old.height !== now.height) return;
    const box = item.newBox!;
    const k = region.scale * (now.width / size.width); // canvas pixels per point
    const within = {
      x0: (box.x - MASK_MARGIN - region.x) * k,
      y0: (box.y - MASK_MARGIN - region.y) * k,
      x1: (box.x + box.width + MASK_MARGIN - region.x) * k,
      y1: (box.y + box.height + MASK_MARGIN - region.y) * k,
    };
    const asked = tinted;
    void Promise.all([createImageBitmap(old), createImageBitmap(now)])
      .then(([a, b]) => (pictures.current ??= new PictureWorker(DEFAULT_PARAMS.pixel)).masks(a, b, palette, within))
      .then(
        (masks) => {
          if (subject.current === asked) setTints({ subject: asked, old: { picture: masks.old, of: before.of }, new: { picture: masks.new, of: after.of } });
          else {
            masks.old.close();
            masks.new.close();
          }
        },
        (error: unknown) => console.error(error),
      );
  };
  // Other colours, for the pictures that are there.
  useEffect(() => {
    if (drawn.current.seen.startsWith(`${id} `)) tintBoth();
  }, [palette]);
  const tint = (side: Side) => (tints && tints.subject === tinted ? tints[side] : null);

  const label = (side: 'old' | 'new') => {
    const at = page ? null : regions[side];
    // Page by page: which of the two files, and what the sheet is called in it.
    const index = page?.[side] ?? null;
    const sheet = page && index !== null ? sheetText(page.sheet?.[side], index + 1, t) : '';
    if (sheet !== '') return t.sheet.side(t.slot[side], sheet);
    if (!at) return side === 'old' ? t.slot.old : t.slot.new;
    const inFile = side === 'old' ? t.list.page(at.pageIndex + 1, null) : t.list.page(null, at.pageIndex + 1);
    // Flowing text: and the number on the paper, which is the one to tell whoever holds it.
    const onPaper = printedText(printed[side], at.pageIndex, t);
    return onPaper === '' ? inFile : t.sheet.side(inFile, onPaper);
  };

  // Folded, the pictures are not drawn: the frames have no size.
  return (
    <div className="crops" ref={cropsRef} title={t.detail.lookCloser}>
      <div className="crop-frame" ref={frameRef}>
        <Crop
          subject={id}
          label={label('old')}
          doc={older}
          region={regions.old}
          size={size}
          marks={marks.old}
          onPicture={onPicture('old')}
          tint={tint('old')}
        />
      </div>
      <div className="crop-frame">
        <Crop
          subject={id}
          label={label('new')}
          doc={newer}
          region={regions.new}
          size={size}
          marks={marks.new}
          onPicture={onPicture('new')}
          tint={tint('new')}
        />
      </div>
      {props.children}
      {view !== AS_FIRST && (
        <button type="button" className="crops-reset" onClick={() => setLook(null)}>
          {t.detail.lookReset}
        </button>
      )}
    </div>
  );
}
