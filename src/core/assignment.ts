// One-to-one optimal matching. No greedy choices and no "near enough, so the
// same" chaining: the result is a minimum-total-cost assignment, checked in
// the tests against exhaustive search.

/**
 * Minimum-cost perfect matching on a square cost matrix (Hungarian algorithm
 * with potentials, O(n³)). Returns, for each row, the column assigned to it.
 * All costs must be finite.
 *
 * matchSparse no longer uses it: a dense matrix of thousands of rows takes
 * seconds. The tests check matchSparse against it on problems too big for
 * exhaustive search.
 */
export function solveAssignment(cost: readonly (readonly number[])[]): number[] {
  const n = cost.length;
  // 1-based arrays; index 0 is the virtual start column.
  const u = new Float64Array(n + 1);
  const v = new Float64Array(n + 1);
  const rowOfCol = new Int32Array(n + 1);
  const way = new Int32Array(n + 1);

  for (let row = 1; row <= n; row++) {
    rowOfCol[0] = row;
    let col0 = 0;
    const minv = new Float64Array(n + 1).fill(Infinity);
    const used = new Uint8Array(n + 1);
    do {
      used[col0] = 1;
      const row0 = rowOfCol[col0]!;
      const costRow = cost[row0 - 1]!;
      let delta = Infinity;
      let col1 = 0;
      for (let col = 1; col <= n; col++) {
        if (used[col]) continue;
        const reduced = costRow[col - 1]! - u[row0]! - v[col]!;
        if (reduced < minv[col]!) {
          minv[col] = reduced;
          way[col] = col0;
        }
        if (minv[col]! < delta) {
          delta = minv[col]!;
          col1 = col;
        }
      }
      for (let col = 0; col <= n; col++) {
        if (used[col]) {
          u[rowOfCol[col]!]! += delta;
          v[col]! -= delta;
        } else {
          minv[col]! -= delta;
        }
      }
      col0 = col1;
    } while (rowOfCol[col0] !== 0);
    do {
      const col1 = way[col0]!;
      rowOfCol[col0] = rowOfCol[col1]!;
      col0 = col1;
    } while (col0 !== 0);
  }

  const colOfRow = new Array<number>(n);
  for (let col = 1; col <= n; col++) colOfRow[rowOfCol[col]! - 1] = col - 1;
  return colOfRow;
}

export interface Edge {
  row: number;
  col: number;
  cost: number;
}

export interface SparseMatch {
  /** [row, col], sorted by row. */
  pairs: [number, number][];
  unmatchedRows: number[];
  unmatchedCols: number[];
  /** Rows + columns in the biggest connected component that was solved. */
  largestComponent: number;
}

/** Union-find over rows (0..rows-1) and columns (rows..rows+cols-1). */
function components(rows: number, cols: number, edges: readonly Edge[]) {
  const parent = new Int32Array(rows + cols);
  for (let i = 0; i < parent.length; i++) parent[i] = i;
  const find = (i: number): number => {
    while (parent[i] !== i) {
      parent[i] = parent[parent[i]!]!;
      i = parent[i]!;
    }
    return i;
  };
  for (const e of edges) {
    const a = find(e.row);
    const b = find(rows + e.col);
    if (a !== b) parent[Math.max(a, b)] = Math.min(a, b);
  }
  return find;
}

/** Rows + columns in the biggest connected component of the candidate graph. */
export function largestComponent(rows: number, cols: number, edges: readonly Edge[]): number {
  const find = components(rows, cols, edges);
  const sizes = new Map<number, number>();
  let largest = 0;
  const seen = new Uint8Array(rows + cols);
  for (const e of edges) {
    for (const node of [e.row, rows + e.col]) {
      if (seen[node]) continue;
      seen[node] = 1;
      const root = find(node);
      const size = (sizes.get(root) ?? 0) + 1;
      sizes.set(root, size);
      largest = Math.max(largest, size);
    }
  }
  return largest;
}

/**
 * Minimum-cost one-to-one matching where only the listed pairs may be matched
 * and any item may stay unmatched for `unmatchedCost`. Minimises
 *   Σ cost(matched pairs) + unmatchedCost × (number of unmatched items).
 *
 * The candidate graph is split into connected components, and each one is
 * solved exactly. Splitting loses nothing: there are no edges between
 * components, so no matching could ever cross them.
 */
export function matchSparse(
  rows: number,
  cols: number,
  edges: readonly Edge[],
  unmatchedCost: number,
): SparseMatch {
  const find = components(rows, cols, edges);

  const groups = new Map<number, Edge[]>();
  for (const e of edges) {
    const root = find(e.row);
    let list = groups.get(root);
    if (!list) groups.set(root, (list = []));
    list.push(e);
  }

  const matchedRow = new Uint8Array(rows);
  const matchedCol = new Uint8Array(cols);
  const pairs: [number, number][] = [];
  let largestComponent = 0;

  for (const group of groups.values()) {
    const rowIds = [...new Set(group.map((e) => e.row))].sort((a, b) => a - b);
    const colIds = [...new Set(group.map((e) => e.col))].sort((a, b) => a - b);
    const n = rowIds.length;
    const m = colIds.length;
    largestComponent = Math.max(largestComponent, n + m);
    const rowAt = new Map(rowIds.map((id, i) => [id, i]));
    const colAt = new Map(colIds.map((id, i) => [id, i]));
    const local = group.map((e) => ({ row: rowAt.get(e.row)!, col: colAt.get(e.col)!, cost: e.cost }));

    for (const [i, j] of solveComponent(n, m, local, unmatchedCost)) {
      pairs.push([rowIds[i]!, colIds[j]!]);
      matchedRow[rowIds[i]!] = 1;
      matchedCol[colIds[j]!] = 1;
    }
  }

  pairs.sort((a, b) => a[0] - b[0]);
  const unmatchedRows: number[] = [];
  const unmatchedCols: number[] = [];
  for (let i = 0; i < rows; i++) if (!matchedRow[i]) unmatchedRows.push(i);
  for (let j = 0; j < cols; j++) if (!matchedCol[j]) unmatchedCols.push(j);
  return { pairs, unmatchedRows, unmatchedCols, largestComponent };
}

/**
 * One component of matchSparse (rows 0..n-1, columns 0..m-1), solved exactly.
 * Returns the matched [row, column] pairs.
 *
 * It is solved as a square problem of n + m rows and columns: real row i may
 * take real column j (the cost of their pair) or its own "unmatched" column
 * m + i; real column j may be taken by its own "unmatched" row n + j; and the
 * unmatched row of j may take the unmatched column of i for nothing wherever
 * i and j are a candidate pair. A matching of real rows and columns leaves the
 * stand-ins of exactly the matched ones, and its own pairs show how to put
 * them together, so every one-to-one matching is an assignment here at its
 * cost, and every assignment here is one at its cost. Only these cells exist,
 * so the problem is as sparse as the candidate pairs, and thousands of items
 * in one component take milliseconds instead of a dense (n+m)² matrix.
 *
 * Shortest augmenting paths: the rows are added one at a time, each along the
 * cheapest path to a free column, found by Dijkstra on costs reduced by
 * potentials, as in the Hungarian method.
 */
function solveComponent(n: number, m: number, edges: readonly Edge[], unmatchedCost: number): [number, number][] {
  // Duplicate pairs: keep the cheaper one. A pair dearer than leaving both
  // unmatched is as good as absent. In a fixed order (by row, then column),
  // so that among equally cheap matchings the one chosen does not depend on
  // the order the edges came in.
  const forbidden = 2 * unmatchedCost + 1;
  const cheapest = new Map<number, number>();
  for (const e of edges) {
    if (!(e.cost < forbidden)) continue;
    const key = e.row * m + e.col;
    const known = cheapest.get(key);
    if (known === undefined || e.cost < known) cheapest.set(key, e.cost);
  }
  const keys = [...cheapest.keys()].sort((a, b) => a - b);

  // The cells of row r are start[r] .. start[r + 1] - 1 of column and price.
  const size = n + m;
  const count = new Int32Array(size).fill(1); // every row has its unmatched cell
  for (const key of keys) {
    const i = Math.floor(key / m);
    count[i]! += 1;
    count[n + key - i * m]! += 1;
  }
  const start = new Int32Array(size + 1);
  for (let r = 0; r < size; r++) start[r + 1] = start[r]! + count[r]!;
  const column = new Int32Array(start[size]!);
  const price = new Float64Array(start[size]!);
  const fill = start.slice(0, size);
  const put = (row: number, col: number, cost: number) => {
    const k = fill[row]!;
    fill[row] = k + 1;
    column[k] = col;
    price[k] = cost;
  };
  for (const key of keys) {
    const i = Math.floor(key / m);
    const j = key - i * m;
    put(i, j, cheapest.get(key)!);
    put(n + j, m + i, 0);
  }
  for (let i = 0; i < n; i++) put(i, m + i, unmatchedCost);
  for (let j = 0; j < m; j++) put(n + j, j, unmatchedCost);

  // Reduced costs price - u[row] - v[column] stay ≥ 0, and are 0 on every
  // matched cell.
  const u = new Float64Array(size);
  const v = new Float64Array(size);
  for (let r = 0; r < size; r++) {
    let low = Infinity;
    for (let k = start[r]!; k < start[r + 1]!; k++) low = Math.min(low, price[k]!);
    u[r] = low;
  }

  const rowOf = new Int32Array(size).fill(-1); // the row a column is matched to
  const colOf = new Int32Array(size).fill(-1); // the column a row is matched to
  const dist = new Float64Array(size).fill(Infinity);
  const via = new Int32Array(size); // the row a column was reached from
  const settled = new Uint8Array(size);
  const reached: number[] = [];
  const done: number[] = [];

  // A binary heap of columns by distance; stale entries are skipped.
  const heapKey = new Float64Array(column.length + 1);
  const heapCol = new Int32Array(column.length + 1);
  let heapSize = 0;
  const push = (key: number, col: number) => {
    let at = heapSize++;
    while (at > 0) {
      const up = (at - 1) >> 1;
      if (heapKey[up]! <= key) break;
      heapKey[at] = heapKey[up]!;
      heapCol[at] = heapCol[up]!;
      at = up;
    }
    heapKey[at] = key;
    heapCol[at] = col;
  };
  const pop = (): number => {
    const top = heapCol[0]!;
    heapSize--;
    const key = heapKey[heapSize]!;
    const col = heapCol[heapSize]!;
    let at = 0;
    for (;;) {
      let child = 2 * at + 1;
      if (child >= heapSize) break;
      if (child + 1 < heapSize && heapKey[child + 1]! < heapKey[child]!) child++;
      if (heapKey[child]! >= key) break;
      heapKey[at] = heapKey[child]!;
      heapCol[at] = heapCol[child]!;
      at = child;
    }
    heapKey[at] = key;
    heapCol[at] = col;
    return top;
  };
  const relax = (row: number, base: number) => {
    const ur = u[row]!;
    for (let k = start[row]!; k < start[row + 1]!; k++) {
      const col = column[k]!;
      if (settled[col]) continue;
      const d = base + price[k]! - ur - v[col]!;
      if (d < dist[col]!) {
        if (dist[col] === Infinity) reached.push(col);
        dist[col] = d;
        via[col] = row;
        push(d, col);
      }
    }
  };

  for (let first = 0; first < size; first++) {
    heapSize = 0;
    relax(first, 0);
    let end = -1;
    while (heapSize > 0) {
      const d = heapKey[0]!;
      const col = pop();
      if (settled[col] || d > dist[col]!) continue;
      settled[col] = 1;
      done.push(col);
      if (rowOf[col] === -1) {
        end = col;
        break;
      }
      relax(rowOf[col]!, d);
    }
    // There always is one: the stand-ins alone make a full assignment.
    if (end < 0) throw new Error('matchSparse: no augmenting path');

    // Move the potentials so that the path just found costs nothing.
    const length = dist[end]!;
    u[first]! += length;
    for (const col of done) {
      if (col === end) continue;
      const slack = length - dist[col]!;
      v[col]! -= slack;
      u[rowOf[col]!]! += slack;
    }
    // Flip the path: each row on it takes the column it reached.
    for (let col = end; ; ) {
      const row = via[col]!;
      const before = colOf[row]!;
      rowOf[col] = row;
      colOf[row] = col;
      if (row === first) break;
      col = before;
    }
    for (const col of reached) {
      dist[col] = Infinity;
      settled[col] = 0;
    }
    reached.length = 0;
    done.length = 0;
  }

  const pairs: [number, number][] = [];
  for (let i = 0; i < n; i++) if (colOf[i]! < m) pairs.push([i, colOf[i]!]);
  return pairs;
}
