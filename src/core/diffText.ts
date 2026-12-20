import { largestComponent, matchSparse, type Edge } from './assignment';
import { center, distance, intersectionArea, type Point, type Rect } from './geometry';
import type { TextEntity } from './normalize';
import type { TextDiffParams } from './params';

type Pair = [oldIndex: number, newIndex: number];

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
  /** Same content and style, different place: 移動のみ. */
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
 *        carried along by one of the blocks that moved),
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
    const bins = new Map<string, number>();
    for (const i of restOld) {
      const a = older[i]!;
      const twins = newByContent.get(a.text);
      if (!twins || twins.length > MAX_TWINS) continue;
      for (const j of twins) {
        const b = newer[j]!;
        if (!sameStyle(i, b)) continue;
        const way = { i, j, x: b.x - a.x, y: b.y - a.y };
        ways.push(way);
        const key = `${Math.round(way.x / (2 * tol))},${Math.round(way.y / (2 * tol))}`;
        bins.set(key, (bins.get(key) ?? 0) + 1);
      }
    }
    const busiest = [...bins]
      .filter(([, n]) => n >= params.minBlock)
      .sort((p, q) => q[1] - p[1] || (p[0] < q[0] ? -1 : 1))
      .slice(0, MAX_BLOCKS);
    const goneOld = new Set<number>();
    const goneNew = new Set<number>();
    for (const [key] of busiest) {
      const [kx, ky] = key.split(',').map(Number) as [number, number];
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
  const restNewByText = new Map<string, number[]>();
  restNew.forEach((j, col) => {
    const list = restNewByText.get(newer[j]!.text);
    if (list) list.push(col);
    else restNewByText.set(newer[j]!.text, [col]);
  });

  const changeEdges: Edge[] = [];
  const moveEdges: Edge[] = [];
  const places = [{ x: 0, y: 0 }, ...shifts];
  restOld.forEach((i, row) => {
    const a = older[i]!;
    /**
     * What it costs to read b as standing in a's place — where a is in the
     * drawing, where a block that moved would have carried it, or where a
     * was on the sheet; null if b is in none of those places.
     */
    const inPlace = (b: TextEntity): number | null => {
      const middleB = center(b.bbox);
      let cost: number | null = null;
      const tryAt = (box: Rect) => {
        const smaller = Math.min(box.width * box.height, b.bbox.width * b.bbox.height);
        if (smaller <= 0 || intersectionArea(box, b.bbox) / smaller < params.changeOverlap) return;
        const d = distance(center(box), middleB);
        if (cost === null || d < cost) cost = d;
      };
      for (const shift of places) tryAt({ ...a.bbox, x: a.bbox.x + shift.x, y: a.bbox.y + shift.y });
      if (original !== older) tryAt(original[i]!.bbox);
      return cost === null ? null : params.changePenalty + cost;
    };
    // The same content, wherever it is now: moved if it looks the same,
    // changed if it does not (set in another size, or turned).
    for (const col of restNewByText.get(a.text) ?? []) {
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
      if (a.text === b.text) return;
      const angle = Math.abs(a.angle - b.angle);
      if (Math.min(angle, 360 - angle) > params.angleTolerance) return;
      const cost = inPlace(b);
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
    const a = older[i]!;
    const b = newer[j]!;
    (a.text === b.text && sameStyle(i, b) ? moved : changed).push([i, j]);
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
