import { createContext, useContext } from 'react';

/** How a document is gone through: its pages follow one another, or there is one at a time. */
export const PAGINGS = ['continuous', 'single'] as const;
export type Paging = (typeof PAGINGS)[number];

/** The address parameter the choice is kept in, as the language and the colours are (see palette.ts). */
const PARAMETER = 'pages';

const isPaging = (value: string | null): value is Paging => value !== null && (PAGINGS as readonly string[]).includes(value);

/** What the address asks for, else page after page, as most read. `search` is `location.search`. */
export function choosePaging(search: string): Paging {
  const named = new URLSearchParams(search).get(PARAMETER);
  return isPaging(named) ? named : 'continuous';
}

/** The address with the choice written into it, or taken out of it; the rest of it stays. */
export function withPaging(href: string, paging: Paging): string {
  const url = new URL(href);
  if (paging === 'continuous') url.searchParams.delete(PARAMETER);
  else url.searchParams.set(PARAMETER, paging);
  return url.href;
}

/** What was chosen, and how to choose the other. */
export const PagingContext = createContext<{ paging: Paging; onPaging: (paging: Paging) => void }>({
  paging: 'continuous',
  onPaging: () => {},
});

export const usePaging = () => useContext(PagingContext);
