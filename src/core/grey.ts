// A picture of a page without its colours. The change marks are multiplied
// with the page (see MarkerLayer), which only looks as it is meant to on
// black, white and grey: yellow over a blue fill is green, and blue over a
// blue line is not there. So the pages are shown in grey, the marks in colour.

/** So wide a stretch of a row is looked at together, in pixels… */
const STRETCH = 12;
/** …and has a colour where its reddest, greenest and bluest are this far apart on average (of 255). */
const APART = 16;
/** So many of them, and the picture has colours: a word in red, not a speck in a scan. */
const ENOUGH = 24;

/**
 * Whether there is colour in the picture (RGBA) that is one of the drawing's
 * own. Not taken for that: ink that is nearly black, paper that is nearly
 * white, and the edges of black letters where the screen's text is smoothed
 * in colour. Those make up for each other within a stretch: what one edge of
 * a stem has too much of red, the other has too much of blue.
 */
export function hasColour(pixels: Uint8ClampedArray, width: number, height: number): boolean {
  const stretch = Math.min(STRETCH, width);
  const apart = APART * stretch;
  let found = 0;
  for (let y = 0; y < height; y++) {
    let r = 0;
    let g = 0;
    let b = 0;
    const row = y * width * 4;
    for (let x = 0; x < width; x++) {
      const at = row + x * 4;
      r += pixels[at]!;
      g += pixels[at + 1]!;
      b += pixels[at + 2]!;
      if (x >= stretch) {
        const left = at - stretch * 4;
        r -= pixels[left]!;
        g -= pixels[left + 1]!;
        b -= pixels[left + 2]!;
      }
      if (x < stretch - 1) continue;
      if (Math.max(r, g, b) - Math.min(r, g, b) >= apart && ++found >= Math.min(ENOUGH, width * height)) return true;
    }
  }
  return false;
}

/**
 * Takes the colours out of a picture (RGBA), in place.
 *
 * How bright a colour looks is not enough to go by: yellow and white are the
 * same then, and a yellow line on a pale fill is gone. Half of each: how
 * bright it looks, and that or the middle between its strongest and its
 * weakest part, whichever is darker. So a full yellow is a light grey that
 * can be told from paper, and words on a yellow fill can still be read.
 */
export function takeColours(pixels: Uint8ClampedArray): void {
  for (let at = 0; at < pixels.length; at += 4) {
    const r = pixels[at]!;
    const g = pixels[at + 1]!;
    const b = pixels[at + 2]!;
    if (r === g && g === b) continue;
    const bright = 0.299 * r + 0.587 * g + 0.114 * b;
    const middle = (Math.max(r, g, b) + Math.min(r, g, b)) / 2;
    pixels[at] = pixels[at + 1] = pixels[at + 2] = (bright + Math.min(bright, middle)) / 2;
  }
}
