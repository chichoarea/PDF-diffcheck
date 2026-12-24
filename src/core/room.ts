import { center, containsPoint, unionRect, type Rect, type Size } from './geometry';
import type { RoomParams } from './params';
import { changesInMoved, isRestyled, type ChangeItem } from './report';
import { strokeBounds, type StrokeEntity } from './strokes';

/**
 * Where there is room around a text for a note about it, without covering
 * anything: for notes of several heights, how wide one may be (points) that
 * stands right against the text.
 */
export interface Room {
  /** The text. */
  box: Rect;
  free: RoomFor[];
}

export interface RoomFor {
  /** How high the note is. */
  height: number;
  /** Beside the text, its middle at the middle of the text. */
  left: number;
  right: number;
  /** Over the text or under it, from where the text begins. */
  above: number;
  below: number;
}

/** From where to where across something is, as far as it is between two heights; null where it is not. */
function acrossAt(one: Rect | StrokeEntity, top: number, bottom: number): readonly [number, number] | null {
  if ('kind' in one && one.kind === 'line') {
    const [x0, y0, x1, y1] = one.pts as [number, number, number, number];
    const [high, low] = [Math.max(top, Math.min(y0, y1)), Math.min(bottom, Math.max(y0, y1))];
    if (high > low) return null;
    const ends = y0 === y1 ? [x0, x1] : [high, low].map((y) => x0 + ((x1 - x0) * (y - y0)) / (y1 - y0));
    return [Math.min(...ends), Math.max(...ends)];
  }
  const box = 'kind' in one ? strokeBounds(one) : one;
  return box.y + box.height < top || box.y > bottom ? null : [box.x, box.x + box.width];
}

const rounded = (value: number) => Math.round(value * 10) / 10;

/** Tells of a text on a page how much room there is around it (see Room), up to the next text or line, or the edge of the page. */
export function roomAround(
  page: Size,
  texts: readonly { bbox: Rect }[],
  strokes: readonly StrokeEntity[],
  params: RoomParams,
): (text: Rect) => Room {
  // What is on the page, by how far down it is.
  const step = 20;
  const rows = new Map<number, (Rect | StrokeEntity)[]>();
  const enter = (one: Rect | StrokeEntity, { y, height }: Rect) => {
    for (let row = Math.floor(y / step); row <= Math.floor((y + height) / step); row++) {
      const list = rows.get(row);
      if (list) list.push(one);
      else rows.set(row, [one]);
    }
  };
  for (const { bbox } of texts) enter(bbox, bbox);
  for (const stroke of strokes) enter(stroke, strokeBounds(stroke));

  /** How far it is free to the left of `x` and to the right of `end`, in a strip of the page `height` high from `top`. */
  const strip = (top: number, height: number, x: number, end: number): { left: number; right: number } => {
    if (top < 0 || top + height > page.height) return { left: 0, right: 0 };
    const [high, low] = [top + params.brim * height, top + (1 - params.brim) * height];
    let from = Math.max(0, x - params.reach);
    let to = Math.min(page.width, end + params.reach);
    for (let row = Math.floor(high / step); row <= Math.floor(low / step); row++) {
      for (const one of rows.get(row) ?? []) {
        const across = acrossAt(one, high, low);
        if (!across) continue;
        // The text itself, and what is written or drawn over it, stands in no note's way.
        if (across[1] > end + params.touch) to = Math.min(to, Math.max(end, across[0]));
        if (across[0] < x - params.touch) from = Math.max(from, Math.min(x, across[1]));
      }
    }
    return { left: rounded(x - from), right: rounded(to - end) };
  };

  return (box) => ({
    box,
    free: params.heights.map((share): RoomFor => {
      const height = share * box.height;
      const beside = strip(box.y + (box.height - height) / 2, height, box.x, box.x + box.width);
      return {
        height: rounded(height),
        ...beside,
        above: strip(box.y - height, height, box.x, box.x).right,
        below: strip(box.y + box.height, height, box.x, box.x).right,
      };
    }),
  });
}

/** From the edge of an empty cell to what is written in it (points). */
const INSET = 2;

/**
 * Gives every item whose old value is shown with the new one the room there
 * is for it (see ChangeItem.room). A cell has it around its text, up to its
 * rules; one with no text any more has all of it.
 */
export function withRoom<T extends Pick<ChangeItem, 'kind' | 'target' | 'oldValue' | 'newValue' | 'newBox' | 'newSpans' | 'parts' | 'table'>>(
  items: readonly T[],
  page: Size,
  texts: readonly { bbox: Rect }[],
  strokes: readonly StrokeEntity[],
  params: RoomParams,
): (T & Pick<ChangeItem, 'room'>)[] {
  // Entered only once there is something to ask: most pages have no change.
  let around: ((text: Rect) => Room) | null = null;
  const roomOf = (text: Rect) => (around ??= roomAround(page, texts, strokes, params))(text);
  const inCell = (cell: Rect): Rect => {
    const own = texts.filter(({ bbox }) => containsPoint(cell, center(bbox))).map(({ bbox }) => bbox);
    return own.length > 0 ? own.reduce(unionRect) : { x: cell.x + INSET, y: cell.y + INSET, width: 0, height: Math.max(0, cell.height - 2 * INSET) };
  };
  return items.map((item) => {
    const { kind, target, table, newBox, newSpans } = item;
    if (kind !== 'changed') return item;
    // A note has several places, words in the lines of it (see ChangeItem.newSpans).
    if (target === 'text' && newBox && !isRestyled(item)) {
      const inMoved = changesInMoved(item);
      if (inMoved.length > 0) return { ...item, room: inMoved.map((part) => roomOf(part.newSpans[0]?.box ?? newBox)) };
      return { ...item, room: newSpans ? newSpans.map(({ box }) => roomOf(box)) : [roomOf(newBox)] };
    }
    const cells = target === 'table' && (table?.part === 'cell' || table?.part === 'head');
    return cells && newSpans ? { ...item, room: newSpans.map(({ box }) => roomOf(inCell(box))) } : item;
  });
}
