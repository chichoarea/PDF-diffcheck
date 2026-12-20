import { describe, expect, it } from 'vitest';
import { matchSparse, solveAssignment, type Edge } from './assignment';

/** Small deterministic PRNG, so failures are reproducible. */
function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}

/** Exhaustive optimum for the square assignment problem. */
function bruteSquare(cost: number[][]): number {
  const n = cost.length;
  const used = new Array<boolean>(n).fill(false);
  let best = Infinity;
  const go = (row: number, total: number) => {
    if (total >= best) return;
    if (row === n) {
      best = total;
      return;
    }
    for (let col = 0; col < n; col++) {
      if (used[col]) continue;
      used[col] = true;
      go(row + 1, total + cost[row]![col]!);
      used[col] = false;
    }
  };
  go(0, 0);
  return best;
}

/** Exhaustive optimum when leaving an item unmatched is allowed at a price. */
function brutePartial(rows: number, cols: number, edges: Edge[], unmatchedCost: number): number {
  const costOf = new Map(edges.map((e) => [`${e.row},${e.col}`, e.cost]));
  const used = new Array<boolean>(cols).fill(false);
  let best = Infinity;
  const go = (row: number, total: number, matched: number) => {
    if (row === rows) {
      best = Math.min(best, total + (rows + cols - 2 * matched) * unmatchedCost);
      return;
    }
    go(row + 1, total, matched);
    for (let col = 0; col < cols; col++) {
      const c = costOf.get(`${row},${col}`);
      if (c === undefined || used[col]) continue;
      used[col] = true;
      go(row + 1, total + c, matched + 1);
      used[col] = false;
    }
  };
  go(0, 0, 0);
  return best;
}

describe('solveAssignment', () => {
  it('solves a known 3×3 case', () => {
    const cost = [
      [4, 1, 3],
      [2, 0, 5],
      [3, 2, 2],
    ];
    const cols = solveAssignment(cost);
    expect(cols).toEqual([1, 0, 2]);
  });

  it('returns a permutation', () => {
    const random = rng(7);
    const n = 9;
    const cost = Array.from({ length: n }, () => Array.from({ length: n }, () => random() * 100));
    const cols = solveAssignment(cost);
    expect([...cols].sort((a, b) => a - b)).toEqual([...Array(n).keys()]);
  });

  it('is optimal: equals exhaustive search on random matrices (with ties)', () => {
    const random = rng(42);
    for (let trial = 0; trial < 300; trial++) {
      const n = 1 + Math.floor(random() * 6);
      // Small integers, so equal-cost alternatives are common.
      const cost = Array.from({ length: n }, () =>
        Array.from({ length: n }, () => Math.floor(random() * 8)),
      );
      const cols = solveAssignment(cost);
      const total = cols.reduce((sum, col, row) => sum + cost[row]![col]!, 0);
      expect(total, JSON.stringify(cost)).toBe(bruteSquare(cost));
    }
  });

  it('is not fooled where a greedy nearest-first choice is wrong', () => {
    // Greedy takes (0,0)=1 first and is then forced into (1,1)=100.
    const cost = [
      [1, 2],
      [2, 100],
    ];
    expect(solveAssignment(cost)).toEqual([1, 0]);
  });

  it('handles the empty problem', () => {
    expect(solveAssignment([])).toEqual([]);
  });
});

describe('matchSparse', () => {
  const total = (
    result: ReturnType<typeof matchSparse>,
    edges: Edge[],
    rows: number,
    cols: number,
    unmatchedCost: number,
  ) => {
    const costOf = new Map(edges.map((e) => [`${e.row},${e.col}`, e.cost]));
    const pairCost = result.pairs.reduce((sum, [r, c]) => sum + costOf.get(`${r},${c}`)!, 0);
    return pairCost + (rows + cols - 2 * result.pairs.length) * unmatchedCost;
  };

  it('pairs only along given edges and reports the rest as unmatched', () => {
    const result = matchSparse(
      3,
      2,
      [
        { row: 0, col: 0, cost: 1 },
        { row: 2, col: 1, cost: 4 },
      ],
      100,
    );
    expect(result.pairs).toEqual([
      [0, 0],
      [2, 1],
    ]);
    expect(result.unmatchedRows).toEqual([1]);
    expect(result.unmatchedCols).toEqual([]);
  });

  it('leaves a pair unmatched when that is cheaper than matching it', () => {
    const result = matchSparse(1, 1, [{ row: 0, col: 0, cost: 50 }], 10);
    expect(result.pairs).toEqual([]);
    expect(result.unmatchedRows).toEqual([0]);
    expect(result.unmatchedCols).toEqual([0]);
  });

  it('is one-to-one even when several rows want the same column', () => {
    const result = matchSparse(
      3,
      1,
      [
        { row: 0, col: 0, cost: 3 },
        { row: 1, col: 0, cost: 1 },
        { row: 2, col: 0, cost: 2 },
      ],
      100,
    );
    expect(result.pairs).toEqual([[1, 0]]);
    expect(result.unmatchedRows).toEqual([0, 2]);
  });

  it('does not merge by chains of closeness: A–B and B–C do not make A–C', () => {
    // Row 0 is near col 0, col 0 is near row 1, but row 0 has no edge to col 1.
    const result = matchSparse(
      2,
      2,
      [
        { row: 0, col: 0, cost: 1 },
        { row: 1, col: 0, cost: 1 },
        { row: 1, col: 1, cost: 1 },
      ],
      100,
    );
    expect(result.pairs).toEqual([
      [0, 0],
      [1, 1],
    ]);
  });

  it('is optimal: equals exhaustive search on random sparse problems', () => {
    const random = rng(2026);
    for (let trial = 0; trial < 400; trial++) {
      const rows = Math.floor(random() * 6);
      const cols = Math.floor(random() * 6);
      const unmatchedCost = 1 + Math.floor(random() * 6);
      const edges: Edge[] = [];
      for (let row = 0; row < rows; row++) {
        for (let col = 0; col < cols; col++) {
          if (random() < 0.45) edges.push({ row, col, cost: Math.floor(random() * 12) });
        }
      }
      const result = matchSparse(rows, cols, edges, unmatchedCost);
      const context = JSON.stringify({ rows, cols, edges, unmatchedCost });

      expect(total(result, edges, rows, cols, unmatchedCost), context).toBe(
        brutePartial(rows, cols, edges, unmatchedCost),
      );
      // One-to-one, and every item is accounted for exactly once.
      expect(new Set(result.pairs.map(([r]) => r)).size).toBe(result.pairs.length);
      expect(new Set(result.pairs.map(([, c]) => c)).size).toBe(result.pairs.length);
      expect(result.pairs.length + result.unmatchedRows.length).toBe(rows);
      expect(result.pairs.length + result.unmatchedCols.length).toBe(cols);
    }
  });

  it('is optimal on bigger problems too: the same total as the dense square problem', () => {
    // matchSparse's problem written out as one square matrix, as it was once
    // solved: a real row may take a real column (its edge) or its own
    // "unmatched" column; every other cell costs more than leaving both alone.
    const denseTotal = (rows: number, cols: number, edges: Edge[], unmatchedCost: number) => {
      const size = rows + cols;
      const forbidden = 2 * unmatchedCost + 1;
      const matrix = Array.from({ length: size }, (_, i) =>
        Array.from({ length: size }, (_, j) => {
          if (i < rows && j < cols) return forbidden;
          if (i < rows) return j - cols === i ? unmatchedCost : forbidden;
          if (j < cols) return i - rows === j ? unmatchedCost : forbidden;
          return 0;
        }),
      );
      for (const e of edges) matrix[e.row]![e.col] = Math.min(matrix[e.row]![e.col]!, e.cost);
      return solveAssignment(matrix).reduce((sum, col, row) => sum + matrix[row]![col]!, 0);
    };
    const random = rng(1219);
    for (let trial = 0; trial < 60; trial++) {
      const rows = 10 + Math.floor(random() * 30);
      const cols = 10 + Math.floor(random() * 30);
      const density = 0.03 + random() * 0.25;
      const unmatchedCost = 1 + Math.floor(random() * 15);
      const edges: Edge[] = [];
      for (let row = 0; row < rows; row++) {
        for (let col = 0; col < cols; col++) {
          if (random() < density) edges.push({ row, col, cost: Math.floor(random() * 20) });
        }
      }
      const result = matchSparse(rows, cols, edges, unmatchedCost);
      const context = JSON.stringify({ trial, rows, cols, unmatchedCost });
      expect(total(result, edges, rows, cols, unmatchedCost), context).toBe(denseTotal(rows, cols, edges, unmatchedCost));
      expect(new Set(result.pairs.map(([r]) => r)).size).toBe(result.pairs.length);
      expect(new Set(result.pairs.map(([, c]) => c)).size).toBe(result.pairs.length);
      // Many equal totals here: the one chosen must not depend on edge order.
      const shuffled = edges.map((e) => [random(), e] as const).sort((a, b) => a[0] - b[0]).map(([, e]) => e);
      expect(matchSparse(rows, cols, shuffled, unmatchedCost), context).toEqual(result);
    }
  });

  it('solves one large component quickly', () => {
    // Thousands of items that all reach each other through near neighbours,
    // as the lines of a whole sheet can when it was rescaled: one component.
    const random = rng(5);
    const n = 1500;
    const edges: Edge[] = [];
    for (let row = 0; row < n; row++) {
      for (let k = 0; k < 4; k++) {
        const col = row + k - 1;
        if (col >= 0 && col < n) edges.push({ row, col, cost: Math.floor(random() * 50) / 10 });
      }
    }
    const started = performance.now();
    const result = matchSparse(n, n, edges, 10);
    expect(performance.now() - started).toBeLessThan(2000);
    expect(result.largestComponent).toBe(2 * n);
    expect(result.pairs.length + result.unmatchedRows.length).toBe(n);
  });

  it('is deterministic and independent of edge order', () => {
    const edges: Edge[] = [
      { row: 0, col: 0, cost: 2 },
      { row: 0, col: 1, cost: 2 },
      { row: 1, col: 0, cost: 2 },
      { row: 1, col: 1, cost: 2 },
    ];
    const a = matchSparse(2, 2, edges, 100);
    const b = matchSparse(2, 2, [...edges].reverse(), 100);
    expect(a).toEqual(b);
  });

  it('reports the size of the largest component it had to solve', () => {
    const result = matchSparse(
      4,
      4,
      [
        { row: 0, col: 0, cost: 1 },
        { row: 1, col: 1, cost: 1 },
        { row: 1, col: 2, cost: 1 },
        { row: 2, col: 2, cost: 1 },
      ],
      100,
    );
    expect(result.largestComponent).toBe(4); // rows 1,2 + cols 1,2
  });
});
