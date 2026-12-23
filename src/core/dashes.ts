import type { StrokeParams } from './params';

// A dashed line drawn dash by dash. CAD printed through a printer driver gives
// no dash pattern: every dash is a line of its own. Taken one by one they say
// nothing: a grid line across a sheet is two hundred of them, and the same
// line put out again with longer dashes is two hundred others. So dashes that
// lie along one line, evenly apart, are read as the one line they draw.

/** A straight piece of a drawing, from its lesser end. */
export interface Piece {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  length: number;
}

export interface DashedLine {
  /** From the first dash to the last. */
  line: Piece;
  /** Where each dash begins and ends, in points from the start of the line; in order. */
  dashes: number[];
  /** How much of it is drawn over itself (points). */
  over: number;
}

/** One end of a piece: 0 the first, 1 the other. */
type End = 0 | 1;

/** What may come next after an end of a piece. */
interface Link {
  /** The piece, and the end of it that is near. */
  to: number;
  end: End;
  gap: number;
  /** How far the two near ends lie off the line through the far ones. */
  off: number;
  /** On how many of its two sides the same gap comes again: 0 to 2. */
  even: number;
}

const CELL = 1;
/** Of what begins past an end of a piece, no more than this many are looked at: the nearest. */
const NEAREST = 8;
/** Dashes no longer than this many times their gap: past it, it is a line and another line. */
const LONGEST = 40;
/** The same gap: where it is a small one, as nearly as a small one can be told from another. */
const evenly = (a: number, b: number, params: StrokeParams) => Math.abs(a - b) <= Math.min(params.dashEven, 0.35 * Math.max(a, b));
/** The same length. */
const alike = (a: number, b: number, params: StrokeParams) => Math.abs(a - b) <= Math.max(params.dashEven, 0.05 * Math.max(a, b));
/** Whether dashes this long can be this far apart: only the dots of a dotted line are further apart than they are long. */
export const gapSuits = (gap: number, dash: number) => gap <= 1.5 * dash + 1.5;

const xOf = (piece: Piece, end: End) => (end === 0 ? piece.x0 : piece.x1);
const yOf = (piece: Piece, end: End) => (end === 0 ? piece.y0 : piece.y1);

/**
 * Which of the pieces, all of one colour and width, are dashes, and of which
 * lines. Dashes of one line follow one another along it with even gaps, and
 * are all of one length, or of two (a chain line); only the first and the
 * last may be of another. What lies along them and is none of them (a wall
 * drawn over a grid line) stays what it is, as do two dashed lines over one
 * another. The rules of a table cut where others cross them are no dashes:
 * `drawnOver` says of a gap (its two ends) whether other lines fill it.
 */
export function dashedLines(
  given: readonly Piece[],
  params: StrokeParams,
  drawnOver: (x0: number, y0: number, x1: number, y1: number) => boolean = () => false,
): { dashed: DashedLine[]; rest: Piece[] } {
  if (given.length < 3) return { dashed: [], rest: [...given] };
  const { twinOf, pieces } = twins(given, params);
  /** How much of a dash is drawn more than once. */
  const over = pieces.map((piece) => -piece.length);
  given.forEach((piece, i) => (over[twinOf[i]!]! += piece.length));

  // Every end of every piece, by where it is.
  const cells = new Map<number, number[]>();
  const cellOf = (x: number, y: number) => (Math.floor(x / CELL) + 0x2000000) * 0x4000000 + (Math.floor(y / CELL) + 0x2000000);
  pieces.forEach((piece, i) => {
    if (twinOf[i] !== i || piece.length < params.dashLength) return;
    for (const end of [0, 1] as const) {
      const key = cellOf(xOf(piece, end), yOf(piece, end));
      const list = cells.get(key);
      if (list) list.push(2 * i + end);
      else cells.set(key, [2 * i + end]);
    }
  });

  /** The pieces that go on past an end of a piece along the same line. */
  const past = (i: number, end: End): Link[] => {
    const piece = pieces[i]!;
    const [px, py] = [xOf(piece, end), yOf(piece, end)];
    const [ax, ay] = [xOf(piece, end === 0 ? 1 : 0), yOf(piece, end === 0 ? 1 : 0)];
    const [ux, uy] = [(px - ax) / piece.length, (py - ay) / piece.length];
    // A dash is short, its ends are on the dots of a printer: how well it
    // tells where the line goes depends on how long it is.
    const reach = Math.min(params.dashGap, 2 * piece.length + 2.5);
    const links: Link[] = [];
    const seen = new Set<number>();
    const steps = Math.ceil(reach / CELL);
    for (let step = 0; step <= steps; step++) {
      const s = (reach * step) / steps;
      const [cx, cy] = [px + ux * s, py + uy * s];
      const wide = params.dashStraight * (1 + s / piece.length) + CELL / 2;
      for (let gx = Math.floor((cx - wide) / CELL); gx <= Math.floor((cx + wide) / CELL); gx++) {
        for (let gy = Math.floor((cy - wide) / CELL); gy <= Math.floor((cy + wide) / CELL); gy++) {
          const key = (gx + 0x2000000) * 0x4000000 + (gy + 0x2000000);
          if (seen.has(key)) continue;
          seen.add(key);
          for (const id of cells.get(key) ?? []) {
            const to = id >> 1;
            const near = (id & 1) as End;
            if (to === i) continue;
            const other = pieces[to]!;
            const [qx, qy] = [xOf(other, near), yOf(other, near)];
            const [bx, by] = [xOf(other, near === 0 ? 1 : 0), yOf(other, near === 0 ? 1 : 0)];
            const span = Math.hypot(bx - ax, by - ay);
            if (span <= piece.length) continue;
            const [vx, vy] = [(bx - ax) / span, (by - ay) / span];
            const [from, on] = [(px - ax) * vx + (py - ay) * vy, (qx - ax) * vx + (qy - ay) * vy];
            const gap = on - from;
            // One after the other: a, p, then q, b.
            if (gap <= params.joinTolerance || gap > reach || from <= 0 || on >= span) continue;
            const off = Math.max(Math.abs((px - ax) * vy - (py - ay) * vx), Math.abs((qx - ax) * vy - (qy - ay) * vx));
            if (off <= params.dashStraight) links.push({ to, end: near, gap, off, even: 0 });
          }
        }
      }
    }
    return links.sort((a, b) => a.gap - b.gap).slice(0, NEAREST);
  };
  const links = pieces.map((piece, i): [Link[], Link[]] =>
    twinOf[i] === i && piece.length >= params.dashLength ? [past(i, 0), past(i, 1)] : [[], []],
  );
  /** Of what goes on past an end, not what comes only after others with the gap of the first: the dash after the next. */
  const direct = (list: Link[]): Link[] => {
    if (list.length < 2) return list;
    const after = new Set<number>();
    for (const first of list) {
      let at: Link | undefined = after.has(first.to) ? undefined : first;
      for (let steps = 0; at && steps < list.length; steps++) {
        at = links[at.to]![at.end === 0 ? 1 : 0].find((link) => evenly(link.gap, first.gap, params));
        if (at) after.add(at.to);
      }
    }
    return list.filter((link) => !after.has(link.to));
  };
  const nextTo = links.map(([before, after]): [Link[], Link[]] => [direct(before), direct(after)]);

  // The dash after a dash is the one with the same gap before or after it:
  // not whatever else begins there.
  const again = (i: number, end: End, gap: number) => nextTo[i]![end].some((link) => evenly(link.gap, gap, params));
  const next = nextTo.map(([before, after], i): [Link | null, Link | null] => {
    const best = (list: Link[], end: End): Link | null => {
      let found: Link | null = null;
      for (const link of list) {
        link.even = Number(again(i, end === 0 ? 1 : 0, link.gap)) + Number(again(link.to, link.end === 0 ? 1 : 0, link.gap));
        if (link.even === 0) continue;
        if (!found) {
          found = link;
          continue;
        }
        const like = (one: Link) => Number(alike(pieces[one.to]!.length, pieces[i]!.length, params));
        const nearer = evenly(link.gap, found.gap, params) ? found.off - link.off : found.gap - link.gap;
        if ((link.even - found.even || like(link) - like(found) || nearer) > 0) found = link;
      }
      return found;
    };
    return [best(before, 0), best(after, 1)];
  });
  /** The piece that follows, if each is what the other goes on with. */
  const follows = (i: number, end: End): Link | null => {
    const link = next[i]![end];
    const back = link && next[link.to]![link.end];
    return back && back.to === i && back.end === end ? link : null;
  };

  const used = new Set<number>();
  const dashed: DashedLine[] = [];
  const visited = new Set<number>();
  for (let start = 0; start < pieces.length; start++) {
    if (visited.has(start) || (!next[start]![0] && !next[start]![1])) continue;
    // Back to one end of the row, then along it to the other.
    let i = start;
    let out: End = 0;
    const passed = new Set([start]);
    for (let link = follows(i, out); link && !passed.has(link.to); link = follows(i, out)) {
      i = link.to;
      out = link.end === 0 ? 1 : 0;
      passed.add(i);
    }
    const line: { piece: number; end: End }[] = [{ piece: i, end: out }];
    const gaps: number[] = [];
    visited.add(i);
    let on: End = out === 0 ? 1 : 0;
    for (let link = follows(i, on); link && !visited.has(link.to); link = follows(i, on)) {
      gaps.push(link.gap);
      i = link.to;
      visited.add(i);
      line.push({ piece: i, end: link.end });
      on = link.end === 0 ? 1 : 0;
    }
    for (const run of evenRuns(line.map(({ piece }) => pieces[piece]!.length), gaps, params)) {
      const row = line.slice(run[0], run[1]);
      const found = lineThrough(row.map(({ piece, end }) => ({ piece: pieces[piece]!, end })), params);
      if (!found || cut(found, drawnOver)) continue;
      dashed.push({ ...found, over: row.reduce((sum, { piece }) => sum + over[piece]!, 0) });
      for (const { piece } of row) used.add(piece);
    }
  }
  return { dashed, rest: given.filter((_, i) => !used.has(twinOf[i]!)) };
}

/**
 * A dash drawn twice is one dash, though the one goes a little further than
 * the other: the outline of two rooms has the wall between them twice, dashed
 * from either end. For each piece the first of those it is one with, and that
 * one as long as they are together.
 */
function twins(given: readonly Piece[], params: StrokeParams): { twinOf: number[]; pieces: Piece[] } {
  const pieces = [...given];
  const starts = new Map<number, number[]>();
  const cellOf = (gx: number, gy: number) => (gx + 0x2000000) * 0x4000000 + (gy + 0x2000000);
  const twinOf = given.map((piece, i) => {
    const { x0, y0, x1, y1, length } = piece;
    const [ux, uy] = [(x1 - x0) / length, (y1 - y0) / length];
    const [gx, gy] = [Math.floor(x0 / CELL), Math.floor(y0 / CELL)];
    for (let cx = gx - 1; cx <= gx + 1; cx++) {
      for (let cy = gy - 1; cy <= gy + 1; cy++) {
        for (const n of starts.get(cellOf(cx, cy)) ?? []) {
          const other = given[n]!;
          const along = (x: number, y: number) => (x - x0) * ux + (y - y0) * uy;
          const off = (x: number, y: number) => Math.abs((x - x0) * uy - (y - y0) * ux);
          const [from, to] = [along(other.x0, other.y0), along(other.x1, other.y1)];
          if (Math.abs(from) > params.dashEven || Math.abs(to - length) > params.dashEven) continue;
          if (Math.max(off(other.x0, other.y0), off(other.x1, other.y1)) > params.lineTolerance) continue;
          const whole = pieces[n]!;
          const [a, b] = [along(whole.x0, whole.y0) <= 0 ? whole : piece, along(whole.x1, whole.y1) >= length ? whole : piece];
          pieces[n] = { x0: a.x0, y0: a.y0, x1: b.x1, y1: b.y1, length: Math.hypot(b.x1 - a.x0, b.y1 - a.y0) };
          return n;
        }
      }
    }
    const key = cellOf(gx, gy);
    const list = starts.get(key);
    if (list) list.push(i);
    else starts.set(key, [i]);
    return i;
  });
  return { twinOf, pieces };
}

/**
 * The stretches of a row of pieces (how long each is, and the gaps between
 * them) that are dashes of one line: [from, to) each.
 */
function evenRuns(lengths: readonly number[], gaps: readonly number[], params: StrokeParams): [number, number][] {
  const out: [number, number][] = [];
  const take = (from: number, to: number) => {
    if (to - from < 3) return;
    const inside = gaps.slice(from, to - 1);
    const gap = [...inside].sort((a, b) => a - b)[inside.length >> 1]!;
    // Where the gap is another, one line ends and the next begins.
    const uneven = inside.findIndex((one) => !evenly(one, gap, params));
    if (uneven >= 0) {
      take(from, from + uneven + 1);
      take(from + uneven + 1, to);
      return;
    }
    // The dash: the longest length that comes more than once.
    const sorted = lengths.slice(from, to).sort((a, b) => b - a);
    const dash = sorted.find((one, k) => k + 1 < sorted.length && alike(one, sorted[k + 1]!, params));
    if (dash === undefined || dash > LONGEST * gap || !gapSuits(gap, dash)) return;
    // At an end of the line two may be drawn as one; what is longer is a line that lies there.
    const long = lengths.slice(from, to).findIndex((one) => one > 2 * dash + gap + params.dashEven);
    if (long >= 0) {
      take(from, from + long);
      take(from + long + 1, to);
      return;
    }
    // All of one length or two, but for the first and the last.
    const kinds: number[] = [];
    for (const one of lengths.slice(from + 1, to - 1)) if (!kinds.some((kind) => alike(kind, one, params))) kinds.push(one);
    if (kinds.length <= 2) out.push([from, to]);
  };
  take(0, lengths.length);
  return out;
}

/** Whether most gaps of it are none. */
function cut({ line, dashes }: Omit<DashedLine, 'over'>, drawnOver: (x0: number, y0: number, x1: number, y1: number) => boolean): boolean {
  const [ux, uy] = [(line.x1 - line.x0) / line.length, (line.y1 - line.y0) / line.length];
  let filled = 0;
  for (let k = 1; k + 1 < dashes.length; k += 2) {
    const [from, to] = [dashes[k]!, dashes[k + 1]!];
    if (drawnOver(line.x0 + ux * from, line.y0 + uy * from, line.x0 + ux * to, line.y0 + uy * to)) filled++;
  }
  return filled * 2 > dashes.length / 2 - 1;
}

/** The line through a row of dashes, each with the end that comes first; null if they bend. */
function lineThrough(row: readonly { piece: Piece; end: End }[], params: StrokeParams): Omit<DashedLine, 'over'> | null {
  const ends = row.flatMap(({ piece, end }) => {
    const other = end === 0 ? 1 : 0;
    return [
      { x: xOf(piece, end), y: yOf(piece, end) },
      { x: xOf(piece, other), y: yOf(piece, other) },
    ];
  });
  const [a, b] = [ends[0]!, ends[ends.length - 1]!];
  // From the lesser end, as every line.
  if (a.x > b.x || (a.x === b.x && a.y > b.y)) ends.reverse();
  const [from, to] = [ends[0]!, ends[ends.length - 1]!];
  const length = Math.hypot(to.x - from.x, to.y - from.y);
  const [ux, uy] = [(to.x - from.x) / length, (to.y - from.y) / length];
  if (ends.some(({ x, y }) => Math.abs((x - from.x) * uy - (y - from.y) * ux) > params.dashStraight)) return null;
  const dashes = ends.map(({ x, y }) => Math.min(length, Math.max(0, (x - from.x) * ux + (y - from.y) * uy)));
  return { line: { x0: from.x, y0: from.y, x1: to.x, y1: to.y, length }, dashes };
}
