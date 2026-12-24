import { unionRect, type Rect } from '../geometry';
import type { FlowParams } from '../params';
import type { FlowRun, Span } from './runs';
import { buildStream } from './stream';

// Headers and footers: text that stands at the same height at the top or the
// bottom of page after page. It is no part of the text that flows, and a
// change to it is one change, not one for every page.

export interface FlowPage {
  /** Points. */
  height: number;
  runs: FlowRun[];
}

export type Band = 'header' | 'footer';

export interface FurnitureClass {
  band: Band;
  /** What it says. A number that differs from page to page reads `#`. */
  text: string;
  /** Every place it stands at, in page order. */
  spans: Span[];
  /** How far from the page's edge (top for a header, bottom for a footer), and how far in: of its first place. */
  edge: number;
  x: number;
}

export interface Furniture {
  /** The runs of each page that are neither header nor footer. */
  body: FlowRun[][];
  classes: FurnitureClass[];
  /** How many page numbers were dropped. */
  pageNumbers: number;
  /**
   * Page by page, the number printed on it, as far as one of those dropped
   * counts the pages on: 「14」, 「9-27」; of two pages on one sheet 「2–3」.
   * Nothing for a page without one, or where two numbers do not agree. It is
   * seldom the number the page has in its file, and it is the one on paper.
   */
  printed: (string | undefined)[];
}

export interface FurnitureChange {
  target: Band;
  kind: 'added' | 'removed' | 'changed';
  oldValue: string | null;
  newValue: string | null;
  oldSpans: Span[];
  newSpans: Span[];
}

interface Line {
  band: Band;
  page: number;
  text: string;
  /** The text with every number replaced: what the lines of one class share. */
  masked: string;
  numbers: string[];
  box: Rect;
  edge: number;
  runs: FlowRun[];
}

const NUMBER = /\d+/gu;
/** What a page number may have around it, besides punctuation. */
const PAGE_WORDS = /\b(?:page|pages|p|pp|of)\b|ページ|頁|页|第|共|全/giu;

function linesOf(page: FlowPage, index: number, params: FlowParams): Line[] {
  const { band, splitGap } = params.furniture;
  const lines: Line[] = [];
  for (const which of ['header', 'footer'] as const) {
    const inBand = page.runs.filter((run) => {
      const middle = run.bbox.y + run.bbox.height / 2;
      return which === 'header' ? middle < band * page.height : middle > (1 - band) * page.height;
    });
    // Rows first, then along each row.
    const rows: FlowRun[][] = [];
    for (const run of [...inBand].sort((a, b) => a.bbox.y + a.bbox.height - (b.bbox.y + b.bbox.height))) {
      const row = rows.at(-1);
      const bottom = run.bbox.y + run.bbox.height;
      if (row && Math.abs(bottom - (row[0]!.bbox.y + row[0]!.bbox.height)) <= params.stream.lineTolerance * Math.max(run.size, row[0]!.size)) {
        row.push(run);
      } else rows.push([run]);
    }
    for (const row of rows) {
      row.sort((a, b) => a.bbox.x - b.bbox.x);
      let part: FlowRun[] = [];
      const close = () => {
        const shown = part.filter((run) => run.text !== '');
        if (shown.length > 0) {
          const text = buildStream([part], params.stream).text;
          const box = shown.map((run) => run.bbox).reduce(unionRect);
          lines.push({
            band: which,
            page: index,
            text,
            masked: text.replace(NUMBER, '0'),
            numbers: text.match(NUMBER) ?? [],
            box,
            edge: which === 'header' ? box.y : page.height - (box.y + box.height),
            runs: part,
          });
        }
        part = [];
      };
      let end = -Infinity;
      for (const run of row) {
        if (run.text === '') {
          // Spaces belong to the part they follow; they do not stretch it.
          if (part.length > 0) part.push(run);
          continue;
        }
        if (part.length > 0 && run.bbox.x - end > splitGap * run.size) close();
        part.push(run);
        end = run.bbox.x + run.bbox.width;
      }
      close();
    }
  }
  return lines;
}

/**
 * Does the `n`th number of these lines behave as a header's or footer's
 * does: count the pages (rise as much as the page does: "L 304/64",
 * "L 304/65"), or name what the pages belong to (stay for pages at a time:
 * "Section 2", "Section 3"). A page number that starts again in each chapter
 * does one or the other at all but a few steps. The numbers of headings and
 * footnotes that happen to stand at the same height on several pages do
 * neither: "Article 12" on one page and "Article 18" two pages on.
 * Two numbers on one page (two pages printed on a sheet, two columns) are
 * no step.
 *
 * `share` of the steps, at least (`steadySteps`): text taken for a header
 * leaves the comparison, and its numbers that differ are no longer looked at
 * (a label on a drawing, 「T-14」 to 「T-20」, would not be reported). Text
 * left in the body for want of a step or two costs a change reported at most.
 */
function counts(lines: readonly Line[], n: number, share: number): boolean {
  const ordered = [...lines].sort((a, b) => a.page - b.page || a.box.x - b.box.x);
  let steps = 0;
  let kept = 0;
  for (let i = 1; i < ordered.length; i++) {
    const before = ordered[i - 1]!;
    const after = ordered[i]!;
    if (before.page === after.page) continue;
    const rise = Number(after.numbers[n]) - Number(before.numbers[n]);
    steps++;
    if (rise === 0 || rise === after.page - before.page) kept++;
  }
  return kept >= share * steps;
}

/**
 * Does the `n`th number of these lines count the pages on, one a page, at
 * `share` of the steps: not merely stay for pages at a time, as the number of
 * a chapter does. (See `counts` for the steps.)
 */
function countsOn(lines: readonly Line[], n: number, share: number): boolean {
  const ordered = [...lines].sort((a, b) => a.page - b.page || a.box.x - b.box.x);
  let steps = 0;
  let kept = 0;
  for (let i = 1; i < ordered.length; i++) {
    const before = ordered[i - 1]!;
    const after = ordered[i]!;
    if (before.page === after.page) continue;
    steps++;
    if (Number(after.numbers[n]) - Number(before.numbers[n]) === after.page - before.page) kept++;
  }
  return steps > 0 && kept >= share * steps;
}

/** The `n`th number of a line as it is printed, with the part of the book before it where it has one: 「9-27」. */
function printedAs(line: Line, n: number): string | undefined {
  const found = [...line.text.matchAll(NUMBER)][n];
  if (!found) return undefined;
  const part = /(\d+)\s?([-–.])\s?$/u.exec(line.text.slice(0, found.index));
  return (part ? part[1]! + part[2]! : '') + found[0];
}

/** Is this nothing but a page number: a number that counts up, and at most "page", "of" and the like. */
function isPageNumber(text: string): boolean {
  if (!text.includes('#')) return false;
  // "3 / 12", "Page 3 of 12": the total is a number too, and no more than that.
  return !/\p{L}/u.test(text.replace(PAGE_WORDS, ''));
}

export function splitFurniture(pages: readonly FlowPage[], params: FlowParams): Furniture {
  const { yTolerance, minPages, maxPageGap, steadySteps } = params.furniture;
  const groups = new Map<string, Line[]>();
  pages.forEach((page, index) => {
    for (const line of linesOf(page, index, params)) {
      const key = `${line.band}\u0000${line.masked}`;
      const group = groups.get(key);
      if (group) group.push(line);
      else groups.set(key, [line]);
    }
  });

  const classes: (FurnitureClass & { firstPage: number })[] = [];
  const removed = new Set<FlowRun>();
  let pageNumbers = 0;
  const printedOn: string[][] = pages.map(() => []);
  for (const group of groups.values()) {
    // The same height on the page, give or take.
    group.sort((a, b) => a.edge - b.edge || a.page - b.page);
    for (let from = 0; from < group.length; ) {
      let to = from + 1;
      while (to < group.length && group[to]!.edge - group[to - 1]!.edge <= yTolerance) to++;
      const lines = group.slice(from, to).sort((a, b) => a.page - b.page);
      from = to;

      const onPages = [...new Set(lines.map((line) => line.page))];
      const near = onPages.some((page, i) => i > 0 && page - onPages[i - 1]! <= maxPageGap);
      if (onPages.length < minPages || !near) continue;

      // A number that is not the same everywhere reads "#".
      const first = lines[0]!;
      const varying = first.numbers.map((number, n) => lines.some((line) => line.numbers[n] !== number));
      if (varying.some((differs, n) => differs && !counts(lines, n, steadySteps))) continue;
      let n = 0;
      const text = first.text.replace(NUMBER, (number) => (varying[n++] ? '#' : number));

      for (const line of lines) for (const run of line.runs) removed.add(run);
      if (isPageNumber(text)) {
        pageNumbers += lines.length;
        const n = varying.findIndex((differs, k) => differs && countsOn(lines, k, steadySteps));
        if (n >= 0) {
          for (const line of lines) {
            const as = printedAs(line, n);
            if (as !== undefined) printedOn[line.page]!.push(as);
          }
        }
        continue;
      }
      // The same words at another height are still the same header: pages
      // of another size or turned the other way carry it elsewhere.
      const spans = lines.map((line) => ({ page: line.page, box: line.box }));
      const same = classes.find((item) => item.band === first.band && item.text === text);
      if (same) {
        same.spans = [...same.spans, ...spans].sort((a, b) => a.page - b.page);
        if (first.page < same.firstPage) Object.assign(same, { edge: first.edge, x: first.box.x, firstPage: first.page });
        continue;
      }
      classes.push({
        band: first.band,
        text,
        spans,
        edge: first.edge,
        x: first.box.x,
        firstPage: first.page,
      });
    }
  }
  classes.sort(
    (a, b) =>
      (a.band === b.band ? 0 : a.band === 'header' ? -1 : 1) ||
      a.firstPage - b.firstPage ||
      a.edge - b.edge ||
      a.x - b.x,
  );
  return {
    body: pages.map((page) => page.runs.filter((run) => !removed.has(run))),
    classes: classes.map(({ firstPage: _firstPage, ...rest }) => rest),
    pageNumbers,
    printed: printedOn.map((all) => {
      const [first, second, ...more] = [...new Set(all)];
      if (second === undefined) return first;
      // Two pages on one sheet: both, where they follow one another.
      const follow = more.length === 0 && /^\d+$/u.test(first!) && /^\d+$/u.test(second) && Math.abs(Number(second) - Number(first)) === 1;
      return follow ? `${Math.min(Number(first), Number(second))}–${Math.max(Number(first), Number(second))}` : undefined;
    }),
  };
}

/** What is reported as one: a part of a line, or a line of which every part changed. */
interface Piece {
  text: string;
  spans: Span[];
  edge: number;
  x: number;
  height: number;
}

const heightOf = (item: FurnitureClass) => item.spans[0]?.box.height ?? 0;

/** Do these two stand on one line, give or take (`lineReach` line heights)? */
const oneLine = (p: Pick<Piece, 'edge' | 'height'>, q: Pick<Piece, 'edge' | 'height'>, reach: number) =>
  Math.abs(p.edge - q.edge) <= reach * Math.max(p.height, q.height);

/**
 * The headers (or footers) of a file by the line they stand on: parts at the
 * same height, give or take, on the same pages. Each line's parts from left to right.
 */
function rowsOf(classes: readonly FurnitureClass[], reach: number): FurnitureClass[][] {
  const parent = classes.map((_, i) => i);
  const find = (i: number): number => (parent[i] === i ? i : (parent[i] = find(parent[i]!)));
  classes.forEach((p, i) => {
    const pages = new Set(p.spans.map((span) => span.page));
    for (let j = i + 1; j < classes.length; j++) {
      const q = classes[j]!;
      if (!oneLine({ edge: p.edge, height: heightOf(p) }, { edge: q.edge, height: heightOf(q) }, reach)) continue;
      if (q.spans.some((span) => pages.has(span.page))) parent[find(j)] = find(i);
    }
  });
  const rows = new Map<number, FurnitureClass[]>();
  classes.forEach((item, i) => {
    const row = rows.get(find(i));
    if (row) row.push(item);
    else rows.set(find(i), [item]);
  });
  return [...rows.values()].map((row) => row.sort((a, b) => a.x - b.x));
}

/**
 * What changed of these lines (`changed`: the parts that are not on the
 * other side): a line of which every part changed is one piece, its parts
 * read from left to right and its place the whole line on each page; of a
 * line that is partly the same, each part that changed is one.
 */
function piecesOf(rows: readonly FurnitureClass[][], changed: ReadonlySet<FurnitureClass>): Piece[] {
  const one = (item: FurnitureClass): Piece => ({ text: item.text, spans: item.spans, edge: item.edge, x: item.x, height: heightOf(item) });
  return rows.flatMap((row) => {
    if (!row.every((item) => changed.has(item))) return row.filter((item) => changed.has(item)).map(one);
    if (row.length === 1) return [one(row[0]!)];
    const byPage = new Map<number, Rect>();
    for (const item of row) {
      for (const span of item.spans) {
        const box = byPage.get(span.page);
        byPage.set(span.page, box ? unionRect(box, span.box) : span.box);
      }
    }
    return [
      {
        text: row.map((item) => item.text).join(' '),
        spans: [...byPage].sort((a, b) => a[0] - b[0]).map(([page, box]) => ({ page, box })),
        edge: Math.min(...row.map((item) => item.edge)),
        x: row[0]!.x,
        height: Math.max(...row.map(heightOf)),
      },
    ];
  });
}

/** Headers and footers of the old file against those of the new one. */
export function furnitureChanges(
  older: readonly FurnitureClass[],
  newer: readonly FurnitureClass[],
  params: FlowParams,
): FurnitureChange[] {
  const reach = params.furniture.lineReach;
  const changes: FurnitureChange[] = [];
  for (const band of ['header', 'footer'] as const) {
    // What says the same on both sides has not changed, wherever it stands.
    const left = older.filter((item) => item.band === band);
    const right = newer.filter((item) => item.band === band);
    const texts = new Map<string, number>();
    for (const item of right) texts.set(item.text, (texts.get(item.text) ?? 0) + 1);
    const gone = left.filter((item) => {
      const count = texts.get(item.text) ?? 0;
      if (count > 0) texts.set(item.text, count - 1);
      return count === 0;
    });
    const back = new Map<string, number>();
    for (const item of left) back.set(item.text, (back.get(item.text) ?? 0) + 1);
    const come = right.filter((item) => {
      const count = back.get(item.text) ?? 0;
      if (count > 0) back.set(item.text, count - 1);
      return count === 0;
    });

    // A line that changed whole is one change, not one for each of its
    // parts: "L 304/64 EN Official Journal of the European Union 22.11.2011"
    // became "02011L0083 — EN — 01.07.2018 — 001.001 — 1".
    const before = piecesOf(rowsOf(left, reach), new Set(gone));
    const after = piecesOf(rowsOf(right, reach), new Set(come));

    // The rest: what stands nearest to where something stood is that,
    // changed. On the same line, give or take: what stands a line or more
    // further in came in addition ("▼B" under the new header of a
    // consolidated act is not what the old header became).
    const pairs: { a: number; b: number; distance: number }[] = [];
    before.forEach((p, a) => {
      after.forEach((q, b) => {
        if (!oneLine(p, q, reach)) return;
        pairs.push({ a, b, distance: Math.abs(p.edge - q.edge) * 4 + Math.abs(p.x - q.x) });
      });
    });
    pairs.sort((p, q) => p.distance - q.distance || p.a - q.a || p.b - q.b);
    const partner = new Map<number, number>();
    const used = new Set<number>();
    for (const { a, b } of pairs) {
      if (partner.has(a) || used.has(b)) continue;
      partner.set(a, b);
      used.add(b);
    }
    before.forEach((item, a) => {
      const other = partner.has(a) ? after[partner.get(a)!]! : null;
      changes.push({
        target: band,
        kind: other ? 'changed' : 'removed',
        oldValue: item.text,
        newValue: other ? other.text : null,
        oldSpans: item.spans,
        newSpans: other ? other.spans : [],
      });
    });
    after.forEach((item, b) => {
      if (used.has(b)) return;
      changes.push({
        target: band,
        kind: 'added',
        oldValue: null,
        newValue: item.text,
        oldSpans: [],
        newSpans: item.spans,
      });
    });
  }
  return changes;
}
