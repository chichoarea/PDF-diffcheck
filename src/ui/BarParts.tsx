// The bar under the drawing: the parts it has for one item (DetailBar) and
// for several (SeveralBar), and the bar while there is neither.
import { useRef, type ReactNode } from 'react';
import type { ReviewStatus } from '../core/report';
import { isComposing, isSecondClick } from './keys';
import { useMessages } from './useMessages';

/**
 * The three verdicts. Unreviewed has no button: no button pressed is that;
 * the one pressed, pressed again, takes its verdict back (and U does).
 */
const VERDICTS = ['approved', 'rejected', 'dismissed'] as const satisfies readonly ReviewStatus[];
export type Verdict = (typeof VERDICTS)[number];
/** The key that does the same as each button; written on it. */
const KEYS: Record<Verdict, string> = { approved: 'A', rejected: 'R', dismissed: 'F' };

/** The buttons for a verdict, under what it is on. */
export function Verdicts(props: {
  /** The verdict there is. */
  given: ReviewStatus | null;
  /** What each button means; shown when the pointer rests on it. */
  hint: (status: Verdict) => string;
  /** Null while there is nothing to give a verdict on: the buttons are there, but grey. */
  onStatus: ((status: ReviewStatus) => void) | null;
}) {
  const { given, hint, onStatus } = props;
  const t = useMessages();
  return (
    <div className="review-status">
      {VERDICTS.map((status) => (
        <button
          key={status}
          type="button"
          data-status={status}
          disabled={onStatus === null}
          aria-pressed={given === status}
          aria-keyshortcuts={KEYS[status]}
          title={hint(status) + (given === status ? t.detail.verdictPressed : '')}
          onClick={(event) => {
            if (!isSecondClick(event)) onStatus?.(given === status ? 'unreviewed' : status);
          }}
        >
          {t.review[status]}
          <kbd>{KEYS[status]}</kbd>
        </button>
      ))}
    </div>
  );
}

/**
 * The bar while there is nothing to say in it: nothing is selected, and the
 * items still open have no change in common to sum them up by. It keeps its
 * place all the same: coming up with the first item picked, it took the foot
 * of the list, and the verdicts came up under the pointer, where the next
 * line had been (a click meant for that line marked ten items in a trial).
 */
export function EmptyBar(props: { folded: boolean; onFold: () => void }) {
  const { folded, onFold } = props;
  const t = useMessages();
  return (
    <section className="detail is-empty" data-folded={folded}>
      {!folded && <p className="detail-empty">{t.detail.empty}</p>}
      <div className="review">
        <div className="review-what">
          <div className="review-item">{folded && t.detail.empty}</div>
          <p className="review-offer" />
        </div>
        <Verdicts given={null} hint={(status) => t.detail.verdictHint[status]} onStatus={null} />
        <input className="review-note" type="text" disabled placeholder={t.detail.note} aria-label={t.detail.note} />
      </div>
      <BarTools folded={folded} words={t.detail} hint={folded ? t.detail.unfoldHint : t.detail.foldHint} onFold={onFold} />
    </section>
  );
}

/**
 * What is to be done, asked right after 要対応: a box over the list, so that
 * it is there when the bar is folded too, with the cursor in it.
 */
export function NoteAsk(props: {
  /** Says first which item it is for. */
  title: string;
  value: string;
  /** There was a note before: without what is written now, that one stays. */
  hadNote: boolean;
  onChange: (value: string) => void;
  /** On to the next open item: with what was written, or without it. */
  onAnswer: (keep: boolean) => void;
  /** A click elsewhere only closes it: what was written stays. */
  onClose: () => void;
}) {
  const { title, value, hadNote, onChange, onAnswer, onClose } = props;
  const t = useMessages();
  // The key that gave the verdict may still be held: its repeats are not text.
  const held = useRef(true);
  return (
    <div className="note-ask" role="group" aria-label={title}>
      <p className="note-ask-title">{title}</p>
      <input
        autoFocus
        className="note-ask-input"
        type="text"
        value={value}
        placeholder={t.detail.noteRejected}
        aria-label={t.detail.noteRejected}
        onChange={(event) => onChange(event.target.value)}
        onKeyDown={(event) => {
          if (held.current && event.repeat) {
            event.preventDefault();
            return;
          }
          held.current = false;
          // Picking a word of an input method is not the end of the note.
          if (isComposing(event)) return;
          if (event.key === 'Enter' || event.key === 'Escape') {
            event.preventDefault();
            onAnswer(event.key === 'Enter');
          }
        }}
        onKeyUp={() => {
          held.current = false;
        }}
        onBlur={onClose}
      />
      <div className="note-ask-buttons">
        {/* Pressed without taking the cursor from the box, which would close it first. */}
        <button type="button" onMouseDown={(event) => event.preventDefault()} onClick={() => onAnswer(true)}>
          {t.detail.askNext}
          <kbd>Enter</kbd>
        </button>
        <button type="button" onMouseDown={(event) => event.preventDefault()} onClick={() => onAnswer(false)}>
          {hadNote ? t.detail.askKeep : t.detail.askSkip}
          <kbd>Esc</kbd>
        </button>
      </div>
    </div>
  );
}

/**
 * The corner of the bar: a button that folds it down to one line, and opens
 * it again (`words`: what it is that folds away), after any other.
 */
export function BarTools(props: {
  folded: boolean;
  words: { fold: string; unfold: string };
  hint?: string;
  onFold: () => void;
  children?: ReactNode;
}) {
  const { folded, words, hint, onFold, children } = props;
  return (
    <div className="detail-tools">
      {children}
      <button type="button" className="detail-fold" aria-expanded={!folded} title={hint} onClick={onFold}>
        <span className="fold-mark" data-open={folded ? 'up' : true} aria-hidden />
        {folded ? words.unfold : words.fold}
      </button>
    </div>
  );
}
