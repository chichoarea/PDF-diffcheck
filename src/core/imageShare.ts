import type { Rect, Size } from './geometry';

/** Cells across and down the page in which pictures are counted. */
const CELLS = 64;

/**
 * The share of a page (0…1) that pictures cover: where several overlap,
 * once. Counted on a grid of 64 × 64 cells, by whether the centre of a cell
 * is covered, which is close enough to tell a page that is a picture from
 * one that has a picture on it.
 */
export function imageShare(images: readonly Rect[], page: Size): number {
  if (page.width <= 0 || page.height <= 0 || images.length === 0) return 0;
  const covered = new Uint8Array(CELLS * CELLS);
  const cellWidth = page.width / CELLS;
  const cellHeight = page.height / CELLS;
  // The cells whose centres lie in [from, to): centre of cell n is (n + 0.5) × size.
  const span = (from: number, to: number, size: number) => [
    Math.max(0, Math.ceil(from / size - 0.5)),
    Math.min(CELLS, Math.ceil(to / size - 0.5)),
  ];
  let count = 0;
  for (const image of images) {
    const [x0, x1] = span(image.x, image.x + image.width, cellWidth);
    const [y0, y1] = span(image.y, image.y + image.height, cellHeight);
    for (let y = y0!; y < y1!; y++) {
      for (let x = x0!; x < x1!; x++) {
        const at = y * CELLS + x;
        if (covered[at] === 0) {
          covered[at] = 1;
          count++;
        }
      }
    }
  }
  return count / (CELLS * CELLS);
}
