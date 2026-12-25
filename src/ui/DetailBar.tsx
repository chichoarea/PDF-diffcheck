import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { PdfDocument, RenderRegion } from '../core/engine';
import type { Size } from '../core/geometry';
import { DEFAULT_PARAMS } from '../core/params';
import type { ChangeItem, HistoryText, PageReport, ReviewStatus, SidePages } from '../core/report';
import { cropRegions, flowCropRegions } from '../viewer/crop';
import { OverlayCompositor } from '../viewer/OverlayCompositor';
import { flowMarkers } from '../viewer/flowMarkers';
import { caretPath, pad } from '../viewer/MarkerLayer';
import { cropMarks, frameClass, type Marker } from '../viewer/markers';
import { BarTools, NoteAsk, Verdicts } from './BarParts';
import { HistoryFields } from './HistoryFields';
import { itemParts, itemWhole } from './itemText';
import { isComposing } from './keys';
import { changeToFit, cutToFit, placeToFit } from './listLine';
import { useMessages } from './useMessages';
import { printedText, sheetText, type Printed } from './sheetText';
import { whereText } from './whereText';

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
  /** …and what those sheets are called on their own paper, in a line (see sheetsOfPages); '' where none says. */
  onSheets: string;
  /** Flowing text: the number printed on each page of each file (see FlowPageReport.printed). */
  printed: Printed;
  older: Doc;
  newer: Doc;
  onReview: (id: string, patch: Partial<ChangeItem['review']>) => void;
  /** Something is written for the change history, of this item or another: there is a place to read and write it. */
  told: boolean;
  onWrite: (id: string, patch: Partial<Omit<HistoryText, 'by'>>) => void;
  /** A verdict on the item, which may also move on to the next open one (see ResultView). */
  onStatus: (status: ReviewStatus) => void;
  /** Counts up when what is to be done is to be asked for: the item was just found to need something done. */
  askNote: number;
  /** On to the next open item, once the note is written. */
  onNext: () => void;
  /** Between the item and the verdicts: what it can be marked together with (see ResultView). */
  offer: ReactNode;
  /** Back to the summary of what is still open; null where there is none. */
  onSummary: (() => void) | null;
}

const isTyping = (target: EventTarget | null) =>
  target instanceof HTMLElement &&
  (target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName));

const NO_MARKS: readonly Marker[] = [];
/** Around the region of a 未説明 item, the pixels that differ are marked this far out too (points). */
const MASK_MARGIN = 2;
/** Height of a line of where an item is, in CSS pixels; `.review-place` in app.css has the same. */
const PLACE_LINE = 18;

type Side = 'old' | 'new';

/**
 * A region of a page, drawn sharp for this screen. `marks` (page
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
      {/* Folded away, the picture has no size, and so no place for them. */}
      {region && width >= 1 && height >= 1 && marks.length > 0 && (
        <svg className="crop-marks" aria-hidden>
          <g transform={`matrix(${scale} 0 0 ${scale} ${-x * scale} ${-y * scale})`}>
            <g className="marker-washes">
              {marks.map(
                (mark, n) =>
                  mark.alone && <rect key={n} className={mark.round ? 'marker-wash is-round' : 'marker-wash'} data-kind={mark.kind} {...pad(mark.box)} />,
              )}
            </g>
            {marks.map((mark, n) =>
              mark.caret ? (
                <path key={n} className="marker-caret" data-kind={mark.kind} d={caretPath(mark.box)} />
              ) : (
                <rect key={n} className={`${frameClass(mark)} is-flowing`} data-kind={mark.kind} {...pad(mark.box)} />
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
  onSheets,
  printed,
  older,
  newer,
  onReview,
  told,
  onWrite,
  onStatus,
  askNote,
  onNext,
  offer,
  onSummary,
}: Props) {
  const t = useMessages();
  // Found to need something done: what is to be done is asked for now, in a
  // box of its own above the bar that says which item it is for, with the
  // cursor in it. Only a change of it while the bar is there counts, not the
  // bar coming up again. Before the page is drawn again: a key pressed right
  // after R goes into the box, not to the page as a command.
  const [asking, setAsking] = useState<{ id: string; before: string } | null>(null);
  const handled = useRef(askNote);
  /** Whether the item had a note when its field was gone into. */
  const hadNote = useRef(false);
  useLayoutEffect(() => {
    if (askNote === handled.current) return;
    handled.current = askNote;
    setAsking({ id: item.id, before: item.review.note });
  }, [askNote]);
  // Asked of this item only: gone once another one is shown.
  const ask = asking !== null && asking.id === item.id ? asking : null;
  /** What was written kept (Enter) or taken back (Esc), and on to the next open item either way. */
  const answer = (keep: boolean) => {
    if (ask && !keep) onReview(item.id, { note: ask.before });
    setAsking(null);
    onNext();
  };
  // Two lines and one more: room to say all of what changed in text that moved.
  const text = itemParts(item, t, { room: true });
  const place = whereText(item, t);
  const whole = useMemo(() => itemWhole(item, t), [item, t]);
  const frameRef = useRef<HTMLDivElement>(null);

  // The line of the item has three lines' room, so that the buttons under it
  // stay where they are from item to item. It is drawn first as it comes;
  // where that does not fit, the value is cut short, so that all of it and
  // what was done to it are three lines (「「…」追加」); of one text put in
  // another's place, what is the same in both. Measured, not counted:
  // how wide a character is depends on the script, and where a line ends on
  // the words; and beside the button that opens the whole text there is less
  // room for them. Folded, it is one line, as wide as the window leaves it.
  // Where on its sheet the item is stands under that, in the room it leaves.
  const barRef = useRef<HTMLElement>(null);
  const itemRef = useRef<HTMLDivElement>(null);
  const textRef = useRef<HTMLSpanElement>(null);
  const placeRef = useRef<HTMLSpanElement>(null);
  const offerRef = useRef<HTMLParagraphElement>(null);
  /** The widths of what the one line has its room from: the bar, and what stands beside it. */
  const [around, setAround] = useState('');
  useEffect(() => {
    const edges = [barRef.current!, offerRef.current!];
    const observer = new ResizeObserver(() => setAround(edges.map((edge) => edge.offsetWidth).join(' ')));
    for (const edge of edges) observer.observe(edge);
    return () => observer.disconnect();
  }, []);
  const shown = [folded, text.body, text.tail, place].join('\u0000');
  const [fit, setFit] = useState({ shown: '', body: '', tail: '', cut: false, under: 1, spot: '' });
  const measured = fit.shown === shown;
  const cut = measured && fit.cut;
  const { body, tail } = measured ? fit : text;
  const [under, spot] = measured ? [fit.under, fit.spot] : [1, place];

  // What the line cuts short, or does not say (each change of a sentence
  // written as how many, the sentence a change is in, all that a table put
  // in says), is read whole in a panel over the drawing. Left open, it follows the item from one to the
  // next; Escape closes it, as the button does.
  const readable =
    whole.old !== null ||
    whole.new !== null ||
    whole.places.length > 0 ||
    whole.cells.length > 0 ||
    whole.context !== null ||
    whole.table !== null;
  const more =
    cut ||
    whole.context !== null ||
    whole.table !== null ||
    item.table?.part === 'table' ||
    (item.sentence === true && whole.places.length > 0);
  const [reading, setReading] = useState(false);
  const wholeOpen = reading && readable;
  const opens = readable && (more || wholeOpen);
  useLayoutEffect(() => {
    const box = itemRef.current;
    const words = textRef.current;
    if (!box || !words) return;
    const [value, after] = [...words.children];
    if (!value || !after) return;
    const drawn = [value.textContent, after.textContent] as const;
    const write = (start: string, end: string) => {
      value.textContent = start;
      after.textContent = end;
    };
    write(text.body, text.tail);
    const room = folded ? words.clientWidth : box.clientHeight - (place === '' ? 0 : PLACE_LINE);
    /** Whether that takes no more than a share of the room: of the three lines, or of the width of the one. */
    const fits = (start: string, end: string, share = 1) => {
      write(start, end);
      const { width, height } = words.getBoundingClientRect();
      const taken = folded ? Math.max(width, words.scrollWidth) : height;
      return taken <= room * share + 1;
    };
    const change = fits(text.body, text.tail) ? null : changeToFit(item, t, (line) => fits(line.body, line.tail));
    const next = change ?? { body: cutToFit(text.body, (start) => fits(start, text.tail)), tail: text.tail };
    // What changed in a text that moved may be long as well: the text keeps a
    // line of the three, or half of the one, and what changed is cut.
    const least = change ? '' : cutToFit(text.body, (start) => fits(start, '', folded ? 1 / 2 : 1 / 3));
    if (next.body.length < least.length) {
      next.body = least;
      next.tail = cutToFit(text.tail, (end) => fits(least, end));
    }
    // The place has the lines that are left.
    write(next.body, next.tail);
    const left = folded ? 1 : Math.floor((box.clientHeight - words.getBoundingClientRect().height) / PLACE_LINE);
    const lines = Math.max(1, left);
    // As they were drawn: what is on the page is for React to change.
    write(...drawn);
    const line = placeRef.current;
    const before = line?.textContent ?? '';
    const holds = (some: string) => {
      line!.textContent = some;
      return folded ? line!.scrollWidth <= line!.clientWidth : line!.scrollHeight <= lines * PLACE_LINE + 1;
    };
    const short = line ? placeToFit(item, t, holds) : place;
    if (line) line.textContent = before;
    setFit({ shown, ...next, cut: next.body !== text.body || next.tail !== text.tail, under: lines, spot: short });
  }, [shown, folded, opens, around]);
  useEffect(() => {
    if (!wholeOpen) return;
    const close = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.isComposing || isTyping(event.target)) return;
      // Before the page has it (see ResultView): one Escape closes one thing.
      event.stopPropagation();
      setReading(false);
    };
    window.addEventListener('keydown', close, true);
    return () => window.removeEventListener('keydown', close, true);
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
  // in it; and each file is at a page of its own, which the label names. Page
  // by page, the cells of a row of a table (see cropMarks).
  const marks = useMemo(() => {
    const of = (side: Side) =>
      page
        ? cropMarks(item, page, side)
        : (flowMarkers([item], side, { labels: false }).get(regions[side]?.pageIndex ?? -1) ?? NO_MARKS);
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

  // Not counted where each is a number itself: 「1. 5. → 4.」.
  const Places = item.renumbered ? 'ul' : 'ol';
  const places = whole.places.length > 0 && (
    <section className="whole-part">
      <h3>{t.detail.wholePlaces(whole.places.length)}</h3>
      <Places className="whole-places">
        {whole.places.map((place, at) => (
          <li key={at}>{place}</li>
        ))}
      </Places>
    </section>
  );

  return (
    <section className="detail" data-folded={folded} ref={barRef}>
      {/* Folded, the pictures are not drawn: the frames have no size. */}
      <div className="crops">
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
        {onPages && item.repeats && (
          <p className="crops-pages" title={[t.detail.repeated(item.repeats.length + 1, onPages), onSheets].filter(Boolean).join('\n')}>
            {t.detail.repeated(item.repeats.length + 1, onPages)}
            {/* Which sheets those are: the pages alone left the reader to turn them over. */}
            {onSheets !== '' && (
              <>
                <br />
                {onSheets}
              </>
            )}
          </p>
        )}
      </div>
      {told && !folded && <HistoryFields key={id} history={item.history} onWrite={(patch) => onWrite(item.id, patch)} />}
      <div className="review">
        <div className="review-what">
          <div className="review-item" data-kind={item.kind} ref={itemRef}>
            <span className="swatch" data-kind={item.kind} aria-hidden />
            <span className="review-side">
              {number !== undefined && <span className="review-number">#{number}</span>}
              {opens && (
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
            <span className="review-words">
              {/* A long value is cut short; what was done to it stays in sight, as in the list. */}
              <span
                className="review-text"
                ref={textRef}
                title={cut ? text.body + text.tail : undefined}
              >
                <span className="item-text">{body}</span>
                <span className="item-tail">{tail}</span>
              </span>
              {place !== '' && (
                <span className="review-place" ref={placeRef} title={place} style={{ WebkitLineClamp: under }}>
                  {spot}
                </span>
              )}
            </span>
          </div>
          <p className="review-offer" ref={offerRef}>
            {offer}
          </p>
        </div>
        <Verdicts given={item.review.status} hint={(status) => t.detail.verdictHint[status]} onStatus={onStatus} />
        {/* What is to be done: the note of this item. */}
        {ask && (
          <NoteAsk
            title={t.detail.askTitle(number)}
            value={item.review.note}
            hadNote={ask.before.trim() !== ''}
            onChange={(note) => onReview(item.id, { note })}
            onAnswer={answer}
            onClose={() => setAsking(null)}
          />
        )}
        <input
          className="review-note"
          type="text"
          value={item.review.note}
          placeholder={item.review.status === 'rejected' ? t.detail.noteRejected : t.detail.note}
          aria-label={t.detail.note}
          title={item.review.note || undefined}
          onFocus={(event) => (hadNote.current = event.currentTarget.value.trim() !== '')}
          onChange={(event) => onReview(item.id, { note: event.target.value })}
          onKeyDown={(event) => {
            // Picking a word of an input method is not the end of the note.
            if (isComposing(event)) return;
            if (event.key === 'Escape') event.currentTarget.blur();
            if (event.key !== 'Enter') return;
            event.currentTarget.blur();
            // Written, with a verdict given: on to the next item still open.
            // Who comes back to a note that was there has chosen this item.
            if (item.review.status !== 'unreviewed' && !hadNote.current) onNext();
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
            {whole.title !== null && <WholeText label={t.detail.tableTitle} text={whole.title} />}
            {/* Before all that a whole table says, which would push it out of sight. */}
            {item.table?.part === 'table' && places}
            {whole.old !== null && whole.old === whole.new ? (
              <WholeText label={t.detail.wholeSame} text={whole.new} />
            ) : (
              <>
                {whole.old !== null && <WholeText label={t.slot.old} text={whole.old} side="old" />}
                {whole.new !== null && <WholeText label={t.slot.new} text={whole.new} side="new" />}
              </>
            )}
            {item.table?.part !== 'table' && places}
            {whole.cells.length > 0 && (
              <section className="whole-part" data-side={item.kind === 'removed' ? 'old' : 'new'}>
                <h3>
                  {item.table?.part === 'column' ? t.detail.wholeColumnCells(whole.cells.length) : t.detail.wholeCells(whole.cells.length)}
                </h3>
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
      <BarTools folded={folded} words={t.detail} hint={folded ? t.detail.unfoldHint : t.detail.foldHint} onFold={onFold}>
        {onSummary && !folded && (
          <button type="button" className="detail-summary" title={t.several.summaryHint} onClick={onSummary}>
            {t.several.summary}
            <kbd>Esc</kbd>
          </button>
        )}
      </BarTools>
    </section>
  );
}
