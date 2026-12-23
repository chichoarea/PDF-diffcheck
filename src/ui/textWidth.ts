const measures = new Map<string, (text: string) => number>();

/**
 * Measures how wide a text is, in CSS pixels, set in a typeface (a CSS
 * `font-family`) at a size: as the browser sets it, with the font there is
 * for each letter on this computer.
 */
export function widthIn(family: string, size: number): (text: string) => number {
  const font = `${size}px ${family}`;
  let measure = measures.get(font);
  if (!measure) {
    const context = document.createElement('canvas').getContext('2d')!;
    context.font = font;
    measures.set(font, (measure = (text) => context.measureText(text).width));
  }
  return measure;
}
