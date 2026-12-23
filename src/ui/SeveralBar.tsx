import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { eachItsOwn, tallyChanges, type ChangeTally } from '../core/alike';
import type { ChangeItem, ReviewStatus } from '../core/report';
import { noteOf, notesWith, type SharedNote } from '../state/picked';
import { BarTools, NoteAsk, Verdicts } from './BarParts';
import { changeParts, changeText, widthOf } from './itemText';
import { isComposing, isSecondClick } from './keys';
import { changeLine, type Fit } from './listLine';
import { widthIn } from './textWidth';
import { useMessages } from './useMessages';

/** Not more changes than this are listed at first: most often, those after them are said by a single item each. */
const MOST_CHANGES = 120;

/** How many lines of changes the bar has room for: the fewer changes, the fewer columns, and the more room for what they say. */
const ROWS = 6;

/** What several items come to: each different change once, with how many of them say it. */
function Changes(props: {
  title: string;
  hint?: string;
  changes: readonly ChangeTally[];
  /** In how many items each change of a sentence is found (see Fit). */
  often: Fit['often'];
  /** The item shown on the page: which of the changes it says. */
  selectedId: string | null;
  /** What pressing a change does. */
  pressHint: (count: number) => string;
  onPress: (items: readonly ChangeItem[]) => void;
  /** Takes the items of a change out of those picked. */
  onDrop?: (items: readonly ChangeItem[]) => void;
}) {
  const { title, hint, changes, often, selectedId, pressHint, onPress, onDrop } = props;
  const t = useMessages();
  const [all, setAll] = useState(false);
  const listed = all ? changes : changes.slice(0, MOST_CHANGES);
  const more = changes.length - listed.length;
  const columns = Math.ceil(listed.length / ROWS);
  // The counts stand in front, right-aligned: as wide as the longest.
  const countWidth = Math.max(...changes.map(({ items }) => widthOf(t.several.count(items.length))));
  // The room a change has for its text, the same for all of them. In a single
  // column there is no need for it: the text goes on on the next line.
  const list = useRef<HTMLUListElement>(null);
  const [room, setRoom] = useState(Infinity);
  const measure = () => {
    const text = columns === 1 ? null : list.current!.querySelector('.change-text');
    setRoom(text ? Math.floor(text.getBoundingClientRect().width) : Infinity);
  };
  useLayoutEffect(measure);
  const latest = useRef(measure);
  latest.current = measure;
  useEffect(() => {
    const observer = new ResizeObserver(() => latest.current());
    observer.observe(list.current!);
    return () => observer.disconnect();
  }, []);
  const { fontFamily } = getComputedStyle(document.body);
  const lines = useMemo(() => {
    const fit: Fit = { room, width: widthIn(fontFamily, 13), often };
    return listed.map(({ items }) => (room === Infinity ? changeParts(items, t) : changeLine(items, t, fit)));
  }, [changes, all, room, fontFamily, often, t]);
  return (
    <div className="changes">
      <p className="changes-title">
        <strong>{title}</strong>
        {hint && <span className="changes-hint">{hint}</span>}
      </p>
      <ul
        ref={list}
        className="changes-list"
        data-few={columns === 1 || undefined}
        style={{ ['--columns' as string]: columns, ['--count-width' as string]: `${countWidth}em` }}
      >
        {listed.map(({ key, items }, n) => {
          const { body, tail } = lines[n]!;
          return (
            <li key={key} data-here={(changes.length > 1 && items.some((item) => item.id === selectedId)) || undefined}>
              <button
                type="button"
                className="change"
                title={`${changeText(items, t)}\n${pressHint(items.length)}`}
                onClick={(event) => {
                  if (!isSecondClick(event)) onPress(items);
                }}
              >
                <span className="change-count">{t.several.count(items.length)}</span>
                <span className="swatch" data-kind={items[0]!.kind} aria-hidden />
                <span className="change-text">
                  <span>{body}</span>
                  {tail !== '' && <span>{tail}</span>}
                  {/* With one change only, the title over it says so already. */}
                  {changes.length > 1 && eachItsOwn(listed[n]!) && <span className="change-apart">{t.several.apart}</span>}
                </span>
              </button>
              {onDrop && changes.length > 1 && (
                <button
                  type="button"
                  className="change-drop"
                  title={t.several.dropHint}
                  onClick={(event) => {
                    if (!isSecondClick(event)) onDrop(items);
                  }}
                >
                  {t.several.drop}
                </button>
              )}
            </li>
          );
        })}
        {more > 0 && (
          <li>
            <button type="button" className="changes-more" onClick={() => setAll(true)}>
              {t.several.more(more)}
            </button>
          </li>
        )}
      </ul>
    </div>
  );
}

/** The changes in one line, for the folded bar. */
function ChangesLine({ title, changes }: { title: string; changes: readonly ChangeTally[] }) {
  const t = useMessages();
  const line = changes
    .slice(0, 12)
    .map((change) => `${t.several.count(change.items.length)} ${changeText(change.items, t)}${eachItsOwn(change) ? t.several.apart : ''}`)
    .join(t.item.separator);
  return (
    <p className="changes-line" title={line}>
      <strong>{title}</strong>
      <span>{line}</span>
    </p>
  );
}

/**
 * The bar under the drawing while nothing is selected: what the items still
 * open come to. One that several items say is picked with all of them; one
 * that a single item says is gone to.
 */
export function SummaryBar(props: {
  /** How many items are still open, and what they come to. */
  count: number;
  changes: readonly ChangeTally[];
  often: Fit['often'];
  /** They are those of a narrowed list. */
  filtered: boolean;
  folded: boolean;
  onFold: () => void;
  onPick: (items: readonly ChangeItem[]) => void;
}) {
  const { count, changes, often, filtered, folded, onFold, onPick } = props;
  const t = useMessages();
  const title = t.several.open(count, changes.length, filtered, changes.length === 1 && eachItsOwn(changes[0]!));
  return (
    <section className="detail is-summary" data-folded={folded} aria-label={title}>
      {folded ? (
        <ChangesLine title={title} changes={changes} />
      ) : (
        <Changes
          title={title}
          hint={t.several.openHint}
          changes={changes}
          often={often}
          selectedId={null}
          pressHint={(items) => (items > 1 ? t.several.pickHint(items) : t.several.showHint)}
          onPress={onPick}
        />
      )}
      <BarTools folded={folded} words={t.several} onFold={onFold} />
    </section>
  );
}

/** The bar while several items are picked: what they are, and one verdict and one note for all of them. */
export function PickedBar(props: {
  /** The items picked, in the order of the list. */
  items: readonly ChangeItem[];
  /** How many were left out of what was asked for (see Picked). */
  left: number;
  often: Fit['often'];
  selectedId: string | null;
  folded: boolean;
  onFold: () => void;
  /** Shows one of them on the page. */
  onShow: (item: ChangeItem) => void;
  onDrop: (items: readonly ChangeItem[]) => void;
  onClear: () => void;
  onStatus: (status: ReviewStatus) => void;
  onNotes: (notes: ReadonlyMap<string, { note: string }>) => void;
  /** Counts up when what is to be done is to be asked for (see DetailBar). */
  askNote: number;
  onNext: () => void;
}) {
  const { items, left, often, selectedId, folded, onFold, onShow, onDrop, onClear, onStatus, onNotes, askNote, onNext } = props;
  const t = useMessages();
  const count = items.length;
  const changes = useMemo(() => tallyChanges(items), [items]);
  const title = t.several.picked(count, changes.length, changes.length === 1 && eachItsOwn(changes[0]!));
  const given = items.every((item) => item.review.status === items[0]!.review.status) ? items[0]!.review.status : null;

  // One note for all: it starts from what they have when they are picked, and
  // goes on every one of them as it is written.
  const ids = items.map((item) => item.id).join();
  const [writing, setWriting] = useState<{ ids: string; from: SharedNote; text: string } | null>(null);
  const [asking, setAsking] = useState<{ ids: string; from: SharedNote } | null>(null);
  const shared = writing?.ids === ids ? writing : null;
  const from = shared?.from ?? noteOf(items);
  const text = shared ? shared.text : from.text;
  const write = (words: string) => {
    setWriting({ ids, from, text: words });
    onNotes(notesWith(from, words, t.item.separator));
  };

  // As for one item (see DetailBar): right after 要対応.
  const handled = useRef(askNote);
  useLayoutEffect(() => {
    if (askNote === handled.current) return;
    handled.current = askNote;
    setAsking({ ids, from: noteOf(items) });
  }, [askNote]);
  const ask = asking?.ids === ids ? asking : null;
  const answer = (keep: boolean) => {
    if (ask && !keep) {
      setWriting(null);
      onNotes(ask.from.had);
    }
    setAsking(null);
    onNext();
  };

  /** One of the items of a change after the other. */
  const step = (of: readonly ChangeItem[]) => {
    const at = of.findIndex((item) => item.id === selectedId);
    onShow(of[(at + 1) % of.length]!);
  };

  return (
    <section className="detail is-picked" data-folded={folded}>
      {!folded && (
        <Changes
          title={title}
          changes={changes}
          often={often}
          selectedId={selectedId}
          pressHint={() => t.several.stepHint}
          onPress={step}
          onDrop={onDrop}
        />
      )}
      <div className="review">
        <div className="review-what">
          <div className="review-item">
            <strong className="picked-count" role="status">
              {t.several.selected(count)}
            </strong>
            {folded && <ChangesLine title="" changes={changes} />}
            <button type="button" className="picked-clear" onClick={onClear}>
              {t.several.clear}
              <kbd>Esc</kbd>
            </button>
          </div>
          <p className="review-offer">{left > 0 && t.several.left(left)}</p>
        </div>
        <Verdicts given={given} hint={(status) => t.several.verdictHint(count, t.review[status])} onStatus={onStatus} />
        {ask && (
          <NoteAsk
            title={t.several.askTitle(count, from.after)}
            value={text}
            hadNote={[...ask.from.had.values()].some(({ note }) => note.trim() !== '')}
            onChange={write}
            onAnswer={answer}
            onClose={() => setAsking(null)}
          />
        )}
        <input
          className="review-note"
          type="text"
          value={text}
          placeholder={t.several.note(count, from.after)}
          aria-label={t.several.note(count, from.after)}
          title={text || undefined}
          onChange={(event) => write(event.target.value)}
          onKeyDown={(event) => {
            // As in the note of one item.
            if (isComposing(event)) return;
            if (event.key === 'Escape') event.currentTarget.blur();
            if (event.key !== 'Enter') return;
            event.currentTarget.blur();
            if (given !== null && given !== 'unreviewed') onNext();
          }}
        />
      </div>
      <BarTools folded={folded} words={t.several.selection} onFold={onFold} />
    </section>
  );
}
