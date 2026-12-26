import { cutByAreas, figuresApart, layerAt, layersOf, onBothSides, placedAreas, putApart } from './apart';
import { imageShare } from './imageShare';
import type { PagePair } from './align';
import { diffStrokes, groupStrokeChanges, type StrokeGroup } from './diffStrokes';
import { diffText } from './diffText';
import { compareFlow } from './flow/compare';
import type { ExtractionDocument, ExtractionEngine, FileDates, PageContent } from './engine';
import { IDENTITY, unionRect, type Rect, type Similarity, type Size } from './geometry';
import { sha256Hex } from './ingest';
import { kindOfPage, pagesToLookAt, recognize, type FileLook } from './kind';
import { languageOf, noLetters, tallyLetters } from './language';
import { mistaken, type Saying } from './lettering';
import { marksChanged } from './marks/changed';
import { fillsChanged, fillsOf, layFill, touchedBy } from './marks/fills';
import { knownOf, type NoteThere } from './marks/known';
import type { LegendMark, MarkSheet } from './marks/legend';
import { readSheet } from './marks/placed';
import { legendForAll, legendPages, poolOf, type Pool } from './marks/pool';
import { titleRank } from './marks/title';
import { tagsChanged } from './marks/tags';
import { changedBefore, type ChangedIndex } from './marks/again';
import { normalizeTexts, type TextEntity } from './normalize';
import { compareSheetNotes } from './notes/sheet';
import { pageSignature, pairPagesByContent, type PageSignature } from './pagePairing';
import { DEFAULT_PARAMS, type PipelineParams } from './params';
import {
  meanScale,
  registerPoints,
  registerRect,
  registerSheets,
  strokesIntoNewFrame,
  uniform,
  unregisterRect,
  type Registration,
} from './registration';
import { inReadingOrder } from './reading';
import { takeRepeats, withRepeats, type Absorbed, type RepeatIndex } from './repeats';
import { findResidual, rasterGrid, setOff } from './residual';
import { withRoom } from './room';
import { normalizeStrokes, type StrokeEntity } from './strokes';
import { placeOf } from './tables/place';
import { compareSheetTables, linesBeside, linesOfTables, readSheets, tablesOfSheets, textBeside, untold, withTitles } from './tables/sheet';
import { withoutUnderlines, type ToldText } from './underline';
import { resolveVisibility, type VisibleContent } from './visibility';
import { wordsNoted, type Drawing, type Word } from './where/drawing';
import { placesOf, withWhere } from './where/place';
import { A_PICTURE, lookAtSheet, sheetNames, type SheetLook } from './where/sheets';
import {
  REPORT_FORMAT,
  REPORT_VERSION,
  suggestedMode,
  type ChangeItem,
  type CompareMode,
  type FileReport,
  type PageReport,
  type Recognized,
  type Report,
} from './report';

export interface PipelineFile {
  name: string;
  /** Ownership passes to the pipeline (the engine may transfer the buffer). */
  bytes: Uint8Array;
}

export interface PipelineDeps {
  engine: ExtractionEngine;
  tool: { name: string; version: string };
  now: () => Date;
  params?: PipelineParams;
  /**
   * How to compare; page against page if not given. 'auto': as the files
   * look (see kind.ts), and the report says what they were taken for.
   */
  mode?: CompareMode | 'auto';
}

export interface PipelineHooks {
  /** Flowing text: called for every page read, of both files together. */
  onRead?(done: number, total: number): void;
  /** Called once both files are open, before anything is read: when each says it was made and changed. */
  onOpen?(dates: { old: FileDates; new: FileDates }): void;
  /**
   * Mode 'auto': called once it is known what the files are taken for, before
   * they are compared. Once more where flowing text turned out to be sheets
   * full of lines between the pages that were looked at.
   */
  onKind?(recognized: Recognized): void;
  /**
   * Mode 'auto', where the tool cannot tell (`sure` is false): asked how to
   * compare, and the files are compared as answered. Without it they are
   * compared page by page, which leaves nothing out.
   */
  onUnsure?(recognized: Recognized): Promise<CompareMode>;
  /** Called once the pages have been paired, before any is compared. */
  onStart?(pairs: readonly PagePair[]): void;
  /**
   * Called once per page pair, in order, as soon as that pair is done: the
   * items that are new on it; the ids of the items of the pages before it
   * that it has too (see ChangeItem.repeats); and the items of those pages
   * that are from now on part of another (see takeRepeats).
   */
  onPage?(page: PageReport, items: ChangeItem[], repeated: string[], absorbed: Absorbed[]): void;
}

const unreviewed = () => ({ status: 'unreviewed' as const, note: '' });
const attrs = (t: TextEntity) => ({ size: t.size, angle: t.angle });

/**
 * The rules of the tables set anew, each old one as it lies on the new sheet
 * with the one it is there. A table need not be at the scale the drawing
 * beside it is at: a rule as wide as it was before is drawn with the same pen.
 */
function rulesIntoNewFrame(rules: readonly (readonly [StrokeEntity, StrokeEntity])[], r: Registration): [StrokeEntity, StrokeEntity][] {
  const older = strokesIntoNewFrame(rules.map(([was]) => was), r);
  return rules.map(([{ width }, now], n) => {
    const was = older[n]!;
    return [Math.abs(width - now.width) < Math.abs(was.width - now.width) ? { ...was, width } : was, now];
  });
}

const roundTo = (value: number, digits: number) => {
  const f = 10 ** digits;
  const rounded = Math.round(value * f) / f;
  return rounded === 0 ? 0 : rounded;
};

/**
 * The one scale and shift that comes closest to a registration over a page:
 * what the two pages are shown and their pictures compared under.
 */
function shownUnder(r: Registration, page: { width: number; height: number }): Similarity {
  const scale = roundTo((r.scaleX + r.scaleY) / 2, 6);
  return {
    scale,
    dx: roundTo(r.dx + ((r.scaleX - scale) * page.width) / 2, 4),
    dy: roundTo(r.dy + ((r.scaleY - scale) * page.height) / 2, 4),
  };
}

/** `at`: where it is on the new page, to put them in order; `lines`: those that changed, to find the same change again. */
type Draft = Omit<ChangeItem, 'id'> & { at: Rect; lines?: StrokeGroup['lines'] };

/** How many texts and paths a page holds, seen or not. */
const objectCount = (content: { texts: unknown[]; paths: unknown[] }) =>
  content.texts.length + content.paths.length;

async function comparePage(
  pageIndex: number,
  older: ExtractionDocument,
  newer: ExtractionDocument,
  oldPage: number,
  newPage: number,
  params: PipelineParams,
  warnings: string[],
  legends: Record<'old' | 'new', (page: number) => Promise<Pool>>,
): Promise<{ page: PageReport; drafts: Draft[]; looks: { old: SheetLook; new: SheetLook }; texts: readonly TextEntity[] }> {
  // extract → visibility → normalize
  const [oldContent, newContent] = await Promise.all([
    older.extract(oldPage),
    newer.extract(newPage),
  ]);
  for (const [side, content] of [['old', oldContent], ['new', newContent]] as const) {
    if (content.unplacedTexts > 0) {
      warnings.push(
        `page ${pageIndex + 1} (${side}): for ${content.unplacedTexts} text runs it could not be ` +
          `determined how they were painted; they are treated as visible`,
      );
    }
  }
  const oldSize = older.pages[oldPage]!;
  const newSize = newer.pages[newPage]!;
  const see = (content: PageContent, size: Size, unread: ReadonlySet<Saying>) =>
    resolveVisibility(content, params.visibility, { unread, isPicture: imageShare(content.images, size) >= A_PICTURE });
  const lay = (unread: { old: ReadonlySet<Saying>; new: ReadonlySet<Saying> }) => {
    const oldVisible = see(oldContent, oldSize, unread.old);
    const newVisible = see(newContent, newSize, unread.new);
    const allOldTexts = normalizeTexts(oldVisible.texts, params.normalize);
    const allNewTexts = normalizeTexts(newVisible.texts, params.normalize);
    const oldStrokes = normalizeStrokes(oldVisible.strokes, params.strokes);
    const newStrokes = normalizeStrokes(newVisible.strokes, params.strokes);

    // the tables on the sheets, and which of them both have
    const read = readSheets(
      { page: oldPage, size: oldSize, texts: oldVisible.texts, strokes: oldVisible.strokes },
      { page: newPage, size: newSize, texts: newVisible.texts, strokes: newVisible.strokes },
      params,
    );
    // As the tables read them: a text over two cells of one is two.
    const { sheet: oldSheet } = read.sheets.old;
    const { sheet: newSheet } = read.sheets.new;

    // align: how the old sheet lies on the new one, whatever the rows of a table did
    const texts = textBeside(read);
    const apart = {
      old: { texts: normalizeTexts(texts.old, params.normalize), strokes: linesBeside(read, 'old', oldStrokes, params.tables) },
      new: { texts: normalizeTexts(texts.new, params.normalize), strokes: linesBeside(read, 'new', newStrokes, params.tables) },
    };
    const { alignment, registration } = registerSheets(
      { texts: allOldTexts, strokes: oldStrokes },
      { texts: allNewTexts, strokes: newStrokes },
      read.pairs.length > 0 ? apart : null,
      params.align,
    );
    return { oldVisible, newVisible, allOldTexts, allNewTexts, oldStrokes, newStrokes, read, oldSheet, newSheet, apart, alignment, registration };
  };
  // Text whose letters are drawn is read by what the files say it is, and once
  // more without what the letters on the two sheets say against it.
  const first = lay({ old: new Set(), new: new Set() });
  const unread = mistaken(
    { content: oldContent, ...first.oldVisible },
    { content: newContent, ...first.newVisible },
    first.registration,
    params,
  );
  const laid = unread.old.size + unread.new.size > 0 ? lay(unread) : first;
  const { oldVisible, newVisible, allOldTexts, allNewTexts, oldStrokes, newStrokes, read, oldSheet, newSheet, apart, alignment, registration } = laid;
  const refined =
    registration.scaleX !== alignment.transform.scale ||
    registration.scaleY !== alignment.transform.scale ||
    registration.dx !== alignment.transform.dx ||
    registration.dy !== alignment.transform.dy;
  const transform = refined ? shownUnder(registration, oldSize) : alignment.transform;
  // The figures that lie elsewhere on it than it does: each by itself.
  const apartFrom = figuresApart(apart.old, apart.new, registration, params);
  const areasOf = (side: 'old' | 'new') =>
    placedAreas(
      apartFrom.map((figure) => figure[side]),
      side === 'old' ? { strokes: oldStrokes, texts: allOldTexts } : { strokes: newStrokes, texts: allNewTexts },
      side === 'old' ? oldSize : newSize,
      params.align,
    );
  const areas = apartFrom.length > 0 ? { old: areasOf('old'), new: areasOf('new') } : { old: [], new: [] };
  const placedApart = apartFrom.map(({ registration: r }, n) => ({ registration: r, old: areas.old[n]!, new: areas.new[n]! }));
  const layers = layersOf(apartFrom, registration);

  // diff. The tables both sheets have, cell by cell; the notes, by what they
  // say; everything else where it lies.
  const tables = tablesOfSheets(read, registration, params);
  const cells = compareSheetTables(tables, oldSheet, newSheet, registration, params);
  const without = <T,>(texts: readonly T[], aside: ReadonlySet<T>) => (aside.size === 0 ? texts : texts.filter((text) => !aside.has(text)));
  const beside = { old: without(oldSheet.texts, tables.aside.old), new: without(newSheet.texts, tables.aside.new) };
  const notes = compareSheetNotes({ ...oldSheet, texts: beside.old }, { ...newSheet, texts: beside.new }, registration, params);
  const placed = { old: without(beside.old, notes.aside.old), new: without(beside.new, notes.aside.new) };
  const oldTexts = placed.old === oldVisible.texts ? allOldTexts : normalizeTexts(placed.old, params.normalize);
  const newTexts = placed.new === newVisible.texts ? allNewTexts : normalizeTexts(placed.new, params.normalize);
  const oldInNew = layers.texts(oldTexts);
  // Where the alignment moved the old page, both it and the page as it was
  // are compared: not everything on a sheet moves with the drawing.
  const transformed =
    apartFrom.length > 0 ||
    registration.scaleX !== 1 || registration.scaleY !== 1 || registration.dx !== 0 || registration.dy !== 0;
  const diff = diffText(
    oldInNew,
    newTexts,
    Math.hypot(newSize.width, newSize.height),
    params.text,
    transformed ? oldTexts : oldInNew,
  );
  if (diff.gate !== null) {
    warnings.push(
      `page ${pageIndex + 1}: a large group of identical labels was matched with moves ` +
        `limited to ${diff.gate.toFixed(1)} pt`,
    );
  }

  const ruled = linesOfTables(cells.ruledAnew, tables, oldStrokes, newStrokes, registration, params);
  const { old: oldLines, new: newLines } = ruled.left;
  const oldStrokesInNew = layers.strokes(oldLines);
  const strokeDiff = diffStrokes(
    oldStrokesInNew,
    newLines,
    Math.hypot(newSize.width, newSize.height),
    params.strokes,
    {
      original: transformed ? oldLines : oldStrokesInNew,
      known: rulesIntoNewFrame(ruled.rules, registration),
      texts: { old: transformed ? layers.texts(allOldTexts) : allOldTexts, new: allNewTexts },
    },
  );
  if (strokeDiff.gate !== null) {
    warnings.push(
      `page ${pageIndex + 1}: a large group of identical strokes was matched with moves ` +
        `limited to ${strokeDiff.gate.toFixed(1)} pt`,
    );
  }

  // Text compared by its place that is in a table all the same (its columns
  // have no names, or it is read as a table on one sheet only) is named by the
  // row and the column it is in: in the new file's table, else the old one's
  // (see tables/place.ts).
  const tableOf = (oldBox: Rect | null, newBox: Rect | null) => {
    const where = (newBox && placeOf(tables.named.new, newBox)) ?? (oldBox && placeOf(tables.named.old, oldBox));
    return where ? { table: where } : {};
  };

  const base = { page: pageIndex, target: 'text' as const, count: 1 };
  const titled = withTitles(cells, diff, notes.items, { old: oldTexts, new: newTexts }, registration);
  let drafts: Draft[] = titled.items.map((item) => ({ page: pageIndex, ...item, review: unreviewed() }));
  // A figure that stands elsewhere is one item, whatever is in it: that has
  // items of its own only where it changed. Framed is what both sheets have of
  // it, so that the two frames are round the same thing.
  for (const { registration: r, same } of apartFrom) {
    const { old: oldBox, new: newBox } = same;
    const scale = Math.round(meanScale(r) * 1000) / 1000;
    drafts.push({ ...base, target: 'stroke', kind: 'moved', count: same.lines, figure: { scale, texts: same.texts.length }, oldValue: null, newValue: null, oldBox, newBox, oldAttrs: null, newAttrs: null, review: unreviewed(), at: newBox });
  }
  const wentAlong = (item: (typeof titled.notes)[number]) =>
    item.kind === 'moved' && !item.relaid && !item.parts && item.oldBox && item.newBox && apartFrom.some((figure, n) => onBothSides(figure.registration, placedApart[n]!, item.oldBox!, item.newBox!, 2 * params.align.inlierTolerance));
  for (const item of titled.notes) if (!wentAlong(item)) drafts.push({ page: pageIndex, ...item, review: unreviewed(), ...tableOf(item.oldBox, item.newBox) });
  for (const [i, j] of diff.changed) {
    drafts.push({
      ...base,
      kind: 'changed',
      oldValue: oldTexts[i]!.text,
      newValue: newTexts[j]!.text,
      oldBox: oldTexts[i]!.bbox,
      newBox: newTexts[j]!.bbox,
      oldAttrs: attrs(oldTexts[i]!),
      newAttrs: attrs(newTexts[j]!),
      review: unreviewed(),
      at: newTexts[j]!.bbox,
      ...tableOf(oldTexts[i]!.bbox, newTexts[j]!.bbox),
    });
  }
  for (const [i, j] of titled.gone.moved) {
    drafts.push({
      ...base,
      kind: 'moved',
      oldValue: oldTexts[i]!.text,
      newValue: newTexts[j]!.text,
      oldBox: oldTexts[i]!.bbox,
      newBox: newTexts[j]!.bbox,
      oldAttrs: attrs(oldTexts[i]!),
      newAttrs: attrs(newTexts[j]!),
      // The same letters, set with other spaces between them.
      ...(oldTexts[i]!.text !== newTexts[j]!.text ? { relaid: true as const } : {}),
      review: unreviewed(),
      at: newTexts[j]!.bbox,
      ...tableOf(oldTexts[i]!.bbox, newTexts[j]!.bbox),
    });
  }
  for (const i of titled.gone.removed) {
    drafts.push({
      ...base,
      kind: 'removed',
      oldValue: oldTexts[i]!.text,
      newValue: null,
      oldBox: oldTexts[i]!.bbox,
      newBox: null,
      oldAttrs: attrs(oldTexts[i]!),
      newAttrs: null,
      review: unreviewed(),
      at: oldInNew[i]!.bbox,
      ...tableOf(oldTexts[i]!.bbox, null),
    });
  }
  for (const j of titled.gone.added) {
    drafts.push({
      ...base,
      kind: 'added',
      oldValue: null,
      newValue: newTexts[j]!.text,
      oldBox: null,
      newBox: newTexts[j]!.bbox,
      oldAttrs: null,
      newAttrs: attrs(newTexts[j]!),
      review: unreviewed(),
      at: newTexts[j]!.bbox,
      ...tableOf(null, newTexts[j]!.bbox),
    });
  }

  // Neighbouring stroke changes of one kind are one item; those told with a
  // table or with the text they underline are none.
  const other = diff.changed.filter(([i, j]) => oldTexts[i]!.text !== newTexts[j]!.text);
  const told: ToldText = {
    old: [...cells.anew.old, ...notes.told.old, ...other.map(([i]) => oldInNew[i]!), ...diff.removed.map((i) => oldInNew[i]!)],
    new: [...cells.anew.new, ...notes.told.new, ...other.map(([, j]) => newTexts[j]!), ...diff.added.map((j) => newTexts[j]!)],
    moved: [...notes.told.moved, ...diff.moved.map(([i, j]) => [oldInNew[i]!, newTexts[j]!] as const)],
  };
  // What the tool can say of them by itself, by the marks the sheets explain
  // (see marks/changed.ts) and by the notes that went (see marks/known.ts).
  // The old sheet's marks are read as it lies in its own file, and found as it
  // lies on the new one.
  const oldFills = fillsOf(oldContent, params.marks);
  const newFills = fillsOf(newContent, params.marks);
  const laidOut = { registration, apart: placedApart };
  const oldFillsInNew = transformed ? oldFills.map((fill) => layFill(layerAt(laidOut, 'old', fill.box), fill)) : oldFills;
  const filled = fillsChanged(oldFillsInNew, newFills);
  const strokesLeft = untold(strokeDiff.changes, cells.put, params);
  // Those of the other sheets are only asked for where there is anything they could say.
  const isDrawn = strokesLeft.length > 0 || filled.old.length > 0 || filled.new.length > 0;
  const [oldPool, newPool] = isDrawn ? await Promise.all([legends.old(oldPage), legends.new(newPage)]) : [[], []];
  const oldMarks = { lines: oldStrokes, texts: allOldTexts, fills: oldFills };
  const marked = {
    old: transformed ? readSheet({ lines: layers.strokes(oldStrokes), texts: layers.texts(allOldTexts), fills: oldFillsInNew }, params.marks, { asFiled: oldMarks, pool: oldPool }) : readSheet(oldMarks, params.marks, { pool: oldPool }),
    new: readSheet({ lines: newStrokes, texts: allNewTexts, fills: newFills }, params.marks, { pool: newPool }),
  };
  const noted = new Map<NoteThere, Draft>();
  for (const draft of drafts) {
    const { target, kind, oldValue, newValue, oldBox, newBox, relaid, oldAttrs, newAttrs } = draft;
    const size = newAttrs?.size ?? oldAttrs?.size;
    if (target !== 'text' || kind === 'unexplained' || relaid || size === undefined) continue;
    noted.set({ kind, text: (newValue ?? oldValue)!, old: oldBox && registerRect(layerAt(laidOut, 'old', oldBox), oldBox), new: newBox, size }, draft);
  }
  const symbols = marksChanged({ strokes: strokesLeft, texts: [...noted.keys()], fills: filled }, marked, params.marks);
  const backFrom = layers.back(oldLines, oldStrokesInNew);
  for (const { kind, known, was, now, lines, texts, fills } of symbols.marks) {
    const here = texts.map((text) => noted.get(text)!);
    if (lines.was.length + lines.now.length + fills.length === 0 && here.length === 1) {
      // Only what is written in it is another, or it is a character itself: that is said, and what it makes of the mark.
      here[0]!.known = known;
      continue;
    }
    for (const text of texts) noted.delete(text);
    const gone = new Set(here);
    drafts = drafts.filter((draft) => !gone.has(draft));
    const [before, after] = [lines.was.length, lines.now.length];
    drafts.push({
      page: pageIndex,
      target: 'stroke',
      kind,
      count: Math.max(1, kind === 'removed' ? before : after),
      ...(kind === 'changed' && before !== after && before > 0 && after > 0 ? { oldCount: before } : {}),
      oldValue: null,
      newValue: null,
      oldBox: was && unregisterRect(backFrom(was), was),
      newBox: now,
      oldAttrs: null,
      newAttrs: null,
      known,
      review: unreviewed(),
      at: (now ?? was)!,
      lines,
    });
  }
  // …and a number with the outline round it: in one item, whatever is written in it.
  const others = [...noted].filter(([, draft]) => !draft.known && !draft.table && !draft.context && !draft.parts).map(([text]) => text);
  const outlined = tagsChanged({ ...symbols, texts: others }, params.marks);
  for (const { texts, was, now } of outlined.tags) {
    const [first, ...rest] = texts.map((text) => noted.get(text)!) as [Draft, ...Draft[]];
    const joined = (side: 'oldValue' | 'newValue') => (first[side] === null ? null : [first, ...rest].map((draft) => draft[side]).join(' '));
    Object.assign(first, { oldValue: joined('oldValue'), newValue: joined('newValue'), oldBox: was && unregisterRect(backFrom(was), was), newBox: now, at: (now ?? was)! });
    const gone = new Set(rest);
    if (rest.length > 0) drafts = drafts.filter((draft) => !gone.has(draft));
    for (const text of texts) noted.delete(text);
    noted.set({ ...texts[0]!, text: (first.newValue ?? first.oldValue)!, old: was, new: now }, first);
  }
  const notesThere = [...noted.keys()];
  const lines = withoutUnderlines(outlined.strokes, told, { old: oldStrokesInNew, new: newLines }, params);
  // The filled head of an arrow, and what else is filled and touches lines that changed, is told with them.
  const heads = { was: outlined.fills.old.map(({ box }) => box), now: outlined.fills.new.map(({ box }) => box) };
  const withHeads: Rect[] = [];
  for (const group of groupStrokeChanges(lines, params.strokes)) {
    const known = knownOf({ kind: group.kind, ...group.lines }, marked, notesThere, params.marks);
    const [was, now] = (['was', 'now'] as const).map((side) => {
      const touching = touchedBy(group.lines[side], heads[side], params.strokes.groupDistance);
      withHeads.push(...touching);
      return group[side] && touching.reduce(unionRect, group[side]);
    }) as [Rect | null, Rect | null];
    drafts.push({
      page: pageIndex,
      target: 'stroke',
      kind: group.kind,
      count: group.count,
      ...(group.oldCount === undefined ? {} : { oldCount: group.oldCount }),
      oldValue: null,
      newValue: null,
      oldBox: was && unregisterRect(backFrom(was), was),
      newBox: now,
      oldAttrs: null,
      newAttrs: null,
      ...(known ? { known } : {}),
      review: unreviewed(),
      at: (now ?? was)!,
      lines: group.lines,
    });
  }

  // residual: both pictures in the new page's frame, on a raster that covers
  // both sheets. What the items above account for is let go.
  // The old picture is drawn exactly as the old page was registered.
  const bounds = unionRect(
    { x: 0, y: 0, ...newSize },
    registerRect(registration, { x: 0, y: 0, ...oldSize }),
  );
  const grid = { ...rasterGrid(bounds, params.residual), x: bounds.x, y: bounds.y };
  const oldAs = (r: Registration) =>
    older.rasterize(
      {
        pageIndex: oldPage,
        scale: grid.scale * r.scaleX,
        scaleY: grid.scale * r.scaleY,
        x: (bounds.x - r.dx) / r.scaleX,
        y: (bounds.y - r.dy) / r.scaleY,
      },
      grid.width,
      grid.height,
    );
  const [oldAll, newPixels] = await Promise.all([
    oldAs(registration),
    newer.rasterize(
      { pageIndex: newPage, scale: grid.scale, x: bounds.x, y: bounds.y },
      grid.width,
      grid.height,
    ),
  ]);
  // …and each figure that lies elsewhere as that was.
  const oldPixels = apartFrom.length > 0 ? new Uint8ClampedArray(oldAll) : oldAll;
  putApart(oldPixels, grid, registration, placedApart, 'cut');
  for (const figure of placedApart) putApart(oldPixels, grid, registration, [figure], await oldAs(figure.registration));
  const rects: Rect[] = [...cells.rects, ...notes.rects, ...symbols.marks.flatMap(({ fills }) => fills), ...outlined.tags.flatMap(({ fills }) => fills), ...withHeads];
  // What stayed on the sheet is drawn elsewhere in the aligned old picture:
  // that difference is accounted for as well.
  for (const [i, j] of [...diff.changed, ...diff.moved, ...diff.kept]) {
    rects.push(oldInNew[i]!.bbox, newTexts[j]!.bbox);
  }
  for (const i of diff.removed) rects.push(oldInNew[i]!.bbox);
  for (const j of diff.added) rects.push(newTexts[j]!.bbox);
  // The same text in the same place and style, set a little otherwise (its
  // letters wider or narrower, a fraction of a point off: another font's
  // widths, a file put out again): within its box, the same ink drawn a little
  // way off is no difference (see setOff). Another colour still is: the text
  // comparison does not read colours.
  const shifted: { box: Rect; reach: number }[] = [];
  for (const [a, b] of [...diff.unchanged.map(([i, j]) => [oldInNew[i]!.bbox, newTexts[j]!.bbox] as const), ...cells.same, ...notes.same]) {
    const reach = setOff(a, b, grid.scale, params.residual);
    if (reach > params.residual.shiftTolerance) shifted.push({ box: unionRect(a, b), reach });
  }
  const strokes: { pts: readonly number[]; width: number; margin?: number }[] = [];
  for (const change of [...strokeDiff.changes, ...strokeDiff.kept]) {
    if (change.was) strokes.push({ pts: change.was, width: change.width });
    if (change.now) strokes.push({ pts: change.now, width: change.width });
  }
  // Drawn otherwise, but not so that it shows: not to be found again in the
  // pictures. A line that is only a fraction of a point off, as another dot of
  // the printer was the next one, differs no further than a pixel beside it.
  const pixel = params.residual.shiftTolerance / grid.scale;
  for (const { off, ...stroke } of strokeDiff.alike) strokes.push(off === undefined ? stroke : { ...stroke, margin: off + pixel });
  // The lines of a table whose rows or columns stand elsewhere.
  strokes.push(...strokesIntoNewFrame(ruled.taken.old, registration), ...ruled.taken.new);
  // A line thinner than a pixel is drawn a pixel wide. On a sheet that is drawn
  // larger or smaller, that is rounded to a little more here and a little less
  // there, and the one comes out darker than the other: the same line.
  if (registration.scaleX !== 1 || registration.scaleY !== 1) {
    for (const { pts, width } of [...oldStrokesInNew, ...newLines]) if (width * grid.scale <= 1) strokes.push({ pts, width, margin: pixel });
  }
  // The letters that are drawn as lines: where they are the same they lie about
  // as well as lines do (see lettering.ts), and where not, that is told.
  const layered = { registration, apart: placedApart };
  for (const { letters, pen, text } of oldVisible.lettered) {
    if (pen === null) continue;
    const by = layerAt(layered, 'old', text.bbox);
    for (const pts of letters.flat()) strokes.push({ pts: registerPoints(by, pts), width: pen.width * meanScale(by), margin: pixel });
  }
  for (const { letters, pen } of newVisible.lettered) if (pen !== null) for (const pts of letters.flat()) strokes.push({ pts, width: pen.width, margin: pixel });
  // Notes are compared as the sheet lies; in a figure they are drawn as that does.
  for (const { oldBox, newBox } of notes.items) {
    const by = oldBox && layerAt({ registration, apart: placedApart }, 'old', oldBox);
    if (by && by !== registration) rects.push(registerRect(by, oldBox), ...(newBox ? [newBox] : []));
  }
  // The lines of a figure that lies elsewhere fall on other pixels, too.
  for (const { registration: r, old, new: now } of apartFrom) {
    for (const { pts, width } of [...strokesIntoNewFrame([...old.strokes], r), ...now.strokes]) if (width * grid.scale <= 1) strokes.push({ pts, width, margin: pixel });
  }
  const cut = cutByAreas(apartFrom, placedApart, registration, { texts: allOldTexts, strokes: oldStrokes });
  rects.push(...cut.rects);
  for (const { pts, width } of cut.strokes) strokes.push({ pts, width, margin: pixel });
  const residual = findResidual(oldPixels, newPixels, grid, { rects, strokes, shifted }, params);
  for (const region of residual.regions) {
    drafts.push({
      page: pageIndex,
      target: 'region',
      kind: 'unexplained',
      count: 1,
      oldValue: null,
      newValue: null,
      oldBox: unregisterRect(layerAt({ registration, apart: placedApart }, 'new', region.box), region.box),
      newBox: region.box,
      oldAttrs: null,
      newAttrs: null,
      review: unreviewed(),
      at: region.box,
    });
  }

  // Whether anything in a figure that went is told to have changed.
  const layOf = ({ oldBox, newBox }: Draft) => {
    const laid = { registration, apart: placedApart };
    return newBox ? layerAt(laid, 'new', newBox) : oldBox && layerAt(laid, 'old', oldBox);
  };
  const lays = new Set(drafts.filter((item) => item.kind !== 'moved').map(layOf));
  let n = 0;
  for (const item of drafts) if (item.figure && lays.has(apartFrom[n++]!.registration)) item.figure.changed = true;

  const page: PageReport = {
    index: pageIndex,
    old: oldPage,
    new: newPage,
    oldSize,
    newSize,
    transform,
    registration,
    ...(placedApart.length > 0 ? { apart: placedApart } : {}),
    alignment: { method: alignment.method, anchors: alignment.anchors, inliers: alignment.inliers },
    textCount: { old: allOldTexts.length, new: allNewTexts.length },
    strokeCount: { old: oldStrokes.length, new: newStrokes.length },
    imageShare: { old: imageShare(oldContent.images, oldSize), new: imageShare(newContent.images, newSize) },
    pens: { ...strokeDiff.pens, widths: strokeDiff.pens.widths || unread.widths },
    throughText: strokeDiff.throughText,
    hidden: { old: oldVisible.hidden, new: newVisible.hidden },
    residual: {
      scale: grid.scale,
      width: grid.width,
      height: grid.height,
      differing: residual.differing,
      unexplained: residual.unexplained,
    },
  };
  // What the places on the two sheets are called.
  const placesOn = (sheet: Drawing) => once(() => placesOf(sheet, params.where));
  const sheets = {
    old: { size: oldSize, words: [...allOldTexts, ...wordsNoted(notRead(oldContent, oldVisible))], lines: oldStrokes, tables: read.sheets.old.tables },
    new: { size: newSize, words: [...allNewTexts, ...wordsNoted(notRead(newContent, newVisible))], lines: newStrokes, tables: read.sheets.new.tables },
  };
  const places = { old: placesOn(sheets.old), new: placesOn(sheets.new) };
  // In the order they are read, so that ids are stable and the list goes as
  // one reads the sheet: from its top down, figures and columns of notes and
  // tables side by side one after the other.
  const figures = drafts.length > 1 ? places.new().figures.map(({ box }) => box) : [];
  const parts = [...figures, ...notes.places, ...read.sheets.new.tables.map((table) => table.box)];
  const letter = median(allNewTexts.map((text) => text.size));
  const ordered = inReadingOrder(drafts, parts, params.notes.column * letter);
  return {
    page,
    drafts: withWhere(withRoom(ordered, newSize, allNewTexts, newStrokes, params.room), places, params.where),
    // What tells how each sheet is called, once every sheet of its file has been read (see sheetNames).
    looks: {
      old: lookAtSheet({ ...sheets.old, words: wordsWritten(oldContent, oldVisible, params) }, wordsUnseen(oldContent, oldSize, params)),
      new: lookAtSheet({ ...sheets.new, words: wordsWritten(newContent, newVisible, params) }, wordsUnseen(newContent, newSize, params)),
    },
    texts: allNewTexts,
  };
}

/** What AutoCAD noted of the letters on a sheet that was not taken for text. */
const notRead = ({ noted }: PageContent, { lettered }: VisibleContent) => {
  const read = new Set(lettered.map(({ saying }) => saying));
  return noted?.filter((note) => !read.has(note));
};

/** The words of a sheet as its file has them, each kind by itself: what a sheet is called does not hang on what the other one says. */
function wordsWritten(content: PageContent, { texts, lettered }: VisibleContent, params: PipelineParams): Word[] {
  const drawn = new Set(lettered.map(({ text }) => text));
  return [...normalizeTexts(texts.filter((text) => !drawn.has(text)), params.normalize), ...wordsNoted(content.noted)];
}

/**
 * What a file says is written on a sheet whose letters are drawn as shapes:
 * text that is not painted (MicroStation puts it under its plots, so that the
 * sheet can be searched). Here it is read for what the sheet is called; for
 * how it is compared see lettering.ts. Not on a page that is a
 * picture: there it is what a machine read off a scan, with its mistakes.
 */
function wordsUnseen(content: Awaited<ReturnType<ExtractionDocument['extract']>>, size: { width: number; height: number }, params: PipelineParams): Word[] {
  if (imageShare(content.images, size) >= A_PICTURE) return [];
  return normalizeTexts(
    content.texts.filter((text) => text.invisible && text.layerOn),
    params.normalize,
  );
}

/** The same of a page that only one file has: it is one of the sheets of its file all the same. */
async function lookAtPage(doc: ExtractionDocument, index: number, params: PipelineParams): Promise<SheetLook> {
  const content = await doc.extract(index);
  const visible = resolveVisibility(content, params.visibility);
  const size = doc.pages[index]!;
  const sheet = { page: index, size, texts: visible.texts, strokes: visible.strokes };
  return lookAtSheet(
    {
      size,
      words: [...normalizeTexts(visible.texts, params.normalize), ...wordsNoted(content.noted)],
      lines: normalizeStrokes(visible.strokes, params.strokes),
      tables: readSheets(sheet, sheet, params).sheets.old.tables,
    },
    wordsUnseen(content, size, params),
  );
}

/** Reads something when it is first asked for, and once. */
function once<T>(read: () => T): () => T {
  let kept: { value: T } | null = null;
  return () => (kept ??= { value: read() }).value;
}

/** The one in the middle; 0 of none. */
const median = (values: readonly number[]) => [...values].sort((a, b) => a - b)[values.length >> 1] ?? 0;

/** What the marks of a legend are read from, of a sheet by itself. */
async function sheetWithLegend(doc: ExtractionDocument, index: number, params: PipelineParams): Promise<MarkSheet> {
  const content = await doc.extract(index);
  const visible = resolveVisibility(content, params.visibility, { unread: new Set(), isPicture: imageShare(content.images, doc.pages[index]!) >= A_PICTURE });
  return { lines: normalizeStrokes(visible.strokes, params.strokes), texts: normalizeTexts(visible.texts, params.normalize), fills: fillsOf(content, params.marks) };
}

/** What the other sheets of a file explain, for each of its sheets: each is read when it is first asked, and once. */
function legendsOf(doc: ExtractionDocument, ranks: readonly number[], params: PipelineParams): (page: number) => Promise<Pool> {
  const read = new Map<number, Promise<LegendMark[]>>();
  const legendAt = (page: number) => {
    const known = read.get(page) ?? sheetWithLegend(doc, page, params).then((sheet) => legendForAll(sheet, params.marks));
    read.set(page, known);
    return known;
  };
  const [asked, looked] = params.marks.legends;
  return async (page) => {
    const legends: LegendMark[][] = [];
    for (const other of legendPages(ranks, page).slice(0, looked)) {
      const legend = await legendAt(other);
      if (legend.length > 0) legends.push(legend);
      if (legends.length === asked) break;
    }
    return poolOf(legends, params.marks);
  };
}

/** What tells two changes apart that are drawn alike: the marks they are, and what is written in them. */
const saidOf = ({ target, known, oldValue, newValue }: Pick<ChangeItem, 'target' | 'known' | 'oldValue' | 'newValue'>): string =>
  JSON.stringify([known?.mark ?? null, known?.turn ?? null, known?.flipped ?? null, target === 'text' ? [oldValue, newValue] : null]);

/** What the pairing needs of a page: what to recognise it by, and how much is on it; and whether it says that a legend is on it. */
interface Surveyed {
  signature: PageSignature;
  objects: number;
  legend: number;
}

const surveyOf = (content: PageContent, params: PipelineParams): Surveyed => ({
  signature: pageSignature(content),
  objects: objectCount(content),
  legend: titleRank(normalizeTexts(content.texts, params.normalize)),
});

/**
 * Reads every page once, for what the pairing needs to recognise it by.
 * Nothing of the content is kept: a page is read again when it is compared.
 * `known`: the pages that were read for it already (see lookAtFile).
 */
async function surveyPages(
  doc: ExtractionDocument,
  params: PipelineParams,
  known: ReadonlyMap<number, Surveyed> = new Map(),
): Promise<{ signatures: PageSignature[]; objects: number; legends: number[] }> {
  const signatures: PageSignature[] = [];
  const legends: number[] = [];
  let objects = 0;
  for (let i = 0; i < doc.pages.length; i++) {
    const page = known.get(i) ?? surveyOf(await doc.extract(i), params);
    signatures.push(page.signature);
    legends.push(page.legend);
    objects += page.objects;
  }
  return { signatures, objects, legends };
}

/**
 * What a file looks like, from some of its pages (see kind.ts), and what the
 * pairing needs of those pages, so that none of them is read for it again.
 */
async function lookAtFile(
  doc: ExtractionDocument,
  params: PipelineParams,
): Promise<{ look: FileLook; surveyed: Map<number, Surveyed> }> {
  const look: FileLook = { prose: 0, laid: 0 };
  const surveyed = new Map<number, Surveyed>();
  for (const index of pagesToLookAt(doc.pages.length, params.kind.pages)) {
    const content = await doc.extract(index);
    surveyed.set(index, surveyOf(content, params));
    const kind = kindOfPage(content, doc.pages[index]!, params);
    if (kind !== 'thin') look[kind]++;
  }
  return { look, surveyed };
}

/**
 * ingest → pair the pages → extract → visibility → normalize → align → diff →
 * residual → report, for two files. As flowing text (`deps.mode`): ingest →
 * extract → visibility → furniture → stream → diff → moves → sentences →
 * report; see flow/compare.ts.
 * Pure apart from the injected engine and clock; runs in a Worker and in Node.
 */
export async function runPipeline(
  older: PipelineFile,
  newer: PipelineFile,
  deps: PipelineDeps,
  hooks: PipelineHooks = {},
): Promise<Report> {
  const params = deps.params ?? DEFAULT_PARAMS;

  // ingest: hash first, because opening hands the bytes over to the engine.
  const [oldInfo, newInfo] = await Promise.all(
    [older, newer].map(async (file) => ({
      name: file.name,
      sha256: await sha256Hex(file.bytes),
      byteLength: file.bytes.byteLength,
    })),
  );
  const oldDoc = await deps.engine.open(older.bytes);
  let newDoc: ExtractionDocument;
  try {
    newDoc = await deps.engine.open(newer.bytes);
  } catch (error) {
    await oldDoc.close();
    throw error;
  }

  try {
    const head = {
      format: REPORT_FORMAT,
      formatVersion: REPORT_VERSION,
      tool: deps.tool,
      params,
    } as const;
    const fileReport = (info: typeof oldInfo, doc: ExtractionDocument, imageOnly: boolean): FileReport => ({
      ...info!,
      pageCount: doc.pages.length,
      created: doc.dates.created,
      modified: doc.dates.modified,
      imageOnly,
    });
    hooks.onOpen?.({ old: oldDoc.dates, new: newDoc.dates });
    const warnings: string[] = [];

    // How to compare: as told, or as the files look.
    let mode: CompareMode = deps.mode === 'flow' ? 'flow' : 'fixed';
    let recognized: Recognized | null = null;
    let looked: { old: ReadonlyMap<number, Surveyed>; new: ReadonlyMap<number, Surveyed> } | null = null;
    if (deps.mode === 'auto') {
      const [oldLook, newLook] = await Promise.all([lookAtFile(oldDoc, params), lookAtFile(newDoc, params)]);
      recognized = recognize([oldLook.look, newLook.look], params.kind);
      looked = { old: oldLook.surveyed, new: newLook.surveyed };
      ({ mode } = recognized);
      hooks.onKind?.(recognized);
      if (!recognized.sure && hooks.onUnsure) mode = await hooks.onUnsure(recognized);
    }

    if (mode === 'flow') {
      const flow = await compareFlow(oldDoc, newDoc, params, () => deps.now().getTime(), hooks.onRead);
      if (flow) {
        const report: Report = {
          ...head,
          createdAt: deps.now().toISOString(),
          mode: 'flow',
          ...(recognized && { recognized }),
          compared: { text: true, strokes: false, pixels: false },
          files: { old: fileReport(oldInfo, oldDoc, false), new: fileReport(newInfo, newDoc, false) },
          pages: [],
          flow: flow.flow,
          items: flow.items,
          warnings: flow.warnings,
        };
        // Taken for flowing text by the pages that were looked at, and read through,
        // most pages are full of lines or have no text: the two do not agree, so the
        // tool does not know. Nobody chose flowing text here, and it leaves those out.
        if (!recognized?.sure || suggestedMode(report)?.mode !== 'fixed') return report;
        recognized = { mode: 'fixed', sure: false };
        hooks.onKind?.(recognized);
        if ((await hooks.onUnsure?.(recognized)) === 'flow') return { ...report, recognized };
      } else {
        warnings.push(
          'one of the files holds no text, so the two cannot be compared as flowing text; ' +
            'they were compared page by page instead',
        );
      }
    }
    const chosen = recognized ? { recognized } : {};

    // Which page is which: by what is on them, since a revised set of sheets
    // seldom keeps every sheet at its old page number.
    const [oldSurvey, newSurvey] = await Promise.all([surveyPages(oldDoc, params, looked?.old), surveyPages(newDoc, params, looked?.new)]);
    const pairs = pairPagesByContent(oldSurvey.signatures, newSurvey.signatures, params.pairing);
    hooks.onStart?.(pairs);

    const pages: PageReport[] = [];
    const items: ChangeItem[] = [];
    // The same change at the same place on several pages is one item (see repeats.ts).
    const repeats: RepeatIndex = new Map();
    // Lines that changed just as others did, on any page (see marks/again.ts).
    const changed: ChangedIndex = new Map();
    const letters = noLetters();
    const legends = { old: legendsOf(oldDoc, oldSurvey.legends, params), new: legendsOf(newDoc, newSurvey.legends, params) };
    // Texts and paths per file, to tell a file that is nothing but pictures.
    const objects = { old: oldSurvey.objects, new: newSurvey.objects };

    // What each sheet has by its edges, by its page in its file: the number and the title of a sheet are told by all of them together.
    const looks = { old: oldDoc.pages.map((): SheetLook | null => null), new: newDoc.pages.map((): SheetLook | null => null) };

    for (const [index, pair] of pairs.entries()) {
      let page: PageReport;
      let drafts: Draft[];
      if (pair.old !== null && pair.new !== null) {
        const compared = await comparePage(
          index,
          oldDoc,
          newDoc,
          pair.old,
          pair.new,
          params,
          warnings,
          legends,
        );
        ({ page, drafts } = compared);
        looks.old[pair.old] = compared.looks.old;
        looks.new[pair.new] = compared.looks.new;
        tallyLetters(letters, compared.texts);
      } else {
        // A page only one file has: the whole page is one added / removed item.
        const oldSize = pair.old !== null ? oldDoc.pages[pair.old]! : null;
        const newSize = pair.new !== null ? newDoc.pages[pair.new]! : null;
        const whole = (size: typeof oldSize) =>
          size ? { x: 0, y: 0, width: size.width, height: size.height } : null;
        if (pair.old !== null) looks.old[pair.old] = await lookAtPage(oldDoc, pair.old, params);
        if (pair.new !== null) looks.new[pair.new] = await lookAtPage(newDoc, pair.new, params);
        page = {
          index,
          old: pair.old,
          new: pair.new,
          oldSize,
          newSize,
          transform: IDENTITY,
          registration: uniform(IDENTITY),
          alignment: { method: 'none', anchors: 0, inliers: 0 },
          textCount: { old: 0, new: 0 },
          strokeCount: { old: 0, new: 0 },
          imageShare: { old: 0, new: 0 },
          hidden: { old: { texts: 0, strokes: 0 }, new: { texts: 0, strokes: 0 } },
          residual: null,
        };
        drafts = [
          {
            page: index,
            kind: newSize ? 'added' : 'removed',
            target: 'page',
            count: 1,
            oldValue: null,
            newValue: null,
            oldBox: whole(oldSize),
            newBox: whole(newSize),
            oldAttrs: null,
            newAttrs: null,
            review: unreviewed(),
            at: (whole(newSize) ?? whole(oldSize))!,
          },
        ];
      }

      // Every change of the page has its id, also one that turns out to be
      // the same change as on the pages before: ids do not depend on that.
      const numbered = drafts.map(({ at: _at, lines, ...item }, n) => {
        const id = `p${index + 1}-${n + 1}`;
        const first = lines && changedBefore(changed, id, item.kind, lines, saidOf(item), params.marks);
        return { id, ...item, ...(first ? { alike: first } : {}) };
      });
      const { kept, repeated, absorbed } = takeRepeats(repeats, index, numbered, params.repeat);

      pages.push(page);
      items.push(...kept);
      hooks.onPage?.(page, kept, repeated, absorbed);
    }

    // What each sheet is called on its own paper: known only now, with every sheet of both files read.
    const names = { old: sheetNames(looks.old, oldInfo!.name), new: sheetNames(looks.new, newInfo!.name) };
    const named = pages.map((page): PageReport => {
      const [was, now] = [page.old === null ? null : names.old[page.old], page.new === null ? null : names.new[page.new]];
      return was || now ? { ...page, sheet: { ...(was ? { old: was } : {}), ...(now ? { new: now } : {}) } } : page;
    });

    const language = languageOf(letters);
    return {
      ...head,
      createdAt: deps.now().toISOString(),
      mode: 'fixed',
      ...chosen,
      compared: { text: true, strokes: true, pixels: true },
      files: {
        old: fileReport(oldInfo, oldDoc, objects.old === 0),
        new: fileReport(newInfo, newDoc, objects.new === 0),
      },
      pages: named,
      ...(language ? { language } : {}),
      items: withRepeats(items, repeats, params.repeat),
      warnings,
    };
  } finally {
    await Promise.all([oldDoc.close(), newDoc.close()]);
  }
}
