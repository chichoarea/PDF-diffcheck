import { containsPoint, liesIn, unionRect, type Rect } from '../geometry';
import type { StrokeChange, StrokeGroup } from '../diffStrokes';
import type { MarkParams } from '../params';
import { Grid } from '../planar';
import { strokeBounds } from '../strokes';
import type { Changes } from './changed';
import type { NoteThere } from './known';
import { isFramed } from './placed';
import { grown, middleOf, sizeOf } from './shape';

// A number with an outline round it: AC-1 in a box, AW over 1 in a ring with
// a line across, the △ of a revision. No legend says what the outline is, and
// none needs to: it is part of what is written in it. Put in, taken out or
// moved with the text, it is told with that, and all that is written in one
// outline is one. A leader that goes to it, a wire, a wall are not part of it.

export interface TagChange {
  /** What is written in it, from above to below and from left to right. */
  texts: NoteThere[];
  /** Round the outline and the texts, as they were and as they are. */
  was: Rect | null;
  now: Rect | null;
  lines: StrokeGroup['lines'];
  fills: Rect[];
}

/** An outline is no further off than so many times the size of the letters in it. */
const REACH = 2.2;
/** The box round a letter is higher than it: the outline may go through that, so far in. */
const INSET = 0.5;
/** So many texts are written in one outline, and no more: more is a table or a note. */
const MOST_TEXTS = 4;

type Side = 'old' | 'new';
const PTS = { old: 'was', new: 'now' } as const;

interface Outline {
  box: Rect;
  lines: number[];
  fills: number[];
}

/** From above to below, those of one row from left to right. */
const inReadingOrder = (side: Side) => (a: NoteThere, b: NoteThere) => {
  const [p, q] = [middleOf(a[side]!), middleOf(b[side]!)];
  return Math.abs(p.y - q.y) > 0.5 * Math.max(a.size, b.size) ? p.y - q.y : p.x - q.x;
};

/** The texts that were put in, taken out or moved with the outline they are in; and the lines and the filled areas that are none of theirs. */
export function tagsChanged({ strokes, texts, fills }: Changes, params: MarkParams): { tags: TagChange[]; strokes: StrokeChange[]; fills: Changes['fills'] } {
  const taken = { old: new Set<number>(), new: new Set<number>() };
  const filled = { old: new Set<number>(), new: new Set<number>() };
  const at = (side: Side) => {
    const [lines, notes, areas] = [new Grid<number>(32), new Grid<NoteThere>(32), new Grid<number>(32)];
    strokes.forEach((change, n) => change[PTS[side]] && lines.insert(strokeBounds({ pts: change[PTS[side]]! }), n));
    for (const text of texts) if (text[side]) notes.insert(text[side], text);
    fills[side].forEach(({ box }, n) => areas.insert(box, n));
    return { lines, notes, areas };
  };
  const placed = { old: at('old'), new: at('new') };

  /** What changed right round a text on one side, all round it. */
  const outlineOf = (text: NoteThere, side: Side): Outline | null => {
    const box = text[side]!;
    const reach = REACH * text.size;
    const wide = grown(box, reach);
    if (sizeOf(wide) > 2 * params.size[1]) return null;
    const lines = placed[side].lines.query(wide).filter((n) => !taken[side].has(n) && liesIn(wide, strokes[n]![PTS[side]]!, 0.5));
    const areas = placed[side].areas.query(box).filter((n) => {
      const { box: area } = fills[side][n]!;
      return !filled[side].has(n) && containsPoint(area, middleOf(box)) && liesIn(wide, [area.x, area.y, area.x + area.width, area.y + area.height], 0.5) && area.height >= 1.2 * text.size;
    });
    const pts = lines.map((n) => strokes[n]![PTS[side]]!);
    const isRound = isFramed(box, pts, reach, INSET);
    if (!isRound && areas.length === 0) return null;
    const boxes = [...(isRound ? pts.map((one) => strokeBounds({ pts: one })) : []), ...areas.map((n) => fills[side][n]!.box)];
    return { box: boxes.reduce(unionRect), lines: isRound ? lines : [], fills: areas };
  };

  const told = new Set<NoteThere>();
  const tags = texts.flatMap((text): TagChange[] => {
    if (told.has(text) || text.kind === 'changed') return [];
    const sides: Side[] = text.kind === 'added' ? ['new'] : text.kind === 'removed' ? ['old'] : ['old', 'new'];
    const outlines = sides.map((side) => outlineOf(text, side));
    if (outlines.some((outline) => outline === null)) return [];
    // All that is written in it was put in, taken out or moved as this was.
    const within = (side: Side, { box }: Outline) => placed[side].notes.query(box).filter((other) => containsPoint(box, middleOf(other[side]!)));
    const together = [...new Set(sides.flatMap((side, n) => within(side, outlines[n]!)))];
    if (together.length > MOST_TEXTS || together.some((other) => other.kind !== text.kind || told.has(other))) return [];
    if (sides.length === 2 && sides.some((side, n) => together.some((other) => !containsPoint(outlines[n]!.box, middleOf(other[side]!))))) return [];
    for (const other of together) told.add(other);
    const lines: TagChange['lines'] = { was: [], now: [] };
    const boxes: Record<Side, Rect | null> = { old: null, new: null };
    const areas: Rect[] = [];
    sides.forEach((side, n) => {
      const outline = outlines[n]!;
      for (const k of outline.lines) {
        taken[side].add(k);
        lines[PTS[side]].push(strokes[k]![PTS[side]]!);
      }
      for (const k of outline.fills) {
        filled[side].add(k);
        areas.push(fills[side][k]!.box);
      }
      boxes[side] = [outline.box, ...together.map((other) => other[side]!)].reduce(unionRect);
    });
    return [{ texts: together.sort(inReadingOrder(sides.at(-1)!)), was: boxes.old, now: boxes.new, lines, fills: areas }];
  });
  return { tags, strokes: withoutTaken(strokes, taken), fills: { old: fills.old.filter((_, n) => !filled.old.has(n)), new: fills.new.filter((_, n) => !filled.new.has(n)) } };
}

/** The changes but for the lines told elsewhere: a line of which the one end is told was, at the other, taken out or put in. */
export function withoutTaken(strokes: readonly StrokeChange[], taken: { old: ReadonlySet<number>; new: ReadonlySet<number> }): StrokeChange[] {
  return strokes.flatMap((change, n): StrokeChange[] => {
    const was = change.was && taken.old.has(n) ? null : change.was;
    const now = change.now && taken.new.has(n) ? null : change.now;
    if (was === change.was && now === change.now) return [change];
    if (was) return [{ ...change, kind: 'removed', was, now: null }];
    return now ? [{ ...change, kind: 'added', was: null, now }] : [];
  });
}
