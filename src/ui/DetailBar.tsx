import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { PdfDocument, RenderRegion } from '../core/engine';
import type { Size } from '../core/geometry';
import { DEFAULT_PARAMS } from '../core/params';
import type { ChangeItem, PageReport, ReviewStatus, SidePages } from '../core/report';
import { cropRegions, flowCropRegions } from '../viewer/crop';
import { OverlayCompositor } from '../viewer/OverlayCompositor';
import { flowMarkers } from '../viewer/flowMarkers';
import { caretPath, pad } from '../viewer/MarkerLayer';
import type { Marker } from '../viewer/markers';
import { itemParts, itemWhole } from './itemText';
import { isComposing } from './keys';
import { useMessages } from './useMessages';

type Doc = PdfDocument<HTMLCanvasElement>;

interface Props {
  item: ChangeItem;
  /** Its number (see itemNumbers), once the comparison is done. */
  number: number | undefined;
  /** Folded down to one line: what the item is, and the buttons for a verdict. */
  folded: boolean;
  onFold: () => void;
  /**
   * The pair of pages the item is on, and is shown of; null for flowing text,
   * which has none. The same change on several pages: the one on screen.
   */
  page: PageReport | null;
  /** The same change on several pages: the pages of each file it is on (see ChangeItem.repeats). */
  onPages: SidePages | null;
  older: Doc;
  newer: Doc;
  onReview: (id: string, patch: Partial<ChangeItem['review']>) => void;
  /** A verdict on the item, which may also move on to the next open one (see ResultView). */
  onStatus: (status: ReviewStatus) => void;
  /** Counts up when the note is to be written now: the item was found to need something done. */
  noteNow: number;
  /** On to the next open item, once the note is written. */
  onNext: () => void;
}

/**
 * The three verdicts. Unreviewed has no button: no button pressed is that;
 * the one pressed, pressed again, takes its verdict back (and U does).
 */
const VERDICTS = ['approved', 'rejected', 'dismissed'] as const satisfies readonly ReviewStatus[];
/** The key that does the same as each button; written on it. */
const KEYS: Record<(typeof VERDICTS)[number], string> = { approved: 'A', rejected: 'R', dismissed: 'F' };

const isTyping = (target: EventTarget | null) =>
  target instanceof HTMLElement &&
  (target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName));

const NO_MARKS: readonly Marker[] = [];
/** Around the region of a 未説明 item, the pixels that differ are marked this far out too (points). */
const MASK_MARGIN = 2;

type Side = 'old' | 'new';

/**
 * A region of a page, drawn sharp for this screen. `marks` (page
 * coordinates) are drawn over it: in running text, the words in question.
 */
function Crop(props: {
  /** What the picture is of: the item's id. */
  subject: string;
  label: string;
  doc: Doc;
  region: RenderRegion | null;
  size: Size | null;
  marks?: readonly Marker[];
  /** Called with the canvas each time a picture is drawn. */
  onPicture?: (canvas: HTMLCanvasElement) => void;
  /** Laid over the picture, at its size: what differs, in colour (see DetailBar). */
  tint?: ImageBitmap | null;
}) {
  const { subject, label, doc, region, size, marks = NO_MARKS, tint = null } = props;
  const hostRef = useRef<HTMLDivElement>(null);
  const onPicture = useRef(props.onPicture);
  onPicture.current = props.onPicture;
  const tintRef = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = tintRef.current;
    if (!canvas || !tint) return;
    canvas.width = tint.width;
    canvas.height = tint.height;
    canvas.getContext('2d')!.drawImage(tint, 0, 0);
  }, [tint]);
  // The picture of the item before is gone before the screen is drawn: it
  // must not stand under the words of this one while the new one is made.
  // (For the same item at another size, the old picture stays until then.)
  useLayoutEffect(() => {
    hostRef.current!.replaceChildren();
  }, [subject]);
  const { pageIndex, scale, x, y } = region ?? { pageIndex: -1, scale: 0, x: 0, y: 0 };
  const width = size?.width ?? 0;
  const height = size?.height ?? 0;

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
    const job = doc.render(canvas, { pageIndex, scale: scale * dpr, x, y });
    let live = true;
    job.done.then(
      (finished) => {
        if (!live || !finished) return;
        host.replaceChildren(canvas);
        onPicture.current?.(canvas);
      },
      (error: unknown) => {
        if (live) console.error(error);
      },
    );
    return () => {
      live = false;
      job.cancel();
    };
  }, [doc, pageIndex, scale, x, y, width, height]);

  return (
    <figure className="crop">
      <figcaption className="crop-label">{label}</figcaption>
      <div className="crop-picture" ref={hostRef} />
      {tint && <canvas className="crop-tint" ref={tintRef} />}
      {region && marks.length > 0 && (
        <svg className="crop-marks" aria-hidden>
          <g transform={`matrix(${scale} 0 0 ${scale} ${-x * scale} ${-y * scale})`}>
            {marks.map((mark, n) =>
              mark.caret ? (
                <path key={n} className="marker-caret" data-kind={mark.kind} d={caretPath(mark.box)} />
              ) : (
                <rect key={n} className="marker is-tint" data-kind={mark.kind} {...pad(mark.box)} />
              ),
            )}
          </g>
        </svg>
      )}
    </figure>
  );
}

/** The bottom bar: the selected item, before and after, and its review. */
/** A text of the panel that has the whole of an item: what it is, and the text. */
function WholeText({ label, text, side }: { label: string; text: string; side?: Side }) {
  return (
    <section className="whole-part" data-side={side}>
      <h3>{label}</h3>
      <p>{text}</p>
    </section>
  );
}

export function DetailBar({
  item,
  number,
  folded,
  onFold,
  page,
  onPages,
  older,
  newer,
  onReview,
  onStatus,
  noteNow,
  onNext,
}: Props) {
  const t = useMessages();
  // Found to need something done: the note is for what, now. The key that
  // said so may still be held: its repeats are not text (see the note).
  const noteRef = useRef<HTMLInputElement>(null);
  const held = useRef(false);
  // Only a change of it while the bar is there: not on coming up again.
  const handled = useRef(noteNow);
  useEffect(() => {
    if (noteNow === handled.current) return;
    handled.current = noteNow;
    if (folded) return;
    held.current = true;
    noteRef.current?.focus();
  }, [noteNow, folded]);
  // Two lines and one more: room to say all of what changed in text that moved.
  const text = itemParts(item, t, { room: true });
  const whole = useMemo(() => itemWhole(item, t), [item, t]);
  const frameRef = useRef<HTMLDivElement>(null);

  // The line of the item has three lines' room, so that the buttons under it
  // stay where they are from item to item. It is drawn first as it comes;
  // where that does not fit, the value is cut short to two lines and what
  // was done to it goes on a line of its own (see app.css). Measured, not
  // counted: how wide a character is depends on the script.
  const itemRef = useRef<HTMLDivElement>(null);
  const textRef = useRef<HTMLSpanElement>(null);
  const shown = `${folded}\u0000${text.body}\u0000${text.tail}`;
  const [fit, setFit] = useState({ shown: '', long: false, cut: false });
  const long = fit.shown === shown && fit.long;
  const cut = fit.shown === shown && fit.cut;
  useLayoutEffect(() => {
    const box = itemRef.current;
    const words = textRef.current;
    if (!box || !words) return;
    let next: { long: boolean; cut: boolean };
    if (folded) next = { long: false, cut: words.scrollWidth > words.clientWidth + 1 };
    else if (!long) {
      const over = words.getBoundingClientRect().height > box.clientHeight + 1;
      next = { long: over, cut: over };
    } else {
      const body = words.firstElementChild as HTMLElement;
      next = { long: true, cut: body.scrollHeight > body.clientHeight + 1 };
    }
    setFit((last) =>
      last.shown === shown && last.long === next.long && last.cut === next.cut ? last : { shown, ...next },
    );
  }, [shown, folded, long]);

  // What the line cuts short, or does not say (each change of a sentence
  // written as how many, the sentence a change is in), is read whole in a
  // panel over the drawing. Left open, it follows the item from one to the
  // next; Escape closes it, as the button does.
  const readable =
    whole.old !== null ||
    whole.new !== null ||
    whole.places.length > 0 ||
    whole.cells.length > 0 ||
    whole.context !== null ||
    whole.table !== null;
  const more =
    cut || whole.context !== null || whole.table !== null || (item.sentence === true && whole.places.length > 0);
  const [reading, setReading] = useState(false);
  const wholeOpen = reading && readable;
  useEffect(() => {
    if (!wholeOpen) return;
    const close = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.isComposing || isTyping(event.target)) return;
      setReading(false);
    };
    window.addEventListener('keydown', close);
    return () => window.removeEventListener('keydown', close);
  }, [wholeOpen]);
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

  // The crops follow the item's place, not its review.
  const { id, oldBox, newBox, target } = item;
  const regions = useMemo(
    () =>
      size
        ? page
          ? cropRegions(item, page, size)
          : flowCropRegions(item, size)
        : { old: null, new: null },
    [id, oldBox, newBox, target, page, size],
  );
  // Flowing text: a crop is a piece of a paragraph, so the words are marked
  // in it; and each file is at a page of its own, which the label names.
  const marks = useMemo(() => {
    if (page) return null;
    const of = (side: 'old' | 'new') =>
      flowMarkers([item], side, { labels: false }).get(regions[side]?.pageIndex ?? -1) ?? NO_MARKS;
    return { old: of('old'), new: of('new') };
  }, [id, page, regions]);

  // 未説明: nothing in the list says what differs there. Within its region,
  // the pixels that differ are marked on both crops in the colours of 重ね,
  // red on the old one and blue on the new one, once both are drawn; worked
  // out by the overlay worker.
  const unexplained = page !== null && item.kind === 'unexplained' && item.newBox !== null;
  const subject = useRef(id);
  subject.current = id;
  const drawn = useRef<{ subject: string } & Partial<Record<Side, HTMLCanvasElement>>>({ subject: '' });
  const compositor = useRef<OverlayCompositor | null>(null);
  const [tints, setTints] = useState<({ subject: string } & Record<Side, ImageBitmap>) | null>(null);
  useEffect(() => () => compositor.current?.destroy(), []);
  useEffect(
    () => () => {
      tints?.old.close();
      tints?.new.close();
    },
    [tints],
  );
  const onPicture = (side: Side) => (canvas: HTMLCanvasElement) => {
    if (drawn.current.subject !== id) drawn.current = { subject: id };
    drawn.current[side] = canvas;
    const { old, new: now } = drawn.current;
    const region = regions.new;
    if (!unexplained || !old || !now || !region || !size || old.width !== now.width || old.height !== now.height) return;
    const box = item.newBox!;
    const k = region.scale * (now.width / size.width); // canvas pixels per point
    const within = {
      x0: (box.x - MASK_MARGIN - region.x) * k,
      y0: (box.y - MASK_MARGIN - region.y) * k,
      x1: (box.x + box.width + MASK_MARGIN - region.x) * k,
      y1: (box.y + box.height + MASK_MARGIN - region.y) * k,
    };
    const asked = id;
    void Promise.all([createImageBitmap(old), createImageBitmap(now)])
      .then(([a, b]) => (compositor.current ??= new OverlayCompositor(DEFAULT_PARAMS.pixel)).masks(a, b, within))
      .then(
        (masks) => {
          if (subject.current === asked) setTints({ subject: asked, ...masks });
          else {
            masks.old.close();
            masks.new.close();
          }
        },
        (error: unknown) => console.error(error),
      );
  };
  const tint = (side: Side) => (tints && tints.subject === id ? tints[side] : null);

  const label = (side: 'old' | 'new') => {
    const at = page ? null : regions[side];
    if (!at) return side === 'old' ? t.slot.old : t.slot.new;
    return side === 'old' ? t.list.page(at.pageIndex + 1, null) : t.list.page(null, at.pageIndex + 1);
  };

  return (
    <section className="detail" data-folded={folded}>
      {/* Folded, the pictures are not drawn: the frames have no size. */}
      <div className="crops">
        <div className="crop-frame" ref={frameRef}>
          <Crop
            subject={id}
            label={label('old')}
            doc={older}
            region={regions.old}
            size={size}
            marks={marks?.old}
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
            marks={marks?.new}
            onPicture={onPicture('new')}
            tint={tint('new')}
          />
        </div>
        {onPages && item.repeats && (
          <p className="crops-pages">{t.detail.repeated(item.repeats.length + 1, onPages)}</p>
        )}
      </div>
      <div className="review">
        <div className="review-item" data-kind={item.kind} ref={itemRef}>
          <span className="swatch" data-kind={item.kind} aria-hidden />
          <span className="review-side">
            {number !== undefined && <span className="review-number">#{number}</span>}
            {readable && (more || wholeOpen) && (
              <button
                type="button"
                className="review-whole"
                aria-expanded={wholeOpen}
                aria-controls="detail-whole"
                onClick={() => setReading(!wholeOpen)}
              >
                {t.detail.whole}
              </button>
            )}
          </span>
          {/* A long value is cut short; what was done to it stays in sight, as in the list. */}
          <span
            className="review-text"
            ref={textRef}
            data-long={long}
            data-tail={text.tail !== ''}
            title={cut ? text.body + text.tail : undefined}
          >
            <span className="item-text">{text.body}</span>
            <span className="item-tail">{text.tail}</span>
          </span>
        </div>
        <div className="review-status">
          {VERDICTS.map((status) => {
            const pressed = item.review.status === status;
            return (
              <button
                key={status}
                type="button"
                data-status={status}
                aria-pressed={pressed}
                aria-keyshortcuts={KEYS[status]}
                title={t.detail.verdictHint[status] + (pressed ? t.detail.verdictPressed : '')}
                onClick={(event) => {
                  // The second click of a double click would fall on the item
                  // that came up under the pointer, which was not looked at yet.
                  if (event.detail > 1) return;
                  onStatus(pressed ? 'unreviewed' : status);
                }}
              >
                {t.review[status]}
                <kbd>{KEYS[status]}</kbd>
              </button>
            );
          })}
        </div>
        <input
          ref={noteRef}
          className="review-note"
          type="text"
          value={item.review.note}
          placeholder={item.review.status === 'rejected' ? t.detail.noteRejected : t.detail.note}
          aria-label={t.detail.note}
          onChange={(event) => onReview(item.id, { note: event.target.value })}
          onKeyDown={(event) => {
            // The key that gave the verdict, held down, does not write itself into the note.
            if (held.current && event.repeat) {
              event.preventDefault();
              return;
            }
            held.current = false;
            // Picking a word of an input method is not the end of the note.
            if (isComposing(event)) return;
            if (event.key === 'Escape') event.currentTarget.blur();
            if (event.key !== 'Enter') return;
            event.currentTarget.blur();
            // Written, with a verdict given: on to the next item still open.
            if (item.review.status !== 'unreviewed') onNext();
          }}
          onKeyUp={() => {
            held.current = false;
          }}
        />
      </div>
      {wholeOpen && (
        <div className="whole" id="detail-whole" role="region" aria-label={t.detail.wholeTitle(number)}>
          <div className="whole-head">
            <span className="swatch" data-kind={item.kind} aria-hidden />
            <span className="whole-title">{t.detail.wholeTitle(number)}</span>
            <button type="button" className="whole-close" onClick={() => setReading(false)}>
              {t.detail.close}
              <kbd>Esc</kbd>
            </button>
          </div>
          <div className="whole-body">
            {whole.old !== null && whole.old === whole.new ? (
              <WholeText label={t.detail.wholeSame} text={whole.new} />
            ) : (
              <>
                {whole.old !== null && <WholeText label={t.slot.old} text={whole.old} side="old" />}
                {whole.new !== null && <WholeText label={t.slot.new} text={whole.new} side="new" />}
              </>
            )}
            {whole.places.length > 0 && (
              <section className="whole-part">
                <h3>{t.detail.wholePlaces(whole.places.length)}</h3>
                <ol className="whole-places">
                  {whole.places.map((place, at) => (
                    <li key={at}>{place}</li>
                  ))}
                </ol>
              </section>
            )}
            {whole.cells.length > 0 && (
              <section className="whole-part" data-side={item.kind === 'removed' ? 'old' : 'new'}>
                <h3>{t.detail.wholeCells(whole.cells.length)}</h3>
                <ul className="whole-places whole-table">
                  {whole.cells.map((cell, at) => (
                    <li key={at}>{cell}</li>
                  ))}
                </ul>
              </section>
            )}
            {whole.context !== null && <WholeText label={t.detail.wholeContext} text={whole.context} />}
            {whole.table !== null && (
              <section className="whole-part">
                <h3>{t.detail.wholeTable}</h3>
                <ul className="whole-places whole-table">
                  {whole.table.caption !== null && <li>{t.detail.tableName(whole.table.caption)}</li>}
                  {whole.table.row !== '' && <li>{t.detail.tableRow(whole.table.row)}</li>}
                  {whole.table.column !== '' && <li>{t.detail.tableColumn(whole.table.column)}</li>}
                </ul>
              </section>
            )}
          </div>
        </div>
      )}
      {/* At the right of the pictures, or of the item's line when folded: the pictures go, and come back. */}
      <button
        type="button"
        className="detail-fold"
        aria-expanded={!folded}
        title={folded ? t.detail.unfoldHint : t.detail.foldHint}
        onClick={onFold}
      >
        <span aria-hidden>{folded ? '▴ ' : '▾ '}</span>
        {folded ? t.detail.unfold : t.detail.fold}
      </button>
    </section>
  );
}
