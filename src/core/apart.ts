import { MIN_BASELINE } from './align';
import { boundsOfPoints, center, containsPoint, distance, unionRect, type Point, type Rect, type Size } from './geometry';
import type { TextEntity } from './normalize';
import type { AlignParams, PipelineParams } from './params';
import { Grid } from './planar';
import { applyRegistration, landing, meanScale, refined, registerRect, strokesIntoNewFrame, textsIntoNewFrame, type Marks, type Registration } from './registration';
import { strokeBounds, type StrokeEntity } from './strokes';

// A sheet is laid on the other one as a whole (see registration). Where it has
// several figures, and each was put in its place anew, no one registration
// fits them all: that of one makes every line of the others a line taken out
// and a line put in. So what does not fit is looked through once more, for
// figures that lie elsewhere, each by a registration of its own. What is
// asked of one is a lot, and nothing less is taken: so many lines, most of
// those that are in its place on either sheet, all to a fraction of a point.
// A figure that is not found is compared as before.

/** What of a sheet is of one figure. */
export interface Part {
  strokes: ReadonlySet<StrokeEntity>;
  texts: ReadonlySet<TextEntity>;
}

/** A figure that lies elsewhere on the new sheet than the sheet does. */
export interface FigureApart {
  /** Old page coordinates → new page coordinates, for this figure. */
  registration: Registration;
  /** By how much its lines are wider (`pen`) and its letters larger: as it was scaled, or not at all. */
  pen: number;
  letters: number;
  /** What of it is the same on both sheets: how many lines, which of the old texts, and the box round all that on either. */
  same: { lines: number; texts: readonly TextEntity[]; old: Rect; new: Rect };
  old: Part;
  new: Part;
}

/** The same, as the areas it takes up on each page: what the viewer needs of it. */
export interface PlacedApart {
  registration: Registration;
  /** In old page coordinates; none lies on another, nor on one of another figure. */
  old: Rect[];
  /** In new page coordinates. */
  new: Rect[];
}

const SAME: Registration = { scaleX: 1, scaleY: 1, dx: 0, dy: 0 };

// Bounds on the work done, whatever the page holds.
const MAX_FIGURES = 12;
/** So many tries that came to nothing, and no more is looked for. */
const MAX_MISSES = 2;
const MAX_CANDIDATES = 600;
const MAX_LABEL_PAIRS = 400;
/** Each candidate is tried on so many line ends; the best few are fitted to more, and one of them is looked at whole. */
const MAX_TRIED = 600;
const MAX_FITTED = 6000;
const BEST = 8;
/** A label that is there more often than this says nothing. */
const MAX_ALIKE = 4;
const NEIGHBOURS = 16;
/** What is this far apart (points) hangs together: a figure is one piece at one of these. */
const GAPS = [2, 6, 14, 30];
const PIECE_CELL = 16;

const endsOf = ({ pts }: StrokeEntity): [Point, Point] => [
  { x: pts[0]!, y: pts[1]! },
  { x: pts[pts.length - 2]!, y: pts[pts.length - 1]! },
];

const boundsOf = (strokes: readonly StrokeEntity[]): Rect => boundsOfPoints(strokes.flatMap(endsOf));

const boxAround = (strokes: Iterable<StrokeEntity>, texts: readonly TextEntity[]): Rect =>
  [...[...strokes].map(strokeBounds), ...texts.map((text) => text.bbox)].reduce(unionRect);

const spot = (p: Point): Rect => ({ x: p.x, y: p.y, width: 0, height: 0 });
const around = (p: Point, reach: number): Rect => ({ x: p.x - reach, y: p.y - reach, width: 2 * reach, height: 2 * reach });

/** At most `most` of them, evenly. */
function someOf<T>(list: readonly T[], most: number): readonly T[] {
  if (list.length <= most) return list;
  const stride = list.length / most;
  return Array.from({ length: most }, (_, i) => list[Math.floor(i * stride)]!);
}

/** The strokes of a page, to find the one an old stroke is under some registration. */
class Landings {
  readonly #ends = new Grid<number>(4);

  constructor(readonly strokes: readonly StrokeEntity[]) {
    strokes.forEach((stroke, j) => {
      for (const end of endsOf(stroke)) this.#ends.insert(spot(end), j);
    });
  }

  /** Which old stroke is which new one: both ends of it in place, and no new one twice. */
  under(older: readonly StrokeEntity[], r: Registration, tolerance: number): Map<StrokeEntity, StrokeEntity> {
    const found = new Map<StrokeEntity, StrokeEntity>();
    const taken = new Set<number>();
    for (const stroke of older) {
      const [a, b] = endsOf(stroke).map((end) => applyRegistration(r, end)) as [Point, Point];
      for (const j of this.#ends.query(around(a, tolerance))) {
        const other = this.strokes[j]!;
        if (taken.has(j) || other.kind !== stroke.kind) continue;
        const [c, d] = endsOf(other);
        const isIt = (distance(a, c) <= tolerance && distance(b, d) <= tolerance) || (distance(a, d) <= tolerance && distance(b, c) <= tolerance);
        if (!isIt) continue;
        taken.add(j);
        found.set(stroke, other);
        break;
      }
    }
    return found;
  }
}

/** The cells of a grid that a line passes through, or that are `reach` beside it; piece by piece, as a slanted one is not all of its box. */
function cellsAlong([a, b]: readonly [Point, Point], reach: number, visit: (cell: number) => void): void {
  const steps = Math.max(1, Math.ceil(distance(a, b) / PIECE_CELL));
  const at = (from: number, to: number, s: number) => from + ((to - from) * s) / steps;
  for (let s = 0; s < steps; s++) {
    const [x0, x1, y0, y1] = [at(a.x, b.x, s), at(a.x, b.x, s + 1), at(a.y, b.y, s), at(a.y, b.y, s + 1)];
    const [left, right] = [Math.floor((Math.min(x0, x1) - reach) / PIECE_CELL), Math.floor((Math.max(x0, x1) + reach) / PIECE_CELL)];
    const [top, bottom] = [Math.floor((Math.min(y0, y1) - reach) / PIECE_CELL), Math.floor((Math.max(y0, y1) + reach) / PIECE_CELL)];
    for (let x = left; x <= right; x++) for (let y = top; y <= bottom; y++) visit((x + 0x2000000) * 0x4000000 + (y + 0x2000000));
  }
}

/**
 * The pieces that hang together, nothing in one further than `gap` from the
 * rest of it, give or take a cell; those of `least` strokes and more. What is
 * in one cell hangs together, so that one stroke stands for all of them there:
 * a sheet whose letters are drawn as lines has a hundred thousand.
 */
function piecesOf(strokes: readonly StrokeEntity[], gap: number, least: number): StrokeEntity[][] {
  const inCell = new Map<number, number>();
  const parent = strokes.map((_, i) => i);
  const find = (i: number): number => {
    while (parent[i] !== i) {
      parent[i] = parent[parent[i]!]!;
      i = parent[i]!;
    }
    return i;
  };
  strokes.forEach((stroke, i) => {
    const ends = endsOf(stroke);
    cellsAlong(ends, gap, (cell) => {
      const other = inCell.get(cell);
      if (other === undefined) return;
      const [p, q] = [find(i), find(other)];
      parent[Math.max(p, q)] = Math.min(p, q);
    });
    cellsAlong(ends, 0, (cell) => {
      if (!inCell.has(cell)) inCell.set(cell, i);
    });
  });
  const pieces = new Map<number, StrokeEntity[]>();
  strokes.forEach((stroke, i) => {
    const piece = pieces.get(find(i));
    if (piece) piece.push(stroke);
    else pieces.set(find(i), [stroke]);
  });
  return [...pieces.values()].filter((piece) => piece.length >= least);
}

/** Where a figure may have gone: from what hangs together on both sheets, and from the labels both have. */
function candidatesFor(older: Marks, newer: Marks, params: AlignParams): Registration[] {
  const out: Registration[] = [];
  const add = (r: Registration) => {
    const [least, most] = [Math.min(r.scaleX, r.scaleY), Math.max(r.scaleX, r.scaleY)];
    if (least >= 1 / params.figureScale && most <= params.figureScale && most - least <= params.registerStretch * least) out.push(r);
  };
  // One piece laid on another, box on box: figures often have no label, or
  // none that is not on the next one, too.
  for (const gap of GAPS) {
    const [from, to] = [older, newer].map(({ strokes }) =>
      piecesOf(strokes, gap, params.figureLines)
        .sort((a, b) => b.length - a.length)
        .slice(0, 24)
        .map((piece) => ({ count: piece.length, box: boundsOf(piece) })),
    ) as [{ count: number; box: Rect }[], { count: number; box: Rect }[]];
    for (const a of from) {
      for (const b of to) {
        if (Math.min(a.count, b.count) < 0.5 * Math.max(a.count, b.count)) continue;
        if (Math.min(a.box.width, a.box.height) < MIN_BASELINE) continue;
        const [scaleX, scaleY] = [b.box.width / a.box.width, b.box.height / a.box.height];
        add({ scaleX, scaleY, dx: b.box.x - a.box.x * scaleX, dy: b.box.y - a.box.y * scaleY });
      }
    }
  }
  // One label on the same one, at the scale of its letters or at none; and
  // two that are near one another, at the scale between them.
  const byText = new Map<string, TextEntity[]>();
  for (const text of newer.texts) byText.set(text.text, [...(byText.get(text.text) ?? []), text]);
  const often = new Map<string, number>();
  for (const { text } of older.texts) often.set(text, (often.get(text) ?? 0) + 1);
  const pairs = older.texts.flatMap((p) => {
    const there = byText.get(p.text) ?? [];
    return there.length > MAX_ALIKE || often.get(p.text)! > MAX_ALIKE ? [] : there.map((q) => ({ p, q, ratio: p.size > 0 && q.size > 0 ? q.size / p.size : 1 }));
  });
  const uniform = (scale: number, { p, q }: { p: Point; q: Point }) => add({ scaleX: scale, scaleY: scale, dx: q.x - p.x * scale, dy: q.y - p.y * scale });
  const some = someOf(pairs, MAX_LABEL_PAIRS);
  for (const pair of some) {
    uniform(1, pair);
    if (pair.ratio !== 1) uniform(pair.ratio, pair);
    const near = some
      .filter(({ p, q }) => p !== pair.p && q !== pair.q && distance(p, pair.p) >= MIN_BASELINE)
      .sort((a, b) => distance(a.p, pair.p) - distance(b.p, pair.p))
      .slice(0, NEIGHBOURS);
    for (const other of near) {
      const scale = distance(other.q, pair.q) / distance(other.p, pair.p);
      const off = { x: other.q.x - pair.q.x - scale * (other.p.x - pair.p.x), y: other.q.y - pair.q.y - scale * (other.p.y - pair.p.y) };
      if (Math.hypot(off.x, off.y) <= 4 * params.inlierTolerance) uniform(scale, pair);
    }
  }
  return [...someOf(out, MAX_CANDIDATES)];
}

/** A registration, and the lines that are the same under it. */
interface Found {
  registration: Registration;
  lines: Map<StrokeEntity, StrokeEntity>;
}

/** The registration under which most of the old strokes are new ones; null if there is nothing to go by. */
function bestOf(older: Marks, newer: Marks, landings: Landings, params: AlignParams): Found | null {
  const candidates = candidatesFor(older, newer, params);
  if (candidates.length === 0) return null;
  const to = new Grid<Point>(2);
  for (const stroke of newer.strokes) for (const end of endsOf(stroke)) to.insert(spot(end), end);
  const from = older.strokes.flatMap(endsOf);
  const tried = someOf(from, MAX_TRIED);
  const near = (r: Registration) => {
    let sum = 0;
    for (const p of tried) {
      const at = applyRegistration(r, p);
      let least = 1;
      for (const q of to.query(around(at, 1))) least = Math.min(least, distance(at, q));
      sum += 1 - least;
    }
    return sum;
  };
  const alike = (a: Registration, b: Registration) =>
    Math.abs(a.dx - b.dx) < 0.3 && Math.abs(a.dy - b.dy) < 0.3 && Math.abs(a.scaleX - b.scaleX) < 1e-3 && Math.abs(a.scaleY - b.scaleY) < 1e-3;
  const first: Registration[] = [];
  for (const { r } of candidates.map((r) => ({ r, by: near(r) })).sort((a, b) => b.by - a.by)) {
    if (first.length === BEST) break;
    if (!first.some((other) => alike(r, other))) first.push(r);
  }
  const some = someOf(from, MAX_FITTED);
  const partner = landing(newer.strokes.flatMap(endsOf), params.registerRadius);
  let best: Found | null = null;
  for (const start of first) {
    const registration = refined(some, partner, start, params);
    const lines = landings.under(older.strokes, registration, params.figureExact);
    if (!best || lines.size > best.lines.size) best = { registration, lines };
  }
  return best;
}

/** How many of the lines are not of those that go one way, level or upright. */
function otherWays(strokes: readonly StrokeEntity[]): number {
  let [level, upright] = [0, 0];
  for (const stroke of strokes) {
    if (stroke.kind !== 'line') continue;
    const [a, b] = endsOf(stroke);
    const [across, down] = [Math.abs(b.x - a.x), Math.abs(b.y - a.y)];
    if (down <= 0.02 * across) level++;
    else if (across <= 0.02 * down) upright++;
  }
  return strokes.length - Math.max(level, upright);
}

/** By how much a size grew: as the figure did, or not at all, whichever is nearer to what is there. */
function grown(pairs: readonly (readonly [was: number, now: number])[], scale: number): number {
  let [scaled, same] = [0, 0];
  for (const [was, now] of pairs) {
    scaled += Math.abs(was * scale - now);
    same += Math.abs(was - now);
  }
  return scaled < same ? scale : 1;
}

/**
 * The figures of a sheet that do not lie as `page` has all of it, nor where
 * they were. The strokes and the texts given are those beside the tables that
 * both sheets have: those are compared wherever they are.
 */
export function figuresApart(older: Marks, newer: Marks, page: Registration, params: Pick<PipelineParams, 'align'>): FigureApart[] {
  const { align } = params;
  let rest = { old: [...older.strokes], new: [...newer.strokes] };
  const without = (lines: ReadonlyMap<StrokeEntity, StrokeEntity>) => {
    const there = new Set(lines.values());
    rest = { old: rest.old.filter((s) => !lines.has(s)), new: rest.new.filter((s) => !there.has(s)) };
  };
  const inPlace = new Map<StrokeEntity, StrokeEntity>();
  for (const r of [page, SAME]) {
    const lines = new Landings(rest.new).under(rest.old, r, align.figureExact);
    for (const [was, now] of lines) inPlace.set(was, now);
    without(lines);
  }

  // The texts that are where they were are of no figure that moved.
  const textsLeft = { old: [...older.texts], new: [...newer.texts] };
  /** The texts that `r` takes to where they are now; `within`: only those in these two areas. */
  const settle = (r: Registration, within?: { old: Rect; new: Rect }): { old: TextEntity; new: TextEntity }[] => {
    const isIn = (side: 'old' | 'new', text: TextEntity) => !within || containsPoint(within[side], center(text.bbox), align.figureReach);
    const at = new Map<string, TextEntity[]>();
    for (const text of textsLeft.new) at.set(text.text, [...(at.get(text.text) ?? []), text]);
    const taken = new Set<TextEntity>();
    const pairs: { old: TextEntity; new: TextEntity }[] = [];
    for (const text of textsLeft.old) {
      if (!isIn('old', text)) continue;
      const there = applyRegistration(r, text);
      const now = at.get(text.text)?.find((one) => !taken.has(one) && isIn('new', one) && distance(there, one) <= 2 * align.inlierTolerance);
      if (!now) continue;
      taken.add(now);
      pairs.push({ old: text, new: now });
    }
    const gone = new Set(pairs.map((pair) => pair.old));
    textsLeft.old = textsLeft.old.filter((text) => !gone.has(text));
    textsLeft.new = textsLeft.new.filter((text) => !taken.has(text));
    return pairs;
  };
  const settled = [page, SAME].flatMap((r) => settle(r));

  const found: (Found & { texts: { old: TextEntity; new: TextEntity }[] })[] = [];
  /**
   * Where a figure went as far as its lines are apart, some of them fall on
   * the next one's place, and seemed to be where they were. Those in its place
   * are looked at once more with the rest of them, and if more lines are the
   * same like that than were, that is how they are.
   */
  const withThoseBack = (r: Registration, lines: Found['lines'], was: Rect, now: Rect) => {
    const within = (box: Rect, stroke: StrokeEntity) => endsOf(stroke).every((end) => containsPoint(box, end, align.figureExact));
    const back = [...inPlace].filter(([a, b]) => within(was, a) && within(now, b));
    if (back.length === 0) return null;
    const all = {
      old: [...rest.old.filter((stroke) => within(was, stroke)), ...back.map(([a]) => a)],
      new: [...rest.new.filter((stroke) => within(now, stroke)), ...back.map(([, b]) => b)],
    };
    const more = new Landings(all.new).under(all.old, r, align.figureExact);
    return more.size > lines.size + back.length ? { back, lines: more } : null;
  };
  for (let misses = 0; misses < MAX_MISSES && found.length < MAX_FIGURES; ) {
    if (Math.min(rest.old.length, rest.new.length) < align.figureLines) break;
    const best = bestOf({ strokes: rest.old, texts: textsLeft.old }, { strokes: rest.new, texts: textsLeft.new }, new Landings(rest.new), align);
    if (!best || best.lines.size < align.figureLines) break;
    const { registration } = best;
    const comesFrom = new Map([...best.lines].map(([a, b]) => [b, a]));
    const before = found.length;
    // Each piece that hangs together is a figure, or none: two of them may have gone the same way.
    for (const piece of piecesOf([...comesFrom.keys()], align.figureGap, align.figureLines)) {
      const own = new Map(piece.map((stroke) => [comesFrom.get(stroke)!, stroke]));
      const [was, now] = [boundsOf([...own.keys()]), boundsOf(piece)];
      const more = withThoseBack(registration, own, was, now);
      const lines = more?.lines ?? own;
      /** How many of the lines that lie in its place on a sheet are the figure's. */
      const share = (strokes: readonly StrokeEntity[], box: Rect) => {
        return lines.size / strokes.filter((stroke) => endsOf(stroke).every((end) => containsPoint(box, end, align.figureExact))).length;
      };
      if (
        Math.max(was.width, was.height) < align.figureSize ||
        otherWays([...lines.keys()]) < align.figureOther ||
        share(older.strokes, was) < align.figureShare ||
        share(newer.strokes, now) < align.figureShare
      ) {
        continue;
      }
      if (more) {
        rest = { old: [...rest.old, ...more.back.map(([a]) => a)], new: [...rest.new, ...more.back.map(([, b]) => b)] };
        for (const [a] of more.back) inPlace.delete(a);
      }
      found.push({ registration, lines, texts: settle(registration, { old: was, new: now }) });
      without(lines);
    }
    if (found.length === before) misses++;
    without(best.lines);
  }
  if (found.length === 0) return [];

  // What is on one sheet only, or changed, is of the figure whose ink is
  // nearest to it.
  const complete = (side: 'old' | 'new', all: Marks): Part[] => {
    const parts = found.map(({ lines, texts }) => ({
      strokes: new Set(side === 'old' ? lines.keys() : lines.values()),
      texts: new Set(texts.map((pair) => pair[side])),
    }));
    const still = side === 'old' ? [...inPlace.keys()] : [...inPlace.values()];
    const others: Marks = { strokes: still, texts: settled.map((pair) => pair[side]) };
    const owners = new Owners(parts, others, null, align);
    const known = { strokes: new Set([...still, ...parts.flatMap((part) => [...part.strokes])]), texts: new Set([...others.texts, ...parts.flatMap((part) => [...part.texts])]) };
    for (const stroke of all.strokes) if (!known.strokes.has(stroke)) parts[owners.at(center(strokeBounds(stroke)))]?.strokes.add(stroke);
    for (const text of all.texts) if (!known.texts.has(text)) parts[owners.at(center(text.bbox))]?.texts.add(text);
    return parts;
  };
  const [was, now] = [complete('old', older), complete('new', newer)];
  return found.map(({ registration, lines, texts }, n) => {
    const scale = meanScale(registration);
    return {
      registration,
      pen: grown([...lines].map(([a, b]) => [a.width, b.width]), scale),
      letters: grown(texts.map((pair) => [pair.old.size, pair.new.size]), scale),
      same: {
        lines: lines.size,
        texts: texts.map((pair) => pair.old),
        old: boxAround(lines.keys(), texts.map((pair) => pair.old)),
        new: boxAround(lines.values(), texts.map((pair) => pair.new)),
      },
      old: was[n]!,
      new: now[n]!,
    };
  });
}

/** Whose each spot of a page is: of the figure with the nearest ink, if that is no other's and near enough. */
class Owners {
  readonly #cell: number;
  readonly #from: Point;
  readonly #across: number;
  readonly #down: number;
  /** The number of the figure, from 1; 0 for what is of none. */
  readonly #owner: Uint8Array;

  constructor(parts: readonly Part[], others: Marks, size: Size | null, params: AlignParams) {
    const cell = (this.#cell = params.figureCell);
    const inkOf = ({ strokes, texts }: { strokes: Iterable<StrokeEntity>; texts: Iterable<TextEntity> }) => [
      ...[...strokes].map((stroke) => ({ stroke, box: strokeBounds(stroke) })),
      ...[...texts].map((text) => ({ stroke: null, box: text.bbox })),
    ];
    const ink = [others, ...parts].map(inkOf);
    const all = size ? { x: 0, y: 0, ...size } : ink.flatMap((list) => list.map(({ box }) => box)).reduce(unionRect);
    this.#from = { x: all.x, y: all.y };
    const across = (this.#across = Math.max(1, Math.ceil(all.width / cell)));
    const down = (this.#down = Math.max(1, Math.ceil(all.height / cell)));
    const owner = (this.#owner = new Uint8Array(across * down));
    const far = new Uint16Array(across * down).fill(0xffff);
    const queue: number[] = [];
    const mark = (box: Rect, who: number) => {
      const [x0, x1] = [box.x, box.x + box.width].map((x) => Math.floor((x - all.x) / cell)) as [number, number];
      const [y0, y1] = [box.y, box.y + box.height].map((y) => Math.floor((y - all.y) / cell)) as [number, number];
      for (let y = Math.max(0, y0); y <= Math.min(down - 1, y1); y++) {
        for (let x = Math.max(0, x0); x <= Math.min(across - 1, x1); x++) {
          const at = y * across + x;
          if (far[at] !== 0) queue.push(at);
          far[at] = 0;
          owner[at] = who;
        }
      }
    };
    // The figures after the rest: where a line of the sheet goes through one, it is the figure's.
    ink.forEach((list, who) => {
      for (const { stroke, box } of list) {
        if (!stroke) {
          mark(box, who);
          continue;
        }
        const [a, b] = endsOf(stroke);
        // A slanted line is not all of its box; a curve is taken for that.
        const steps = stroke.kind === 'line' ? Math.max(1, Math.ceil(distance(a, b) / cell)) : 1;
        if (steps === 1) mark(box, who);
        else for (let s = 0; s <= steps; s++) mark(spot({ x: a.x + ((b.x - a.x) * s) / steps, y: a.y + ((b.y - a.y) * s) / steps }), who);
      }
    });
    for (let head = 0; head < queue.length; head++) {
      const at = queue[head]!;
      const [x, y] = [at % across, Math.floor(at / across)];
      for (let j = Math.max(0, y - 1); j <= Math.min(down - 1, y + 1); j++) {
        for (let i = Math.max(0, x - 1); i <= Math.min(across - 1, x + 1); i++) {
          const next = j * across + i;
          if (far[next]! <= far[at]! + 1) continue;
          far[next] = far[at]! + 1;
          owner[next] = owner[at]!;
          queue.push(next);
        }
      }
    }
    // Paper far from any ink of it is no part of a figure, unless it is in the middle of it.
    const boxes = ink.map((list) => (list.length > 0 ? list.map(({ box }) => box).reduce(unionRect) : null));
    for (let at = 0; at < owner.length; at++) {
      if (owner[at] === 0 || far[at]! * cell <= params.figureReach) continue;
      const box = boxes[owner[at]!]!;
      const [x, y] = [all.x + ((at % across) + 0.5) * cell, all.y + (Math.floor(at / across) + 0.5) * cell];
      if (x < box.x || x > box.x + box.width || y < box.y || y > box.y + box.height) owner[at] = 0;
    }
  }

  /** The index of the figure a point is of; -1 for none. */
  at(p: Point): number {
    const [x, y] = [Math.floor((p.x - this.#from.x) / this.#cell), Math.floor((p.y - this.#from.y) / this.#cell)];
    return x < 0 || y < 0 || x >= this.#across || y >= this.#down ? -1 : this.#owner[y * this.#across + x]! - 1;
  }

  /** The areas of each figure, in as few boxes as rows of the same width make. */
  areas(count: number): Rect[][] {
    const cell = this.#cell;
    const out: Rect[][] = Array.from({ length: count }, () => []);
    let above = new Map<string, Rect>();
    for (let y = 0; y < this.#down; y++) {
      const row = new Map<string, Rect>();
      for (let x = 0; x < this.#across; ) {
        const who = this.#owner[y * this.#across + x]!;
        const from = x;
        while (x < this.#across && this.#owner[y * this.#across + x] === who) x++;
        if (who === 0) continue;
        const key = `${who}|${from}|${x}`;
        let box = above.get(key);
        if (box) box.height += cell;
        else {
          box = { x: this.#from.x + from * cell, y: this.#from.y + y * cell, width: (x - from) * cell, height: cell };
          out[who - 1]!.push(box);
        }
        row.set(key, box);
      }
      above = row;
    }
    return out;
  }
}

/**
 * What each of the figures takes up on a page that has `all` of this on it:
 * every spot is of the figure or of the rest of the sheet, whichever has ink
 * nearer to it.
 */
export function placedAreas(parts: readonly Part[], all: Marks, size: Size, params: AlignParams): Rect[][] {
  const taken = { strokes: new Set(parts.flatMap((part) => [...part.strokes])), texts: new Set(parts.flatMap((part) => [...part.texts])) };
  const others = { strokes: all.strokes.filter((stroke) => !taken.strokes.has(stroke)), texts: all.texts.filter((text) => !taken.texts.has(text)) };
  return new Owners(parts, others, size, params).areas(parts.length);
}

/** By which registration a place on one of the pages was compared: that of the figure it is in, or that of the sheet. */
export function layerAt(page: { registration: Registration; apart?: readonly PlacedApart[] | undefined }, side: 'old' | 'new', box: Rect): Registration {
  const at = center(box);
  const holds = (r: Rect) => at.x >= r.x && at.x < r.x + r.width && at.y >= r.y && at.y < r.y + r.height;
  return page.apart?.find((figure) => figure[side].some(holds))?.registration ?? page.registration;
}

/** The one box became the other as this figure went, and lies in it on both pages. */
export function onBothSides(r: Registration, { old, new: now }: PlacedApart, oldBox: Rect, newBox: Rect, tolerance: number): boolean {
  const [there, holds] = [registerRect(r, oldBox), (areas: readonly Rect[], box: Rect) => areas.some((area) => containsPoint(area, center(box)))];
  return Math.hypot(there.x - newBox.x, there.y - newBox.y) <= tolerance && holds(old, oldBox) && holds(now, newBox);
}

/** A text as one knows it again: they are read more than once (see normalizeTexts), and the same one is another object then. */
const keyOf = ({ text, x, y }: TextEntity) => `${x}|${y}|${text}`;

const touch = (a: Rect, b: Rect) => a.x <= b.x + b.width && b.x <= a.x + a.width && a.y <= b.y + b.height && b.y <= a.y + a.height;

/**
 * What the areas of the figures cut in two, where `putApart` draws it: a line
 * of the sheet that runs through one, a text half in it. The part in the area
 * goes along with the picture of the figure, and is missing where it was. All
 * of it was compared as text and lines; the pictures say nothing new of it.
 */
export function cutByAreas(figures: readonly FigureApart[], placed: readonly PlacedApart[], page: Registration, all: Marks): { rects: Rect[]; strokes: StrokeEntity[] } {
  const out = { rects: [] as Rect[], strokes: [] as StrokeEntity[] };
  figures.forEach(({ registration, old, same }, n) => {
    const areas = placed[n]!.old;
    if (areas.length === 0) return;
    const round = areas.reduce(unionRect);
    const isCut = (box: Rect) => touch(round, box) && areas.some((area) => touch(area, box));
    // Text of its own that is another one now, too: it may have been compared with one beside the figure.
    const still = new Set(same.texts.map(keyOf));
    for (const text of all.texts) if (!still.has(keyOf(text)) && isCut(text.bbox)) out.rects.push(registerRect(registration, text.bbox), registerRect(page, text.bbox));
    const strokes = all.strokes.filter((stroke) => !old.strokes.has(stroke) && isCut(strokeBounds(stroke)));
    out.strokes.push(...strokesIntoNewFrame(strokes, registration), ...strokesIntoNewFrame([...strokes, ...old.strokes], page));
  });
  return out;
}

/** The old page laid on the new one: each figure by its own registration, the rest by that of the sheet. */
export function layersOf(figures: readonly FigureApart[], page: Registration) {
  const ofText = new Map(figures.flatMap((figure) => [...figure.old.texts].map((text) => [keyOf(text), figure] as const)));
  const ofStroke = new Map(figures.flatMap((figure) => [...figure.old.strokes].map((stroke) => [stroke, figure] as const)));
  return {
    texts: (texts: readonly TextEntity[]): TextEntity[] =>
      texts.map((text) => {
        const figure = ofText.get(keyOf(text));
        return textsIntoNewFrame([text], figure?.registration ?? page, figure?.letters)[0]!;
      }),
    strokes: (strokes: readonly StrokeEntity[]): StrokeEntity[] =>
      strokes.map((stroke) => {
        const figure = ofStroke.get(stroke);
        return strokesIntoNewFrame([stroke], figure?.registration ?? page, figure?.pen)[0]!;
      }),
    /** By which registration what lies in a box on the new page came there: that of most of the old lines in it. */
    back: (strokes: readonly StrokeEntity[], placed: readonly StrokeEntity[]): ((box: Rect) => Registration) => {
      if (figures.length === 0) return () => page;
      const grid = new Grid<number>(32);
      placed.forEach((stroke, n) => grid.insert(strokeBounds(stroke), n));
      return (box) => {
        const votes = new Map<Registration, number>();
        for (const n of grid.query(box)) {
          const [a, b] = endsOf(placed[n]!);
          const within = [a, b, center(strokeBounds(placed[n]!))].filter((p) => containsPoint(box, p, 0.5)).length;
          if (within === 0) continue;
          const r = ofStroke.get(strokes[n]!)?.registration ?? page;
          votes.set(r, (votes.get(r) ?? 0) + within);
        }
        return [...votes].sort((a, b) => b[1] - a[1])[0]?.[0] ?? page;
      };
    },
  };
}

/**
 * In a picture of the old page as the sheet lies on the new one: cuts out the
 * figures (`from` 'cut'), or puts them where they are now, out of `from`, a
 * picture of the same size of the old page as they lie. What the sheet has
 * there itself shows through.
 */
export function putApart(
  picture: Uint8Array | Uint8ClampedArray,
  grid: { width: number; height: number; scale: number; x: number; y: number },
  page: Registration,
  figures: readonly PlacedApart[],
  from: Uint8Array | Uint8ClampedArray | 'cut',
): void {
  for (const figure of figures) {
    for (const area of figure.old) {
      const { x0, y0, x1, y1 } = pixelsOf(registerRect(from === 'cut' ? page : figure.registration, area), grid);
      for (let y = y0; y < y1; y++) {
        const [start, end] = [4 * (y * grid.width + x0), 4 * (y * grid.width + x1)];
        if (from === 'cut') picture.fill(255, start, end);
        else for (let at = start; at < end; at++) if (from[at]! < picture[at]!) picture[at] = from[at]!;
      }
    }
  }
}

/** The pixels of an area; areas side by side share none and leave none between them. */
export function pixelsOf(area: Rect, grid: { width: number; height: number; scale: number; x: number; y: number }): { x0: number; y0: number; x1: number; y1: number } {
  const at = (v: number, from: number, most: number) => Math.min(most, Math.max(0, Math.round((v - from) * grid.scale)));
  const [x0, x1] = [at(area.x, grid.x, grid.width), at(area.x + area.width, grid.x, grid.width)];
  const [y0, y1] = [at(area.y, grid.y, grid.height), at(area.y + area.height, grid.y, grid.height)];
  return { x0, y0, x1: Math.max(x0, x1), y1: Math.max(y0, y1) };
}
