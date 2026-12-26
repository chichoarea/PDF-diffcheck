import { createContext, useContext } from 'react';
import { PALETTES, type Palette } from '../core/overlay';

/** The address parameter the choice is kept in, as the language is: a bookmark keeps it, and nothing is stored. */
const PARAMETER = 'colors';

const isPalette = (value: string | null): value is Palette => value !== null && (PALETTES as readonly string[]).includes(value);

/** The colours to show: those the address asks for, else the usual ones. `search` is `location.search`. */
export function choosePalette(search: string): Palette {
  const named = new URLSearchParams(search).get(PARAMETER);
  return isPalette(named) ? named : 'usual';
}

/** The address with the choice written into it, or taken out of it; the rest of it stays. */
export function withPalette(href: string, palette: Palette): string {
  const url = new URL(href);
  if (palette === 'usual') url.searchParams.delete(PARAMETER);
  else url.searchParams.set(PARAMETER, palette);
  return url.href;
}

/** The colours chosen, and how to choose others. */
export const PaletteContext = createContext<{ palette: Palette; onPalette: (palette: Palette) => void }>({
  palette: 'usual',
  onPalette: () => {},
});

export const usePalette = () => useContext(PaletteContext);
