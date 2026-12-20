import { useRef, useState } from 'react';
import { isComposing } from './keys';

interface Props {
  /** The page shown, from 1; null where this file has no page here. */
  value: number | null;
  total: number;
  /** What the box is, for a screen reader. */
  label: string;
  /** A number from 1 to `total` was typed in. */
  onGo: (page: number) => void;
}

/**
 * The number of the page shown, which can be typed over: Enter, or leaving
 * the box, goes to the page typed (full-width digits too); Escape, or a
 * number that is no page, leaves it as it was.
 */
export function PageNumber({ value, total, label, onGo }: Props) {
  const [typed, setTyped] = useState<string | null>(null);
  const cancelled = useRef(false);
  const current = value === null ? '—' : String(value);
  return (
    <input
      className="page-number"
      inputMode="numeric"
      aria-label={label}
      value={typed ?? current}
      // As wide as the largest number there is.
      style={{ width: `calc(${String(total).length}ch + 14px)` }}
      onFocus={(event) => {
        cancelled.current = false;
        setTyped(value === null ? '' : String(value));
        event.currentTarget.select();
      }}
      onChange={(event) => setTyped(event.target.value)}
      onKeyDown={(event) => {
        // Full-width digits come through an input method: its Enter picks them.
        if (isComposing(event)) return;
        if (event.key === 'Enter') event.currentTarget.blur();
        else if (event.key === 'Escape') {
          cancelled.current = true;
          event.currentTarget.blur();
        }
      }}
      onBlur={() => {
        const page = Number.parseInt((typed ?? '').normalize('NFKC').trim(), 10);
        setTyped(null);
        if (!cancelled.current && page >= 1 && page <= total && page !== value) onGo(page);
      }}
    />
  );
}
