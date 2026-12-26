import type { Rect } from '../geometry';
import type { MarkParams } from '../params';
import { sameColour } from '../colour';
import { strokeBounds, type StrokeEntity } from '../strokes';
import type { Known } from '../report';
import { isWorded } from './legend';
import { SAME_COLOUR, type ReadSheet } from './placed';
import { boundsOf, inkOf, pointsAlong, sizeOf, type LineIndex } from './shape';

// Of lines that changed, the tool knows which, and mostly not what they are.
// What it can say of them without being in any doubt is told here, and
// nothing that is a guess: that the same lines went elsewhere, and how far, or
// are drawn with another pen; that a leader went with its note. The marks the
// sheet itself says of what they are were taken out before (see changed.ts).
// All else is left for someone who can look at it.

/** The lines that changed at one place, as they were and as they are, in the coordinates of the new page. */
export interface Changed {
  kind: 'added' | 'removed' | 'changed' | 'moved';
  was: readonly (readonly number[])[];
  now: readonly (readonly number[])[];
}

/** A text that was put in, taken out or moved, and where it was and is, in the coordinates of the new page. */
export interface NoteThere {
  kind: 'added' | 'removed' | 'moved' | 'changed';
  text: string;
  old: Rect | null;
  new: Rect | null;
  size: number;
}

const rounded = (v: number) => Math.round(v * 100) / 100 || 0;

type Lines = readonly (readonly number[])[];

/** Two lists of lines are the same ones, so far from one another; null where they are not. */
function shiftOf(was: Lines, now: Lines, within: number): [number, number] | null {
  if (was.length === 0 || was.length !== now.length) return null;
  const [a, b] = [boundsOf(was.map((pts) => ({ pts }))), boundsOf(now.map((pts) => ({ pts })))];
  const [dx, dy] = [b.x - a.x, b.y - a.y];
  if (Math.hypot(dx, dy) <= 2 * within) return null;
  const left = [...now];
  for (const pts of was) {
    const n = left.findIndex((other) => other.length === pts.length && other.every((v, k) => Math.abs(v - pts[k]! - (k % 2 === 0 ? dx : dy)) <= within));
    if (n < 0) return null;
    left.splice(n, 1);
  }
  return [dx, dy];
}

/** The line of a sheet that a piece of one lies on: the shortest there is. */
function lineUnder(pts: readonly number[], index: LineIndex, slack: number): StrokeEntity | null {
  const points = pointsAlong(pts, 2);
  const under = index.touching(boundsOf([{ pts }])).filter((line) => points.every(inkOf([line.pts], slack)));
  return under.sort((a, b) => sizeOf(strokeBounds(a)) - sizeOf(strokeBounds(b)))[0] ?? null;
}

/** So many times as long as the piece that changed, a line is one of what is around it. */
const LONGER = 4;

/** The lines that changed, from end to end: where a mark went on only a little, some of it is covered by what is there now. */
function wholeLines(pieces: Lines, index: LineIndex, slack: number): Lines | null {
  const whole = new Set<StrokeEntity>();
  for (const pts of pieces) {
    const line = lineUnder(pts, index, slack);
    if (!line || sizeOf(strokeBounds(line)) > LONGER * sizeOf(boundsOf(pieces.map((piece) => ({ pts: piece }))))) return null;
    whole.add(line);
  }
  return [...whole].map(({ pts }) => pts);
}

/** The same lines at the same place, drawn with another pen: what of it is another; null where they are not the same, or not all alike. */
function penOf({ kind, was, now }: Changed, sheets: { old: ReadSheet; new: ReadSheet }, slack: number): Known['pen'] | null {
  if (kind !== 'changed' || was.length !== now.length || !was.every((pts, n) => pts.length === now[n]!.length && pts.every((v, k) => Math.abs(v - now[n]![k]!) <= slack))) return null;
  const pens = was.map((pts, n) => {
    const [a, b] = [lineUnder(pts, sheets.old.index(), slack), lineUnder(now[n]!, sheets.new.index(), slack)];
    if (!a || !b) return null;
    const [dashedBefore, dashedNow] = [a.dashes !== undefined, b.dashes !== undefined];
    return {
      ...(dashedBefore !== dashedNow ? { dashed: dashedNow } : {}),
      ...(Math.abs(a.width - b.width) > 0.1 * Math.max(a.width, b.width) ? { width: [rounded(a.width), rounded(b.width)] as [number, number] } : {}),
      ...(sameColour(a.color, b.color, SAME_COLOUR) ? {} : { colour: true as const }),
    };
  });
  const [first] = pens;
  if (!first || Object.keys(first).length === 0) return null;
  return pens.every((pen) => JSON.stringify(pen) === JSON.stringify(first)) ? first : null;
}

/** The lines that make up a leader are few. */
const LEADER = 4;

/** Whether some lines are one leader or more, each to a note of its own; and to which. Null where any of them is not. */
function leadersTo(lines: Lines, notes: readonly { note: NoteThere; box: Rect }[], within: number): NoteThere[] | null {
  if (lines.length === 0 || lines.some((pts) => pts.length !== 4)) return null;
  // Those that begin where another ends are one.
  const left = [...lines];
  const found: NoteThere[] = [];
  while (left.length > 0) {
    const chain = [left.shift()!];
    for (let grown = true; grown; ) {
      grown = false;
      for (const [n, pts] of [...left.entries()].reverse()) {
        const meets = chain.some((other) => [0, 2].some((i) => [0, 2].some((j) => Math.hypot(other[i]! - pts[j]!, other[i + 1]! - pts[j + 1]!) <= within)));
        if (!meets) continue;
        chain.push(...left.splice(n, 1));
        grown = true;
      }
    }
    if (chain.length > LEADER) return null;
    const ends = chain.flatMap((pts) => [[pts[0]!, pts[1]!], [pts[2]!, pts[3]!]] as const);
    const to = notes.find(({ note: { size }, box }) => {
      // At either end of a line of it, and all of it on that side.
      const reach = 1.2 * size;
      const isBeside = (side: 'left' | 'right') => {
        const edge = side === 'left' ? box.x : box.x + box.width;
        const out = side === 'left' ? -1 : 1;
        return (
          ends.some(([x, y]) => (x - edge) * out >= -0.2 * size && (x - edge) * out <= reach && y >= box.y - 0.3 * size && y <= box.y + box.height + 0.3 * size) &&
          ends.every(([x]) => (x - edge) * out >= -0.2 * size)
        );
      };
      return isBeside('left') || isBeside('right');
    });
    // Two lines side by side to one label are the faces of a wall.
    if (!to || found.includes(to.note)) return null;
    found.push(to.note);
  }
  return found;
}

function leaderOf({ was, now }: Changed, notes: readonly NoteThere[], params: MarkParams): Known['leader'] | null {
  const there = (side: 'old' | 'new') => notes.flatMap((note) => (note[side] && isWorded(note.text) ? [{ note, box: note[side]! }] : []));
  const from = was.length === 0 ? [] : leadersTo(was, there('old'), params.off);
  const to = now.length === 0 ? [] : leadersTo(now, there('new'), params.off);
  if (!from || !to) return null;
  const [first, ...others] = new Set([...from, ...to]);
  if (!first || others.some(({ kind }) => kind !== first.kind)) return null;
  // Lines that are there both before and after go with notes that are.
  if (was.length > 0 && now.length > 0 && (from.length !== to.length || from.some((note) => !to.includes(note)))) return null;
  // As they are read, from the top down, not as their lines were drawn.
  const top = (note: NoteThere) => (note.new ?? note.old)!;
  const read = [first, ...others].sort((a, b) => top(a).y - top(b).y || top(a).x - top(b).x);
  return { note: read.map(({ text }) => text).join('、'), kind: first.kind };
}

/** What there is no doubt of about a change of some lines that are no mark of the legend; undefined where that is nothing. */
export function knownOf(changed: Changed, sheets: { old: ReadSheet; new: ReadSheet }, notes: readonly NoteThere[], params: MarkParams): Known | undefined {
  const { kind, was, now } = changed;
  const within = params.off + 0.15;
  const leader = leaderOf(changed, notes, params);
  if (was.length > 0 && now.length > 0) {
    // Three lines at least, or what the comparison found to have moved as it was: two are the same all over a sheet.
    const pieces = kind === 'moved' || was.length > 2 ? shiftOf(was, now, within) : null;
    const from = pieces ? null : wholeLines(was, sheets.old.index(), params.off);
    const to = from && wholeLines(now, sheets.new.index(), params.off);
    const shift = pieces ?? (from && to && from.length > 2 ? shiftOf(from, to, within) : null);
    if (shift) return { shift: [rounded(shift[0]), rounded(shift[1])], ...(leader ? { leader } : {}) };
    const pen = penOf(changed, sheets, within);
    if (pen) return { pen };
  }
  return leader ? { leader } : undefined;
}
