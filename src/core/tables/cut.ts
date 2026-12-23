import type { RawText } from '../engine';
import type { TableParams } from '../params';
import { cellAt, type Table } from './grid';

// A file may draw the end of one cell and the start of the next in one go,
// and the engine takes what stands close together on a line for one text:
// 「－」 right before a rule and 「1.00」 right after it. Which of the two cells
// a change is in would be lost.

/** The spaces in a run between its words: where each begins and ends along it, from 0 to 1, and the units of `str` before and after it. */
function spacesOf({ str, edges }: RawText): { from: number; to: number; end: number; next: number }[] {
  return [...str.matchAll(/(?<=\S)\s+(?=\S)/gu)].map(({ 0: space, index }) => ({
    from: edges![index]!,
    to: edges![index + space.length]!,
    end: index,
    next: index + space.length,
  }));
}

/** The part of a run from one unit of `str` to another. */
function partOf(run: RawText, from: number, to: number): RawText {
  const { clips: _, ...rest } = run;
  const { x, width } = run.bbox;
  // Where the last word ends the space after it begins.
  const [start, end] = [run.edges![from]!, run.edges![to]!];
  return {
    ...rest,
    str: run.str.slice(from, to),
    x: from === 0 ? run.x : x + start * width,
    bbox: { ...run.bbox, x: x + start * width, width: (end - start) * width },
    edges: run.edges!.slice(from, to + 1).map((edge) => (edge - start) / (end - start)),
  };
}

/** Where the rules stand that a level text at this height goes over in a table: those between its cells there, and the two at its sides. */
function rulesAcross(table: Table, { x, y, width, height }: RawText['bbox']): number[] {
  const { edges, columns, rows, bounds } = table;
  if (x > edges[columns]! || x + width < edges[0]!) return [];
  const row = bounds.findLastIndex((bound) => bound <= y + height / 2);
  if (row < 0 || row >= rows) return [];
  return edges.filter((_, n) => n === 0 || n === columns || cellAt(table, row, n) !== cellAt(table, row, n - 1));
}

/**
 * The texts of a page with those cut that go on from a cell of a table into
 * the next, at the space the rule between the two stands in, or no further
 * than `cutReach` (in units of the size) from it. Null where there is none: a
 * word wider than its cell is whole.
 */
export function cutAtRules(texts: readonly RawText[], tables: readonly Table[], params: TableParams): RawText[] | null {
  let any = false;
  const out = texts.flatMap((text) => {
    if (text.angle !== 0 || !text.edges) return [text];
    const spaces = spacesOf(text);
    if (spaces.length === 0) return [text];
    const { x, width } = text.bbox;
    const reach = (params.cutReach * text.size) / width;
    const rules = tables.flatMap((table) => rulesAcross(table, text.bbox)).map((rule) => (rule - x) / width);
    const at = spaces.filter(({ from, to }) => rules.some((rule) => rule >= from - reach && rule <= to + reach));
    if (at.length === 0) return [text];
    any = true;
    const starts = [0, ...at.map(({ next }) => next)];
    return starts.map((start, n) => partOf(text, start, at[n]?.end ?? text.str.length));
  });
  return any ? out : null;
}
