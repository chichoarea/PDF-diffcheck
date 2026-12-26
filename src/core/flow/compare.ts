import type { ExtractionDocument } from '../engine';
import type { PipelineParams } from '../params';
import type { ChangeItem, FlowFileReport, FlowReport } from '../report';
import { matchTables, pairTables, readsAsTable, tableItems, type TableItem } from '../tables/compare';
import { wholeTables } from '../tables/whole';
import { findTables, type Table } from '../tables/grid';
import { resolveVisibility } from '../visibility';
import { flowOutcome } from './changes';
import { matchTokens, type Clock } from './diff';
import { furnitureChanges, splitFurniture, type FlowPage, type FurnitureClass } from './furniture';
import { sharedCells, sharedLines, stretchesOf } from './places';
import { flowRuns, type Span } from './runs';
import { buildStream } from './stream';
import { tokenize } from './tokens';
import { unitsOf, type FlowSide } from './units';

// The comparison of two documents as flowing text:
// extract → visibility → tables → furniture → stream → diff → moves →
// sentences → furniture diff. No picture is drawn. Lines are looked at only
// for the rules of tables: a table both files have is compared cell by cell,
// and its text taken out of the flowing text.

export interface FlowResult {
  items: ChangeItem[];
  flow: FlowReport;
  warnings: string[];
}

interface FlowFile extends FlowSide {
  report: FlowFileReport;
  classes: FurnitureClass[];
}

/** A file as read: the text of its pages, and its tables. */
interface ReadFile {
  pages: FlowPage[];
  report: FlowFileReport;
  tables: Table[];
}

async function readFile(
  doc: ExtractionDocument,
  side: 'old' | 'new',
  params: PipelineParams,
  warnings: string[],
  onPage: () => void,
): Promise<ReadFile | null> {
  const pages: FlowPage[] = [];
  const tables: Table[] = [];
  const report: FlowFileReport = { pages: [], tokens: 0, headers: 0, footers: 0, pageNumbers: 0 };
  let texts = 0;
  for (let index = 0; index < doc.pages.length; index++) {
    const content = await doc.extract(index);
    if (content.unplacedTexts > 0) {
      warnings.push(
        `page ${index + 1} (${side}): for ${content.unplacedTexts} text runs it could not be ` +
          `determined how they were painted; they are treated as visible`,
      );
    }
    const visible = resolveVisibility(content, params.visibility);
    const runs = flowRuns(visible.texts, index);
    const size = doc.pages[index]!;
    pages.push({ height: size.height, runs });
    tables.push(...findTables(visible.strokes, runs, index, size, params.tables));
    const textCount = runs.reduce((count, run) => count + (run.text === '' ? 0 : 1), 0);
    texts += textCount;
    report.pages.push({
      size,
      textCount,
      strokeCount: visible.strokes.length,
      furnitureCount: 0,
      hidden: { texts: visible.hidden.texts, strokes: 0 },
    });
    onPage();
  }
  if (texts === 0) return null;
  return { pages, report, tables };
}

/**
 * The flowing text of a file, without that of the tables compared cell by
 * cell (`aside`: their runs, page by page).
 */
function flowFile(read: ReadFile, aside: ReadonlyMap<number, ReadonlySet<number>>, params: PipelineParams): FlowFile {
  const { report } = read;
  const inText = (count: number, run: { text: string }) => count + (run.text === '' ? 0 : 1);
  const tabled: number[] = [];
  const pages = read.pages.map((page, index) => {
    const out = aside.get(index);
    if (!out) {
      tabled.push(0);
      return page;
    }
    tabled.push(page.runs.filter((_, n) => out.has(n)).reduce(inText, 0));
    return { ...page, runs: page.runs.filter((_, n) => !out.has(n)) };
  });
  const furniture = splitFurniture(pages, params.flow);
  furniture.body.forEach((body, index) => {
    const left = body.reduce(inText, 0);
    report.pages[index]!.furnitureCount = report.pages[index]!.textCount - tabled[index]! - left;
  });
  report.headers = furniture.classes.filter((item) => item.band === 'header').length;
  report.footers = furniture.classes.length - report.headers;
  report.pageNumbers = furniture.pageNumbers;
  furniture.printed.forEach((printed, index) => {
    if (printed !== undefined) report.pages[index]!.printed = printed;
  });

  const stream = buildStream(furniture.body, params.flow.stream);
  const tokens = tokenize(stream, params.flow.tokens.locale);
  report.tokens = tokens.length;
  return { stream, tokens, units: unitsOf(stream, tokens), report, classes: furniture.classes };
}

const unreviewed = () => ({ status: 'unreviewed' as const, note: '' });

/**
 * Null if one of the files holds no text at all: there is nothing to compare
 * as text then.
 */
export async function compareFlow(
  older: ExtractionDocument,
  newer: ExtractionDocument,
  params: PipelineParams,
  now: () => number,
  onRead?: (done: number, total: number) => void,
): Promise<FlowResult | null> {
  const warnings: string[] = [];
  const total = older.pages.length + newer.pages.length;
  let done = 0;
  const onPage = () => onRead?.(++done, total);
  // One after the other: the pages of both files at once is a lot to hold.
  const oldRead = await readFile(older, 'old', params, warnings, onPage);
  if (!oldRead) return null;
  const newRead = await readFile(newer, 'new', params, warnings, onPage);
  if (!newRead) return null;

  // Tables both files have: compared cell by cell, their text set aside.
  const oldTables = wholeTables(oldRead.tables, params.tables).filter(readsAsTable);
  const newTables = wholeTables(newRead.tables, params.tables).filter(readsAsTable);
  const pairs = pairTables(oldTables, newTables, params.tables);
  const aside = (wholes: typeof oldTables, side: 0 | 1) => {
    const out = new Map<number, Set<number>>();
    for (const pair of pairs) {
      for (const part of wholes[pair[side]]!.parts) {
        const runs = out.get(part.page) ?? new Set<number>();
        for (const run of part.runs) runs.add(run);
        out.set(part.page, runs);
      }
    }
    return out;
  };
  const matches = pairs.map(([i, j]) => matchTables(oldTables[i]!, newTables[j]!, params.tables));
  const tableChanges: TableItem[] = matches.flatMap(({ changes }) => tableItems(changes));
  const oldFile = flowFile(oldRead, aside(oldTables, 0), params);
  const newFile = flowFile(newRead, aside(newTables, 1), params);

  const clock: Clock = { now, deadline: now() + params.flow.diff.timeLimitMs };
  const { match, coarse } = matchTokens(oldFile.tokens, newFile.tokens, params.flow.diff, clock);
  if (coarse > 0) {
    warnings.push(
      `${coarse} stretches of text differ too much to be compared word by word; ` +
        `each is reported as replaced, sentence by sentence`,
    );
  }

  const first = (spans: readonly Span[]) => spans[0] ?? null;
  const items: ChangeItem[] = [];
  const make = (
    id: string,
    target: ChangeItem['target'],
    change: Pick<ChangeItem, 'kind' | 'oldValue' | 'newValue' | 'parts' | 'sentence' | 'renumbered' | 'context' | 'table'> & {
      oldSpans: Span[];
      newSpans: Span[];
      count?: number;
    },
  ): ChangeItem => ({
    id,
    page: (first(change.newSpans) ?? first(change.oldSpans))?.page ?? 0,
    kind: change.kind,
    target,
    oldValue: change.oldValue,
    newValue: change.newValue,
    oldBox: change.oldValue === null ? null : (first(change.oldSpans)?.box ?? null),
    newBox: change.newValue === null ? null : (first(change.newSpans)?.box ?? null),
    oldAttrs: null,
    newAttrs: null,
    count: change.count ?? 1,
    oldSpans: change.oldSpans,
    newSpans: change.newSpans,
    ...(change.parts ? { parts: change.parts } : {}),
    ...(change.sentence ? { sentence: true as const } : {}),
    ...(change.renumbered ? { renumbered: true as const } : {}),
    ...(change.context ? { context: change.context } : {}),
    ...(change.table ? { table: change.table } : {}),
    review: unreviewed(),
  });
  // Headers and footers first: they are about the file as a whole.
  furnitureChanges(oldFile.classes, newFile.classes, params.flow).forEach((change, n) => {
    items.push(make(`h${n + 1}`, change.target, change));
  });
  // Then the text, and the tables in it where they stand on the page.
  const where = (item: ChangeItem) => {
    const span = first(item.newSpans ?? []) ?? first(item.oldSpans ?? []);
    return span ? [span.page, span.box.y] : [0, 0];
  };
  const before = (a: ChangeItem, b: ChangeItem) => {
    const [pa, ya] = where(a);
    const [pb, yb] = where(b);
    return pa! < pb! || (pa === pb && ya! < yb!);
  };
  const tables = tableChanges.map((change, n) => make(`c${n + 1}`, 'table', change));
  let next = 0;
  const { changes, same } = flowOutcome(oldFile, newFile, match, params.flow);
  changes.forEach((change, n) => {
    const item = make(`t${n + 1}`, 'text', change);
    while (next < tables.length && before(tables[next]!, item)) items.push(tables[next++]!);
    items.push(item);
  });
  items.push(...tables.slice(next));

  // Where the one file has what the other has: table by table, and the text.
  const shared = [sharedLines(oldFile, newFile, same), ...matches.map((table) => sharedCells(table.same))]
    .flatMap((texts) => stretchesOf(texts, params.flow.places))
    .sort((a, b) => a.new.page - b.new.page || a.new.from - b.new.from);

  return {
    items,
    flow: {
      old: oldFile.report,
      new: newFile.report,
      coarse,
      tables: { old: oldTables.length, new: newTables.length, compared: pairs.length },
      shared,
    },
    warnings,
  };
}
