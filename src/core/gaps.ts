import { outlineOf, turnOf, wayOut } from './curves';
import { lengthAlong, type Point, type Rect } from './geometry';
import type { StrokeParams } from './params';
import type { DashPattern } from './pens';
import { Grid } from './planar';
import { strokeBounds, type StrokeEntity } from './strokes';

// A line that one version draws through and the other with gaps in it. One gap
// is an opening, and so is one with a line across at either end: that of a
// window, or the place of a mark set into the line. Gaps of one length, a little
// way from each other along an outline, are those of dashes: a small frame that
// is dashed now has one or two on each side, too few for the side to be read as
// a dashed line (dashes.ts). Told gap by gap it would be four lines "taken out",
// none of which was a line.

/** Gaps of one length are those of dashes if there are so many; one alone is, where the sheet has such dashes. */
const FEWEST = 2;
/** What is drawn from one gap of dashes to the next, round a corner too, is no longer than this many times the gap. */
const LONGEST = 12;
/** What is drawn before the first gap and after the last belongs to them up to so many times the gap. */
const AROUND = 6;
/** So many pieces are looked at on the way from one gap to the next: more are no outline. */
const STEPS = 200;
/** Which way a shorter piece goes says nothing (points). */
const LOOK = 1;
/** A shorter stretch is a rounding error (points). */
const NOTHING = 0.01;

/** A stretch of a stroke: from how far along it to how far (points). */
export interface Stretch {
  stroke: number;
  from: number;
  to: number;
}
/** A stretch the other version draws; or `hidden`: it does not, but there are other lines over it. */
export interface Drawn {
  from: number;
  to: number;
  hidden: boolean;
}

/** What the other version draws along the strokes of one. */
export interface Across {
  /** Where along a stroke it draws it; null: that one is not to be looked at. */
  drawnOn: (stroke: number) => readonly Drawn[] | null;
  /** Whether a line of it goes another way so far along a stroke. */
  crosses: (stroke: number, at: number) => boolean;
  /** How lines are dashed on that sheet. */
  known: readonly DashPattern[];
}

/** An outline that the other version draws dashed. */
export interface DashedOutline {
  /** Line by line, round a bend but not round a corner: its gaps, and what is drawn before, between and after them. */
  lines: { gaps: Stretch[]; drawn: Stretch[] }[];
  /** What leads from one of these lines to another and has no gap. */
  between: Stretch[];
}

/** An end of a stroke: twice its place in the list, and one more for its last point. */
type End = number;
/** A stretch that is drawn in the other version too, or one that is not. */
interface Part extends Stretch {
  gap: boolean;
  hidden: boolean;
  /** Its place among the parts of its stroke. */
  n: number;
}
/** A part, seen from the side of it where it begins (0) or ends (1). */
interface Door {
  part: Part;
  side: 0 | 1;
}
/** Parts that are not drawn and go on from one another, round a corner too. */
interface Gap {
  parts: Part[];
  length: number;
  /** What is drawn where it ends. */
  doors: Door[];
  /** It lies between two of them, and at one end at least the line goes on: from corner to corner it is a line of its own. */
  inLine: boolean;
  /** There is a corner in it or at an end of it. */
  bent: boolean;
  /** There is a line across at each of its ends. */
  opening: boolean;
}
/** A way over what is drawn, from a gap. */
interface Way {
  door: Door;
  length: number;
  /** How much of that is hidden. */
  hidden: number;
  before: Way | null;
}

const sizeOf = ({ from, to }: Stretch) => to - from;

/** The outlines among the strokes of one version that the other draws dashed. `changed` are the strokes to look at. */
export function dashedOutlines(
  strokes: readonly StrokeEntity[],
  changed: Iterable<number>,
  { drawnOn, crosses, known }: Across,
  params: StrokeParams,
  near: (box: Rect) => boolean = () => true,
): DashedOutline[] {
  const most = (params.dashTurn * Math.PI) / 180;
  const pointAt = (end: End): Point => {
    const { pts } = strokes[end >> 1]!;
    const k = end & 1 ? pts.length - 2 : 0;
    return { x: pts[k]!, y: pts[k + 1]! };
  };
  const ends = new Grid<End>(1);
  strokes.forEach((stroke, k) => {
    if (stroke.dashes || !near(strokeBounds(stroke))) return;
    for (const end of [2 * k, 2 * k + 1]) ends.insert({ ...pointAt(end), width: 0, height: 0 }, end);
  });
  const reach = params.joinTolerance;
  /** The ends of other strokes where this one ends. */
  const meets = (end: End): End[] => {
    const { x, y } = pointAt(end);
    return ends.query({ x: x - reach, y: y - reach, width: 2 * reach, height: 2 * reach }).filter((other) => {
      const p = pointAt(other);
      return other >> 1 !== end >> 1 && Math.hypot(p.x - x, p.y - y) <= reach;
    });
  };
  /** Whether the one goes on as the other does where they meet: no corner. */
  const goesOn = (a: End, b: End): boolean => {
    const [out, back] = [a, b].map((end) => {
      const outline = outlineOf(strokes[end >> 1]!.pts);
      return end & 1 ? outline : outline.reverse();
    }) as [Point[], Point[]];
    if (Math.min(lengthAlong(out), lengthAlong(back)) < LOOK) return true;
    const way = wayOut(back);
    return Math.abs(turnOf(wayOut(out), { x: -way.x, y: -way.y })) <= most;
  };

  const parts = new Map<number, Part[]>();
  const partsOf = (stroke: number): Part[] => {
    let list = parts.get(stroke);
    if (list) return list;
    parts.set(stroke, (list = []));
    const drawn = drawnOn(stroke);
    if (!drawn) return list;
    const length = lengthAlong(outlineOf(strokes[stroke]!.pts));
    let at = 0;
    const add = (from: number, to: number, gap: boolean, hidden = false) => {
      if (to - from <= NOTHING) return;
      list!.push({ stroke, from: at, to, gap, hidden, n: list!.length });
      at = to;
    };
    for (const { from, to, hidden } of drawn) {
      add(at, from, true);
      add(from, to, false, hidden);
    }
    add(at, length, true);
    if (list.length > 0) list[list.length - 1]!.to = length;
    return list;
  };
  /** What goes on from a part on one side of it. */
  const beyond = ({ part, side }: Door): Door[] => {
    const next = partsOf(part.stroke)[part.n + (side === 1 ? 1 : -1)];
    if (next) return [{ part: next, side: side === 1 ? 0 : 1 }];
    return meets(2 * part.stroke + side).flatMap((end) => {
      const list = partsOf(end >> 1);
      return list.length === 0 ? [] : [end & 1 ? { part: list[list.length - 1]!, side: 1 as const } : { part: list[0]!, side: 0 as const }];
    });
  };
  const across = ({ part, side }: Door): Door => ({ part, side: side === 1 ? 0 : 1 });
  /** Whether it goes on from the one to the other without a corner. */
  const follows = (a: Door, b: Door) => a.part.stroke === b.part.stroke || goesOn(2 * a.part.stroke + a.side, 2 * b.part.stroke + b.side);

  const gapOf = new Map<Part, Gap>();
  const gapWith = (part: Part): Gap => {
    const found = gapOf.get(part);
    if (found) return found;
    const gap: Gap = { parts: [part], length: 0, doors: [], inLine: false, bent: false, opening: false };
    gapOf.set(part, gap);
    let [ends, straight, crossed] = [0, 0, 0];
    for (const one of gap.parts) {
      gap.length += sizeOf(one);
      for (const side of [0, 1] as const) {
        const next = beyond({ part: one, side });
        const goes = (doors: readonly Door[]) => doors.some((door) => follows({ part: one, side }, door));
        const doors = next.filter(({ part: { gap } }) => !gap);
        gap.doors.push(...doors);
        const seen = doors.filter(({ part: { hidden } }) => !hidden);
        if (seen.length > 0) {
          ends++;
          if (goes(seen)) straight++;
          if (crosses(one.stroke, side === 1 ? one.to : one.from)) crossed++;
        }
        gap.bent ||= next.length > 0 && !goes(next);
        for (const { part: more } of next) {
          if (!more.gap || gapOf.has(more)) continue;
          gapOf.set(more, gap);
          gap.parts.push(more);
        }
      }
    }
    gap.inLine = ends > 1 && straight > 0;
    gap.opening = ends > 1 && crossed === ends;
    return gap;
  };

  const alike = (a: number, b: number) => Math.abs(a - b) <= Math.max(params.dashEven, 0.15 * Math.max(a, b));
  /** The dashes the sheet has with such gaps: the longest. */
  const dashOf = (gap: number) => Math.max(0, ...known.filter((one) => alike(one.gap, gap)).map(({ dash }) => dash));

  /** The gaps that are next to one, along what is drawn, and the shortest way to each. */
  const nextTo = (gap: Gap): Map<Gap, Way> => {
    const far = Math.min(params.markSize, Math.max(LONGEST * gap.length, 4 * dashOf(gap.length)));
    const found = new Map<Gap, Way>();
    const seen = new Set<Part>();
    const on = (door: Door, before: Way | null): Way => ({
      door,
      length: (before?.length ?? 0) + sizeOf(door.part),
      hidden: (before?.hidden ?? 0) + (door.part.hidden ? sizeOf(door.part) : 0),
      before,
    });
    const open: Way[] = gap.doors.map((door) => on(door, null));
    for (let steps = 0; open.length > 0 && steps < STEPS; steps++) {
      const nearest = open.reduce((best, way, n) => (way.length < open[best]!.length ? n : best), 0);
      const way = open.splice(nearest, 1)[0]!;
      if (way.length > far) break;
      // A gap of the dashes may lie under another line; where more is hidden nothing says that there are dashes.
      if (seen.has(way.door.part) || way.hidden > gap.length + params.dashEven) continue;
      seen.add(way.door.part);
      for (const next of beyond(across(way.door))) {
        if (!next.part.gap) open.push(on(next, way));
        else {
          const other = gapWith(next.part);
          if (other !== gap && !found.has(other)) found.set(other, way);
        }
      }
    }
    return found;
  };
  /** Whether what is drawn beyond a gap ends, or comes to a corner, within `far`, and not at a wider gap. */
  const isShort = (door: Door, far: number, gap: number): boolean => {
    let [at, length] = [door, sizeOf(door.part)];
    for (let steps = 0; length <= far && steps < STEPS; steps++) {
      const out = across(at);
      const on = beyond(out).filter((one) => follows(out, one));
      if (on.some(({ part }) => part.gap && sizeOf(part) > gap && !alike(sizeOf(part), gap))) return false;
      const next = on.find(({ part }) => !part.gap);
      if (!next) return true;
      at = next;
      length += sizeOf(next.part);
    }
    return false;
  };

  const gaps = new Set<Gap>();
  for (const stroke of changed) {
    for (const part of partsOf(stroke)) if (part.gap) gaps.add(gapWith(part));
  }
  const ways = new Map<Gap, Map<Gap, Way>>();
  for (const gap of gaps) if (gap.length <= params.dashGap && gap.doors.length > 0) ways.set(gap, nextTo(gap));
  /** The gaps that lead to one another, of those in `among`. */
  const together = (among: ReadonlySet<Gap>): Gap[][] => {
    const root = new Map([...among].map((gap) => [gap, gap] as const));
    const find = (gap: Gap): Gap => {
      let at = gap;
      while (root.get(at) !== at) at = root.get(at)!;
      root.set(gap, at);
      return at;
    };
    for (const gap of among) for (const other of ways.get(gap)!.keys()) if (among.has(other)) root.set(find(other), find(gap));
    const out = new Map<Gap, Gap[]>();
    for (const gap of among) out.set(find(gap), [...(out.get(find(gap)) ?? []), gap]);
    return [...out.values()];
  };

  const out: DashedOutline[] = [];
  for (const row of together(new Set(ways.keys()))) {
    // The length most of them have; one where the line ends may be cut short.
    const whole = row.filter(({ inLine }) => inLine).map(({ length }) => length);
    const count = (length: number) => whole.filter((one) => alike(one, length)).length;
    const length = whole.reduce((best, one) => (count(one) > count(best) || (count(one) === count(best) && one < best) ? one : best), whole[0] ?? 0);
    if (length === 0) continue;
    const dash = dashOf(length);
    for (const group of together(new Set(row.filter((gap) => gap.length < length || alike(gap.length, length))))) {
      const even = group.filter((gap) => gap.inLine && alike(gap.length, length));
      const one = even[0];
      const isDashed =
        even.length >= FEWEST
          ? // A line may cross one of them where it ends.
            even.filter(({ opening }) => opening).length <= even.length / 2
          : dash > 0 && one && !one.bent && !one.opening && one.doors.every((door) => isShort(door, 2 * dash + length + params.positionTolerance, length));
      if (isDashed) out.push(asLines(group, length));
    }
  }
  return out;

  /** The gaps of an outline and what is drawn between them, line by line. */
  function asLines(group: readonly Gap[], length: number): DashedOutline {
    const drawn = new Set<Part>();
    for (const gap of group) {
      for (const { part } of gap.doors) if (sizeOf(part) <= AROUND * length) drawn.add(part);
      for (const [other, way] of ways.get(gap)!) {
        if (!group.includes(other)) continue;
        for (let at: Way | null = way; at; at = at.before) drawn.add(at.door.part);
      }
    }
    const open = group.flatMap(({ parts }) => parts);
    const all = [...open, ...drawn];
    const root = new Map(all.map(({ stroke }) => [stroke, stroke] as const));
    const find = (stroke: number): number => {
      let at = stroke;
      while (root.get(at) !== at) at = root.get(at)!;
      return at;
    };
    for (const stroke of root.keys()) {
      for (const end of [2 * stroke, 2 * stroke + 1]) {
        for (const other of meets(end)) if (root.has(other >> 1) && goesOn(end, other)) root.set(find(other >> 1), find(stroke));
      }
    }
    const lines = new Map<number, { gaps: Stretch[]; drawn: Stretch[] }>();
    const stretchOf = ({ stroke, from, to }: Part): Stretch => ({ stroke, from, to });
    for (const part of open) {
      const line = lines.get(find(part.stroke)) ?? { gaps: [], drawn: [] };
      lines.set(find(part.stroke), line);
      line.gaps.push(stretchOf(part));
    }
    const between: Stretch[] = [];
    for (const part of drawn) (lines.get(find(part.stroke))?.drawn ?? between).push(stretchOf(part));
    return { lines: [...lines.values()], between };
  }
}
