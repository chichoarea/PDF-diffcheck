import type { Rect } from '../geometry';
import type { Drawing, Line, Word } from './drawing';

// Sheets made up for the tests of this folder.

const widthOf = (text: string, size: number) => [...text].reduce((sum, char) => sum + (/[\u3000-\u9fff]/u.test(char) ? size : 0.55 * size), 0);

/** A text that begins at `x`, the middle of its letters at `y`. */
export const word = (text: string, x: number, y: number, size = 8): Word => ({
  text,
  bbox: { x, y: y - size / 2, width: widthOf(text, size), height: size },
  angle: 0,
  size,
});

/** One with its middle there. */
export const named = (text: string, x: number, y: number, size = 8): Word => word(text, x - widthOf(text, size) / 2, y, size);

/** One that is read from below, its middle there. */
export const upright = (text: string, x: number, y: number, size = 8): Word => {
  const length = widthOf(text, size);
  return { text, bbox: { x: x - size / 2, y: y - length / 2, width: size, height: length }, angle: -90, size };
};

export const line = (x0: number, y0: number, x1: number, y1: number): Line => ({ pts: [x0, y0, x1, y1] });

/** The four sides of a box. */
export const frame = (x: number, y: number, width: number, height: number): Line[] => [
  line(x, y, x + width, y),
  line(x + width, y, x + width, y + height),
  line(x, y + height, x + width, y + height),
  line(x, y, x, y + height),
];

/** As CAD writes a circle: sixteen straight lines. */
export const ring = (x: number, y: number, r: number): Line[] =>
  Array.from({ length: 16 }, (_, n) => {
    const at = (k: number) => [x + r * Math.cos((k * Math.PI) / 8), y + r * Math.sin((k * Math.PI) / 8)] as const;
    return line(...at(n), ...at(n + 1));
  });

/** A drawing of something: a box with walls and marks in it. */
export const figure = (x: number, y: number, width: number, height: number): Line[] => [
  ...frame(x, y, width, height),
  ...[0.2, 0.45, 0.7].map((at) => line(x + at * width, y, x + at * width, y + height)),
  ...[0.3, 0.6].map((at) => line(x, y + at * height, x + width, y + at * height)),
  line(x, y, x + 0.2 * width, y + 0.3 * height),
];

/** A grid of axes with their names in circles, those across over it and those down it to its left. */
export function grid(across: readonly string[], down: readonly string[], x: number, y: number, bay = 60, circles = true): Pick<Drawing, 'words' | 'lines'> {
  const [right, foot] = [x + bay * (across.length - 1), y + bay * (down.length - 1)];
  const [over, left] = [y - 40, x - 40];
  return {
    words: [...across.map((name, n) => named(name, x + n * bay, over)), ...down.map((name, n) => named(name, left, y + n * bay))],
    lines: [
      ...across.flatMap((_, n) => [...(circles ? ring(x + n * bay, over, 9) : []), line(x + n * bay, over + 9, x + n * bay, foot + 20)]),
      ...down.flatMap((_, n) => [...(circles ? ring(left, y + n * bay, 9) : []), line(left + 9, y + n * bay, right + 20, y + n * bay)]),
    ],
  };
}

/** A table ruled all over, its columns so wide and its rows 16 points high. */
export function table(x: number, y: number, widths: readonly number[], rows: readonly (readonly string[])[], size = 7): Pick<Drawing, 'words' | 'lines' | 'tables'> {
  const edges = widths.reduce<number[]>((all, width) => [...all, all.at(-1)! + width], [x]);
  const [right, foot] = [edges.at(-1)!, y + 16 * rows.length];
  return {
    words: rows.flatMap((row, r) => row.flatMap((text, c) => (text === '' ? [] : [word(text, edges[c]! + 3, y + 16 * r + 8, size)]))),
    lines: [...Array.from({ length: rows.length + 1 }, (_, r) => line(x, y + 16 * r, right, y + 16 * r)), ...edges.map((at) => line(at, y, at, foot))],
    tables: [{ box: { x, y, width: right - x, height: foot - y }, cells: rows.flat().map((text) => ({ text })) }],
  };
}

/** All of it on an A3 sheet lying on its side. */
export function sheet(...parts: readonly Partial<Pick<Drawing, 'words' | 'lines' | 'tables'>>[]): Drawing {
  return {
    size: { width: 1190, height: 842 },
    words: parts.flatMap((part) => part.words ?? []),
    lines: parts.flatMap((part) => part.lines ?? []),
    tables: parts.flatMap((part) => part.tables ?? []),
  };
}

export const at = (x: number, y: number, width = 4, height = 4): Rect => ({ x: x - width / 2, y: y - height / 2, width, height });
