import type { Rect } from '../core/geometry';

// The lines of a text as they are framed: a paragraph is one frame, not a pile of them.

// Lines that begin this close to each other (points) begin at the same margin.
const EDGE = 2;
// Lines set ragged right end within this share of their width of each other.
const RAGGED = 0.15;
// The text of a note begins no further in from its number than this, in heights of a line.
const HANGING = 6;

/**
 * `next` is the line right under the block `last`: it begins at the same
 * margin and ends about where the block does. A line that ends well short
 * of it (the last of a paragraph, a few words in the next line) is not, or
 * the box would take in words that are no part of the item. `hanging`: it may
 * begin further in, under the text of a note whose number stands out to the
 * left. (Further out, the first line began in the middle of one.)
 */
const continues = (last: Rect, next: Rect, hanging: boolean) =>
  next.x - last.x >= -EDGE &&
  next.x - last.x <= (hanging ? HANGING * next.height : EDGE) &&
  Math.abs(next.x + next.width - (last.x + last.width)) <=
    Math.max(EDGE, RAGGED * Math.max(last.width, next.width)) &&
  next.y >= last.y &&
  next.y - (last.y + last.height) < next.height;

/** Full lines that follow each other as one box, and which of the lines it begins with. */
export function lineBlocks(lines: readonly Rect[], hanging = false): { box: Rect; first: number }[] {
  const out: { box: Rect; first: number }[] = [];
  lines.forEach((line, first) => {
    const last = out.at(-1);
    if (last && last.box.width > 0 && line.width > 0 && continues(last.box, line, hanging)) {
      const x = Math.min(last.box.x, line.x);
      const right = Math.max(last.box.x + last.box.width, line.x + line.width);
      last.box = { x, y: last.box.y, width: right - x, height: line.y + line.height - last.box.y };
    } else {
      out.push({ box: { ...line }, first });
    }
  });
  return out;
}
