import type { TextEntity } from '../normalize';
import type { StrokeEntity } from '../strokes';
import type { MarkSheet } from './legend';

// Marks and legends made up for the tests of this folder.

const PEN = { width: 0.5, color: '#000000' };

export const line = (x0: number, y0: number, x1: number, y1: number, pen: Partial<typeof PEN> = {}): StrokeEntity => {
  const pts = x0 < x1 || (x0 === x1 && y0 <= y1) ? [x0, y0, x1, y1] : [x1, y1, x0, y0];
  return { kind: 'line', pts, ...PEN, ...pen };
};

const around = (points: readonly (readonly [number, number])[], pen?: Partial<typeof PEN>) =>
  points.map(([x, y], n) => {
    const [to, down] = points[(n + 1) % points.length]!;
    return line(x, y, to, down, pen);
  });

/** Marks with their middle at (x, y), `r` from there to a side. */
export const square = (x: number, y: number, r: number, pen?: Partial<typeof PEN>) => around([[x - r, y - r], [x + r, y - r], [x + r, y + r], [x - r, y + r]], pen);
export const crossed = (x: number, y: number, r: number, pen?: Partial<typeof PEN>) => [...square(x, y, r, pen), line(x - r, y - r, x + r, y + r, pen), line(x - r, y + r, x + r, y - r, pen)];
export const diamond = (x: number, y: number, r: number, pen?: Partial<typeof PEN>) => around([[x, y - r], [x + r, y], [x, y + r], [x - r, y]], pen);
export const triangle = (x: number, y: number, r: number, pen?: Partial<typeof PEN>) => around([[x - r, y + r], [x + r, y + r], [x, y - r]], pen);
export const upended = (x: number, y: number, r: number, pen?: Partial<typeof PEN>) => around([[x - r, y - r], [x + r, y - r], [x, y + r]], pen);
export const circle = (x: number, y: number, r: number, pen?: Partial<typeof PEN>): StrokeEntity[] => {
  const k = 0.5523 * r;
  return [
    [x - r, y, x - r, y - k, x - k, y - r, x, y - r],
    [x, y - r, x + k, y - r, x + r, y - k, x + r, y],
    [x, y + r, x + k, y + r, x + r, y + k, x + r, y],
    [x - r, y, x - r, y + k, x - k, y + r, x, y + r],
  ].map((pts) => ({ kind: 'curve', pts, ...PEN, ...pen }));
};

/** A text that begins at `x`, the middle of its letters at `y`. */
export const words = (text: string, x: number, y: number, size = 6): TextEntity => {
  const width = [...text].reduce((sum, char) => sum + (/[\u3000-\u9fff]/u.test(char) ? size : 0.55 * size), 0);
  return { text, x, y: y + 0.4 * size, bbox: { x, y: y - size / 2, width, height: size }, angle: 0, size };
};

/** A table ruled all over: a mark in the first column, words in the others; its rows 14 points high. */
export function markTable(x: number, y: number, rows: readonly { mark: (x: number, y: number, r: number) => StrokeEntity[]; cells: readonly string[] }[], widths = [16, 90, 70]): MarkSheet {
  const edges = widths.reduce((all, width) => [...all, all.at(-1)! + width], [x]);
  const foot = y + 14 * rows.length;
  return {
    lines: [
      ...Array.from({ length: rows.length + 1 }, (_, n) => line(x, y + 14 * n, edges.at(-1)!, y + 14 * n)),
      ...edges.map((at) => line(at, y, at, foot)),
      ...rows.flatMap(({ mark }, n) => mark(x + 8, y + 14 * n + 7, 3)),
    ],
    texts: rows.flatMap(({ cells }, n) => cells.map((text, c) => words(text, edges[c + 1]! + 2, y + 14 * n + 7))),
    fills: [],
  };
}

/** A legend with no rules: a mark, and words at its right; its rows 14 points apart. */
export const plainLegend = (x: number, y: number, rows: readonly { mark: (x: number, y: number, r: number) => StrokeEntity[]; text: string }[]): MarkSheet => ({
  lines: rows.flatMap(({ mark }, n) => mark(x, y + 14 * n, 4)),
  texts: rows.map(({ text }, n) => words(text, x + 12, y + 14 * n)),
  fills: [],
});

export const sheetOf = (...parts: readonly Partial<MarkSheet>[]): MarkSheet => ({
  lines: parts.flatMap((part) => part.lines ?? []),
  texts: parts.flatMap((part) => part.texts ?? []),
  fills: parts.flatMap((part) => part.fills ?? []),
});
