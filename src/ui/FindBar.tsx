import { useEffect, useRef } from 'react';
import { isComposing } from './keys';
import type { Finding } from './useFind';
import { useMessages } from './useMessages';

/**
 * Words looked for on the pages (see useFind), over the corner of the drawing.
 * `asked` counts the presses of ⌘F: each one puts the cursor in the box.
 */
export function FindBar({ find, asked, onClose }: { find: Finding; asked: number; onClose: () => void }) {
  const t = useMessages();
  const boxRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    boxRef.current!.focus();
    boxRef.current!.select();
  }, [asked]);
  const { counts, side, at, asked: looking, reading, none, textless } = find;
  const any = counts.old + counts.new > 0;
  return (
    <div
      className="find"
      role="search"
      // The buttons leave the cursor in the box: Enter goes on to the next.
      onMouseDown={(event) => {
        if (event.target !== boxRef.current) event.preventDefault();
      }}
      onKeyDown={(event) => {
        if (event.key !== 'Escape' || isComposing(event)) return;
        event.stopPropagation();
        onClose();
      }}
    >
      <div className="find-line">
        <input
          ref={boxRef}
          className="find-box"
          type="text"
          value={find.text}
          placeholder={t.find.placeholder}
          aria-label={t.find.placeholder}
          autoComplete="off"
          spellCheck={false}
          onChange={(event) => find.type(event.target.value, (event.nativeEvent as InputEvent).isComposing)}
          onCompositionEnd={(event) => find.type(event.currentTarget.value, false)}
          onKeyDown={(event) => {
            if (event.key !== 'Enter' || isComposing(event)) return;
            event.preventDefault();
            find.step(event.shiftKey ? -1 : 1);
          }}
        />
        <div className="find-sides" role="group" aria-label={t.find.sides}>
          {(['old', 'new'] as const).map((of) => (
            <button key={of} type="button" aria-pressed={any && side === of} disabled={counts[of] === 0} onClick={() => find.pickSide(of)}>
              {t.slot[of]}
              <span className="find-count">
                {looking && (side === of && at > 0 ? `${at} / ${counts[of]}` : counts[of])}
                {reading && '…'}
              </span>
            </button>
          ))}
        </div>
        <button type="button" onClick={() => find.step(-1)} disabled={!any} aria-label={t.find.previous} title={`${t.find.previous} (Shift+Enter)`}>
          ‹
        </button>
        <button type="button" onClick={() => find.step(1)} disabled={!any} aria-label={t.find.next} title={`${t.find.next} (Enter)`}>
          ›
        </button>
        <button type="button" onClick={onClose} aria-label={t.find.close} title={`${t.find.close} (Esc)`}>
          ×
        </button>
      </div>
      {none && <p role="status">{t.find.none}</p>}
      {looking && !reading && textless.old + textless.new > 0 && <p>{t.find.textless(textless.old, textless.new)}</p>}
    </div>
  );
}
