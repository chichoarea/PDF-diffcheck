import { useEffect, useId, useRef } from 'react';
import { useMessages } from './useMessages';

interface Props {
  /** The PDFs dropped, by name. */
  names: readonly string[];
  /** The comparison on screen has marks that are not in a record. */
  unsaved: boolean;
  /** These instead of the ones on screen. */
  onStart: () => void;
  onLeave: () => void;
}

/**
 * PDFs dropped on the result page. The page is not left for them without
 * asking: a file can slip from the hand, and the review would go with it.
 */
export function DropAsk({ names, unsaved, onStart, onLeave }: Props) {
  const t = useMessages();
  const id = useId();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const stayRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!dialogRef.current!.open) dialogRef.current!.showModal();
    // Space or Enter, pressed for the page a moment after a file slipped onto
    // it, must not be the answer that loses the review.
    stayRef.current!.focus();
  }, []);
  const tooMany = names.length > 2;
  return (
    <dialog
      className="drop-ask"
      ref={dialogRef}
      aria-labelledby={id}
      onClose={onLeave}
      // The keys of the page are not for what is over it.
      onKeyDown={(event) => event.stopPropagation()}
      onKeyUp={(event) => event.stopPropagation()}
    >
      <p className="drop-ask-title" id={id}>
        {tooMany ? t.drop.tooMany(2) : t.newComparison.withDropped(names.length)}
      </p>
      <ul className="drop-ask-names">
        {names.map((name, at) => (
          <li key={at}>{name}</li>
        ))}
      </ul>
      {unsaved && !tooMany && <p className="drop-ask-lost">{t.newComparison.lost}</p>}
      <div className="drop-ask-buttons">
        {!tooMany && (
          <button type="button" className="drop-ask-start" onClick={onStart}>
            {t.newComparison.start}
          </button>
        )}
        <button type="button" ref={stayRef} onClick={onLeave}>
          {tooMany ? t.ai.close : t.newComparison.stay}
        </button>
      </div>
    </dialog>
  );
}
