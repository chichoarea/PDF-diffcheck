import { useRef } from 'react';
import { LANGUAGES, LANGUAGE_NAMES, LANGUAGE_TAGS, type Language } from '../i18n';
import type { Resume } from '../state/resume';
import { freeSlots, type Slot, type SlotIndex } from '../state/slots';
import { GitHubMark } from './GitHubMark';
import logo from './logo.png';
import { useMessages } from './useMessages';

/**
 * Files dropped that were not taken: more of them than there are free
 * slots. `times` counts the drops, so that each one says so anew.
 */
export interface Refusal {
  times: number;
}

interface Props {
  slots: readonly [Slot<{ pages: readonly unknown[] }>, Slot<{ pages: readonly unknown[] }>];
  dragging: boolean;
  /** The last files dropped that were not taken, and why; null after files were taken. */
  refusal: Refusal | null;
  /** A record of an earlier review that was put in, or why a file put in as one was not taken. */
  resume: Resume | null;
  /** Files chosen in the system's window, taken as dropped ones are. */
  onFiles: (files: File[]) => void;
  onSwap: () => void;
  /** Takes the file of a slot out: the wrong one was put in. */
  onRemove: (slot: SlotIndex) => void;
  language: Language;
  onLanguage: (language: Language) => void;
}

function SlotCard(props: { side: 'old' | 'new'; slot: Props['slots'][number]; onRemove: () => void }) {
  const { side, slot } = props;
  const t = useMessages();
  return (
    <div className="slot" data-status={slot.status}>
      <div className="slot-label">{t.slot[side]}</div>
      {/* What goes in a slot still empty, once the other one has a file. */}
      {slot.status === 'empty' && <div className="slot-meta">{t.slot.empty(side)}</div>}
      {slot.status !== 'empty' && <div className="slot-name">{slot.name}</div>}
      {slot.status === 'loading' && <div className="slot-meta">{t.slot.loading}</div>}
      {slot.status === 'ready' && (
        <div className="slot-meta">{t.slot.pageCount(slot.doc.pages.length)}</div>
      )}
      {slot.status === 'error' && <div className="slot-error">{t.openFailure[slot.reason]}</div>}
      {/* The wrong file: taken out, the slot takes the next one dropped or chosen. */}
      {slot.status !== 'empty' && (
        <button type="button" className="slot-remove" onClick={props.onRemove} aria-label={t.slot.remove} title={t.slot.remove}>
          ×
        </button>
      )}
    </div>
  );
}

export function DropPage({ slots, dragging, refusal, resume, onFiles, onSwap, onRemove, language, onLanguage }: Props) {
  const t = useMessages();
  const picker = useRef<HTMLInputElement>(null);
  const untouched = slots.every((slot) => slot.status === 'empty');
  // Too many files: the sentence says how many to drop instead.
  const flashing = refusal !== null;
  const tooMany = flashing ? t.drop.tooMany(freeSlots({ slots })) : null;
  return (
    <main className="drop-page" data-dragging={dragging}>
      <div className="language" role="group" aria-label={t.language.label}>
        {LANGUAGES.map((value) => (
          <button
            key={value}
            type="button"
            lang={LANGUAGE_TAGS[value]}
            aria-pressed={value === language}
            onClick={() => onLanguage(value)}
          >
            {LANGUAGE_NAMES[value]}
          </button>
        ))}
      </div>
      {/* The owner's drawing: somebody holding two sheets against each other. Said by the sentence under it, so no text of its own. */}
      <img className="drop-logo" src={logo} alt="" width={96} height={96} />
      {untouched ? (
        // A new element for each refused drop, so that it flashes each time.
        <p
          className="drop-prompt"
          key={flashing ? refusal!.times : 'open'}
          data-refused={flashing}
          role={flashing ? 'alert' : undefined}
        >
          {tooMany ?? t.drop.prompt}
        </p>
      ) : (
        <>
          <div className="slots">
            <SlotCard side="old" slot={slots[0]} onRemove={() => onRemove(0)} />
            <button type="button" className="swap" onClick={onSwap} aria-label={t.slot.swap}>
              ⇄
            </button>
            <SlotCard side="new" slot={slots[1]} onRemove={() => onRemove(1)} />
          </div>
          {tooMany && (
            <p className="drop-prompt drop-notice" key={refusal!.times} data-refused role="alert">
              {tooMany}
            </p>
          )}
        </>
      )}
      {/* A record of an earlier review: what to put in with it, or why it was not taken. */}
      {resume?.kind === 'record' && (
        <p className="drop-record" role="status">
          {t.resume.waiting(resume.name, resume.record.files.old.name, resume.record.files.new.name)}
          {/* The files will be compared as they were then, whatever they look like: said, or it would pass unseen. */}
          {resume.switched && (
            <>
              <br />
              {t.resume.switchedTo(t.mode.options[resume.record.mode].short)}
            </>
          )}
        </p>
      )}
      {resume && resume.kind !== 'record' && (
        <p className="drop-prompt drop-notice" data-refused role="alert">
          {resume.kind === 'several' ? t.resume.several : t.resume.notRecord(resume.name)}
        </p>
      )}
      {/* Not everyone can drag, or knows to: the system's own window does the same. */}
      <button
        type="button"
        className="pick-button"
        disabled={freeSlots({ slots }) === 0}
        onClick={() => picker.current?.click()}
      >
        {t.drop.pick}
      </button>
      <input
        ref={picker}
        type="file"
        accept=".pdf,application/pdf,.json,application/json"
        multiple
        hidden
        onChange={(event) => {
          const files = [...(event.currentTarget.files ?? [])];
          // The same file can be chosen again, after it failed to open.
          event.currentTarget.value = '';
          if (files.length > 0) onFiles(files);
        }}
      />
      {/* Nobody is asked what kind of file this is: who decides, what a document is not compared for, and that it can be changed. */}
      <p className="drop-kinds">
        {t.drop.kinds}
        <br />
        {t.drop.kindsNote}
      </p>
      {/* A record from last time goes in the same way: said here, or few find it. */}
      {resume?.kind !== 'record' && <p className="drop-resume">{t.drop.resumeHint}</p>}
      <p className="drop-privacy">{t.drop.privacy}</p>
      {/* In a tab of its own: a file already put in would be gone with this page. */}
      <a className="repository" href={__REPOSITORY__} target="_blank" rel="noreferrer" aria-label={t.drop.repository} title={t.drop.repository}>
        <GitHubMark />
      </a>
    </main>
  );
}
