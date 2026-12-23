import { largestComponent, matchSparse, type Edge } from './assignment';
import { center, distance, intersectionArea, type Point, type Rect } from './geometry';
import { lettersOf } from './letters';
import type { TextEntity } from './normalize';
import type { TextDiffParams } from './params';

type Pair = [oldIndex: number, newIndex: number];

/** No letter of the one is in the other, and they are not a figure each: 「ダブルナット」 and 「ウ」. */
const isUnlike = (a: string, b: string) =>
  !(/\p{Nd}/u.test(a) && /\p{Nd}/u.test(b)) && ![...a].some((letter) => letter.trim() !== '' && b.includes(letter));

/** What is written beside the digits of a figure: 「φ600」 and 「φ1,100」 are of one kind. Null for what is no figure. */
const kindOf = (text: string) => (/\p{Nd}/u.test(text) ? text.replace(/[\p{Nd}\s.,]+/gu, '') : null);

/** Whether a text is set where another one was, in its place on its line; `box`: that one's. */
function isSetWhere(box: Rect, was: TextEntity, is: TextEntity, reach: number): boolean {
  const quarter = Math.round(was.angle / 90);
  const apart = (a: number, b: number) => Math.abs(a - b) <= reach;
  if (Math.abs(was.angle - 90 * quarter) > 1) return apart(box.x - was.bbox.x + was.x, is.x) && apart(box.y - was.bbox.y + was.y, is.y);
  const now = is.bbox;
  const [along, length, across, height] = quarter % 2 === 0 ? (['x', 'width', 'y', 'height'] as const) : (['y', 'height', 'x', 'width'] as const);
  if (!apart(box[across] + box[height] / 2, now[across] + now[height] / 2)) return false;
  return [0, 0.5, 1].some((share) => apart(box[along] + share * box[length], now[along] + share * now[length]));
}

// Bounds on the search for blocks that moved, whatever the page holds: a
// label with more equals than this is left out of it, and only the busiest
// directions are tried.
const MAX_TWINS = 200;
const MAX_BLOCKS = 16;

export interface TextDiff {
  /** Same content, same place, same style. Not reported. */
  unchanged: Pair[];
  /**
   * Of the unchanged pairs, those that are in the same place on the sheet
   * but not in the drawing: a title block that stayed while the drawing was
   * rescaled around it.
   */
  kept: Pair[];
  /** Same content and style, different place: 移動のみ. Also in its place, but with other spaces between its letters. */
  moved: Pair[];
  /** Different content (or style) in the same place. */
  changed: Pair[];
  removed: number[];
  added: number[];
  /**
   * Null normally. If a group of identical labels was too large to match
   * exactly, moves were limited to this distance (points) so it could be.
   */
  gate: number | null;
}

/**
 * One-to-one diff of the text on two pages. `older` must already be in the
 * new page's coordinates (see align). `original` is the same old text as it
 * was on its own page, when the alignment moved or rescaled it: not everything
 * on a sheet belongs to the drawing, and what stayed put on the sheet (a
 * header, a page number) or kept its size is not a change.
 *
 * The objective is decided in levels, each solved as an optimal assignment
 * (never greedily, never by chaining "close enough" pairs):
 *
 * 1. Unchanged: the most pairs of equal content, equal style and equal
 *    position, at the least total distance — first in the drawing, then,
 *    among what is left, on the sheet.
 * 2. Blocks: labels that all went the same way, each to an equal label, are
 *    a block that moved as one, and are paired with themselves. Without this
 *    a table that lost its first row would read as every row replaced by the
 *    next, since those sit exactly where the old ones were.
 * 3. Among what is left, the least total cost where
 *      - equal content anywhere on the page costs the distance moved, plus
 *        `changePenalty` if the style differs (it is then a change),
 *      - overlapping boxes with different content cost `changePenalty` plus
 *        the distance between their centres (overlapping as they are, or as
 *        carried along by one of the blocks that moved); with nothing in
 *        common, they must be set in the same place,
 *      - so do two figures that took each other's place in a row of
 *        dimensions (see besideEachOther),
 *      - leaving an item unmatched costs the page diagonal, so a pairing is
 *        always preferred to a delete + add when one is allowed.
 */
export function diffText(
  older: readonly TextEntity[],
  newer: readonly TextEntity[],
  pageDiagonal: number,
  params: TextDiffParams,
  original: readonly TextEntity[] = older,
): TextDiff {
  const sameSize = (a: number, b: number) =>
    Math.abs(a - b) <= params.sizeTolerance * Math.max(a, b);
  /** Old item i and b look the same: as drawn, or as rescaled with the drawing. */
  const sameStyle = (i: number, b: TextEntity) => {
    const a = older[i]!;
    const angle = Math.abs(a.angle - b.angle);
    return (
      (sameSize(a.size, b.size) || sameSize(original[i]!.size, b.size)) &&
      Math.min(angle, 360 - angle) <= params.angleTolerance
    );
  };

  const newByText = new Map<string, number[]>();
  newer.forEach((item, j) => {
    const list = newByText.get(item.text);
    if (list) list.push(j);
    else newByText.set(item.text, [j]);
  });

  // ---- Level 1: unchanged ----
  const exact: Edge[] = [];
  older.forEach((a, i) => {
    for (const j of newByText.get(a.text) ?? []) {
      const b = newer[j]!;
      const d = distance(a, b);
      if (d <= params.positionTolerance && sameStyle(i, b)) exact.push({ row: i, col: j, cost: d });
    }
  });
  const level1 = matchSparse(older.length, newer.length, exact, pageDiagonal);
  const unchanged = level1.pairs;
  let restOld = level1.unmatchedRows;
  let restNew = level1.unmatchedCols;

  // ---- …and what stayed where it was on the sheet ----
  const kept: Pair[] = [];
  if (original !== older) {
    const onSheet: Edge[] = [];
    restOld.forEach((i, row) => {
      const a = original[i]!;
      restNew.forEach((j, col) => {
        const b = newer[j]!;
        if (a.text !== b.text) return;
        const d = distance(a, b);
        if (d <= params.positionTolerance && sameStyle(i, b)) onSheet.push({ row, col, cost: d });
      });
    });
    if (onSheet.length > 0) {
      const match = matchSparse(restOld.length, restNew.length, onSheet, pageDiagonal);
      for (const [row, col] of match.pairs) kept.push([restOld[row]!, restNew[col]!]);
      unchanged.push(...kept);
      restOld = match.unmatchedRows.map((row) => restOld[row]!);
      restNew = match.unmatchedCols.map((col) => restNew[col]!);
    }
  }

  // ---- Blocks that moved as one ----
  const moved: Pair[] = [];
  /** Which way the blocks went, the largest first. */
  const shifts: Point[] = [];
  {
    const tol = params.positionTolerance;
    const newByContent = new Map<string, number[]>();
    for (const j of restNew) {
      const list = newByContent.get(newer[j]!.text);
      if (list) list.push(j);
      else newByContent.set(newer[j]!.text, [j]);
    }
    // Every way a label could have gone to an equal one.
    const ways: { i: number; j: number; x: number; y: number }[] = [];
    const bins = new Map<string, { count: number; kx: number; ky: number }>();
    for (const i of restOld) {
      const a = older[i]!;
      const twins = newByContent.get(a.text);
      if (!twins || twins.length > MAX_TWINS) continue;
      for (const j of twins) {
        const b = newer[j]!;
        if (!sameStyle(i, b)) continue;
        const way = { i, j, x: b.x - a.x, y: b.y - a.y };
        ways.push(way);
        const [kx, ky] = [Math.round(way.x / (2 * tol)), Math.round(way.y / (2 * tol))];
        const key = `${kx},${ky}`;
        const bin = bins.get(key);
        if (bin) bin.count++;
        else bins.set(key, { count: 1, kx, ky });
      }
    }
    // Of as many labels each, the one that went the shorter way first: a note
    // that is on the sheet twice is not taken for the other one of the two.
    const busiest = [...bins.values()]
      .filter(({ count }) => count >= params.minBlock)
      .sort((p, q) => q.count - p.count || Math.hypot(p.kx, p.ky) - Math.hypot(q.kx, q.ky) || p.kx - q.kx || p.ky - q.ky)
      .slice(0, MAX_BLOCKS);
    const goneOld = new Set<number>();
    const goneNew = new Set<number>();
    for (const { kx, ky } of busiest) {
      const free = ways.filter(
        (w) =>
          !goneOld.has(w.i) &&
          !goneNew.has(w.j) &&
          Math.round(w.x / (2 * tol)) === kx &&
          Math.round(w.y / (2 * tol)) === ky,
      );
      if (free.length < params.minBlock) continue;
      const middle = (values: number[]) => values.sort((p, q) => p - q)[values.length >> 1]!;
      const shift = { x: middle(free.map((w) => w.x)), y: middle(free.map((w) => w.y)) };
      const block: Pair[] = [];
      const usedOld = new Set<number>();
      const usedNew = new Set<number>();
      for (const w of ways) {
        if (goneOld.has(w.i) || goneNew.has(w.j) || usedOld.has(w.i) || usedNew.has(w.j)) continue;
        if (Math.hypot(w.x - shift.x, w.y - shift.y) > tol) continue;
        usedOld.add(w.i);
        usedNew.add(w.j);
        block.push([w.i, w.j]);
      }
      if (block.length < params.minBlock) continue;
      for (const [i, j] of block) {
        goneOld.add(i);
        goneNew.add(j);
      }
      moved.push(...block);
      shifts.push(shift);
    }
    if (moved.length > 0) {
      restOld = restOld.filter((i) => !goneOld.has(i));
      restNew = restNew.filter((j) => !goneNew.has(j));
    }
  }

  // ---- Level 3: moved / changed / removed / added ----
  const letters = { old: older.map(({ text }) => lettersOf(text)), new: newer.map(({ text }) => lettersOf(text)) };
  const restNewByText = new Map<string, number[]>();
  restNew.forEach((j, col) => {
    const list = restNewByText.get(letters.new[j]!);
    if (list) list.push(col);
    else restNewByText.set(letters.new[j]!, [col]);
  });

  const restOldTexts = new Set(restOld.map((i) => letters.old[i]!));

  const changeEdges: Edge[] = [];
  const moveEdges: Edge[] = [];
  const places = [{ x: 0, y: 0 }, ...shifts];
  const inRow = besideEachOther(older, newer, restOld, restNew, places, params);
  restOld.forEach((i, row) => {
    const a = older[i]!;
    /**
     * What it costs to read b as standing in a's place — where a is in the
     * drawing, where a block that moved would have carried it, or where a
     * was on the sheet; null if b is in none of those places. `elsewhere`:
     * the one or the other is on the other sheet too, so that nothing says it
     * was replaced but that the two lie there.
     */
    const inPlace = (b: TextEntity, elsewhere = false): number | null => {
      const middleB = center(b.bbox);
      const unlike = isUnlike(a.text, b.text);
      if (unlike && elsewhere) return null;
      let cost: number | null = null;
      const tryAt = (box: Rect) => {
        const smaller = Math.min(box.width * box.height, b.bbox.width * b.bbox.height);
        if (smaller <= 0 || intersectionArea(box, b.bbox) / smaller < params.changeOverlap) return;
        if (unlike && !isSetWhere(box, a, b, params.setTolerance * Math.min(a.size, b.size))) return;
        const d = distance(center(box), middleB);
        if (cost === null || d < cost) cost = d;
      };
      for (const shift of places) tryAt({ ...a.bbox, x: a.bbox.x + shift.x, y: a.bbox.y + shift.y });
      if (original !== older) tryAt(original[i]!.bbox);
      return cost === null ? null : params.changePenalty + cost;
    };
    const besides = inRow.get(i);
    // The same content, wherever it is now: moved if it looks the same,
    // changed if it does not (set in another size, or turned).
    for (const col of restNewByText.get(letters.old[i]!) ?? []) {
      const b = newer[restNew[col]!]!;
      if (sameStyle(i, b)) {
        moveEdges.push({ row, col, cost: distance(a, b) });
        continue;
      }
      const cost = inPlace(b);
      if (cost !== null) changeEdges.push({ row, col, cost });
      else moveEdges.push({ row, col, cost: params.changePenalty + distance(a, b) });
    }
    // Other content in its place.
    restNew.forEach((j, col) => {
      const b = newer[j]!;
      if (letters.old[i] === letters.new[j]) return;
      const angle = Math.abs(a.angle - b.angle);
      if (Math.min(angle, 360 - angle) > params.angleTolerance) return;
      const besideIt = besides?.get(j);
      const cost =
        inPlace(b, restNewByText.has(letters.old[i]!) || restOldTexts.has(letters.new[j]!)) ??
        (besideIt !== undefined && sameStyle(i, b) ? params.changePenalty + besideIt : null);
      if (cost !== null) changeEdges.push({ row, col, cost });
    });
  });

  // Identical labels connect all-to-all, so a sheet full of one value could
  // make a single enormous problem. Only then are far moves ruled out, by a
  // distance that is halved until every component can be solved exactly.
  let gate: number | null = null;
  let edges = [...changeEdges, ...moveEdges];
  while (largestComponent(restOld.length, restNew.length, edges) > params.maxComponent) {
    gate = gate === null ? pageDiagonal / 8 : gate / 2;
    if (gate < params.positionTolerance) {
      edges = changeEdges;
      break;
    }
    const limit = gate;
    edges = [...changeEdges, ...moveEdges.filter((e) => e.cost <= limit)];
  }

  const level2 = matchSparse(restOld.length, restNew.length, edges, pageDiagonal);
  const changed: Pair[] = [];
  for (const [row, col] of level2.pairs) {
    const i = restOld[row]!;
    const j = restNew[col]!;
    (letters.old[i] === letters.new[j] && sameStyle(i, newer[j]!) ? moved : changed).push([i, j]);
  }

  return {
    unchanged,
    kept,
    moved,
    changed,
    removed: level2.unmatchedRows.map((row) => restOld[row]!),
    added: level2.unmatchedCols.map((col) => restNew[col]!),
    gate,
  };
}

/**
 * The figures of a row of dimensions stand in the middle between their ticks:
 * once a wall between two of them was moved, there are two others, each a
 * little further along the line. Of the figures that are left over, those side
 * by side on a line — no other text and no wide gap between them, all of one
 * kind — are paired in their order where there are as many old ones as new
 * ones. (Where one became two, nothing says which of them it is.) By old and
 * new index: how far apart they are.
 */
function besideEachOther(
  older: readonly TextEntity[],
  newer: readonly TextEntity[],
  restOld: readonly number[],
  restNew: readonly number[],
  places: readonly Point[],
  params: TextDiffParams,
): Map<number, Map<number, number>> {
  interface Entry {
    from: number;
    to: number;
    across: number;
    size: number;
    kind: string | null;
    /** Index of a figure that is left over; null for any other text of the new page. */
    old: number | null;
    new: number | null;
  }
  const pairs = new Map<number, Map<number, number>>();
  const figures = { old: restOld.filter((i) => kindOf(older[i]!.text) !== null), new: restNew.filter((j) => kindOf(newer[j]!.text) !== null) };
  if (figures.old.length === 0 || figures.new.length === 0) return pairs;
  const left = new Set(figures.new);

  for (const quarter of [0, 1, 2, -1]) {
    const isTurned = ({ angle }: TextEntity) => Math.abs(((angle - 90 * quarter + 540) % 360) - 180) <= 1;
    const [along, length, side, height] = quarter % 2 === 0 ? (['x', 'width', 'y', 'height'] as const) : (['y', 'height', 'x', 'width'] as const);
    const entry = ({ text, bbox, size }: TextEntity, at: Point, index: Pick<Entry, 'old' | 'new'>): Entry => {
      const from = bbox[along] + at[along];
      return { from, to: from + bbox[length], across: bbox[side] + at[side] + bbox[height] / 2, size, kind: kindOf(text), ...index };
    };
    const none = { x: 0, y: 0 };
    const now = newer.flatMap((b, j) => (isTurned(b) ? [entry(b, none, { old: null, new: left.has(j) ? j : null })] : []));
    if (!now.some((e) => e.new !== null)) continue;
    const turned = figures.old.filter((i) => isTurned(older[i]!));
    for (const place of places) {
      const all = [...now, ...turned.map((i) => entry(older[i]!, place, { old: i, new: null }))].sort((p, q) => p.across - q.across);
      all.forEach((start, k) => {
        if (start.old === null) return;
        const reach = params.setTolerance * start.size;
        let [first, last] = [k, k];
        while (first > 0 && start.across - all[first - 1]!.across <= reach) first--;
        while (last + 1 < all.length && all[last + 1]!.across - start.across <= reach) last++;
        const line = all.slice(first, last + 1).sort((p, q) => p.from + p.to - q.from - q.to);
        const isNext = (one: Entry | undefined, gap: (one: Entry) => number) =>
          one !== undefined && (one.old !== null || one.new !== null) && one.kind === start.kind && gap(one) <= params.rowGap * start.size;
        let [from, to] = [line.indexOf(start), line.indexOf(start)];
        while (isNext(line[from - 1], (one) => line[from]!.from - one.to)) from--;
        while (isNext(line[to + 1], (one) => one.from - line[to]!.to)) to++;
        const run = line.slice(from, to + 1);
        const [was, is] = [run.filter((one) => one.old !== null), run.filter((one) => one.new !== null)];
        if (was.length !== is.length) return;
        const b = is[was.indexOf(start)]!;
        const apart = Math.abs(start.from + start.to - b.from - b.to) / 2;
        if (Math.max(start.from, b.from) - Math.min(start.to, b.to) > params.rowGap * start.size) return;
        const known = pairs.get(start.old) ?? new Map<number, number>();
        known.set(b.new!, Math.min(apart, known.get(b.new!) ?? Infinity));
        pairs.set(start.old, known);
      });
    }
  }
  return pairs;
}
