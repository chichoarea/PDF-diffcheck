import { PAGINGS, type Paging } from './paging';
import { useMessages } from './useMessages';

interface Props {
  paging: Paging;
  onPaging: (paging: Paging) => void;
}

/** The end of a page and the beginning of the next; and one page, all of it. */
const ICONS: Record<Paging, string> = {
  continuous: 'M3.5 .5v6h11v-6M3.5 17.5v-6h11v6M6 3.5h6M6 14.5h6',
  single: 'M3.5 1.5h11v15h-11ZM6 5.5h6M6 8.5h6M6 11.5h3.5',
};

/**
 * How a document is gone through: both ways, one above the other, and the one
 * that is on pressed in. One button that changes would leave open whether it
 * shows what is on or what it does. In the corner of the pages, where the hand
 * is that scrolls them.
 */
export function PagingSwitch({ paging, onPaging }: Props) {
  const { label, options } = useMessages().view.paging;
  return (
    <div className="paging-switch" role="group" aria-label={label}>
      {PAGINGS.map((value) => (
        <button
          key={value}
          type="button"
          aria-pressed={paging === value}
          aria-label={options[value].name}
          title={`${options[value].name}\n${options[value].hint}`}
          onClick={() => onPaging(value)}
        >
          <svg viewBox="0 0 18 18" width="18" height="18" aria-hidden="true">
            <path d={ICONS[value]} />
          </svg>
        </button>
      ))}
    </div>
  );
}
