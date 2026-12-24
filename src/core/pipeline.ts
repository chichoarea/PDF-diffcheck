import { imageShare } from './imageShare';
import type { PagePair } from './align';
import { diffStrokes, groupStrokeChanges } from './diffStrokes';
import { diffText } from './diffText';
import { compareFlow } from './flow/compare';
import type { ExtractionDocument, ExtractionEngine, FileDates } from './engine';
import { IDENTITY, unionRect, type Rect, type Similarity } from './geometry';
import { sha256Hex } from './ingest';
import { kindOfPage, pagesToLookAt, recognize, type FileLook } from './kind';
import { normalizeTexts, type TextEntity } from './normalize';
import { compareSheetNotes } from './notes/sheet';
import { pageSignature, pairPagesByContent, type PageSignature } from './pagePairing';
import { DEFAULT_PARAMS, type PipelineParams } from './params';
import {
  applyRegistration,
  meanScale,
  registerRect,
  registerSheets,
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
import { resolveVisibility } from './visibility';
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

/** Old entities expressed in the new page's coordinates. */
function intoNewFrame(items: readonly TextEntity[], r: Registration): TextEntity[] {
  const scale = meanScale(r);
  return items.map((item) => ({
    ...item,
    ...applyRegistration(r, item),
    bbox: registerRect(r, item.bbox),
    size: item.size * scale,
  }));
}

/** Old strokes expressed in the new page's coordinates. */
function strokesIntoNewFrame(strokes: readonly StrokeEntity[], r: Registration): StrokeEntity[] {
  const scale = meanScale(r);
  return strokes.map((stroke) => ({
    ...stroke,
    pts: stroke.pts.map((v, i) => (i % 2 === 0 ? v * r.scaleX + r.dx : v * r.scaleY + r.dy)),
    width: stroke.width * scale,
  }));
}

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

type Draft = Omit<ChangeItem, 'id'> & { at: Rect };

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
): Promise<{ page: PageReport; drafts: Draft[]; looks: { old: SheetLook; new: SheetLook } }> {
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
  const oldVisible = resolveVisibility(oldContent, params.visibility);
  const newVisible = resolveVisibility(newContent, params.visibility);
  const allOldTexts = normalizeTexts(oldVisible.texts, params.normalize);
  const allNewTexts = normalizeTexts(newVisible.texts, params.normalize);
  const oldStrokes = normalizeStrokes(oldVisible.strokes, params.strokes);
  const newStrokes = normalizeStrokes(newVisible.strokes, params.strokes);

  // the tables on the sheets, and which of them both have
  const oldSize = older.pages[oldPage]!;
  const newSize = newer.pages[newPage]!;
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
  const refined =
    registration.scaleX !== alignment.transform.scale ||
    registration.scaleY !== alignment.transform.scale ||
    registration.dx !== alignment.transform.dx ||
    registration.dy !== alignment.transform.dy;
  const transform = refined ? shownUnder(registration, oldSize) : alignment.transform;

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
  const oldInNew = intoNewFrame(oldTexts, registration);
  // Where the alignment moved the old page, both it and the page as it was
  // are compared: not everything on a sheet moves with the drawing.
  const transformed =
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
  const oldStrokesInNew = strokesIntoNewFrame(oldLines, registration);
  const strokeDiff = diffStrokes(
    oldStrokesInNew,
    newLines,
    Math.hypot(newSize.width, newSize.height),
    params.strokes,
    {
      original: transformed ? oldLines : oldStrokesInNew,
      known: rulesIntoNewFrame(ruled.rules, registration),
      texts: { old: transformed ? intoNewFrame(allOldTexts, registration) : allOldTexts, new: allNewTexts },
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
  const drafts: Draft[] = titled.items.map((item) => ({ page: pageIndex, ...item, review: unreviewed() }));
  for (const item of titled.notes) drafts.push({ page: pageIndex, ...item, review: unreviewed(), ...tableOf(item.oldBox, item.newBox) });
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
  const lines = withoutUnderlines(untold(strokeDiff.changes, cells.put, params), told, { old: oldStrokesInNew, new: newLines }, params);
  for (const group of groupStrokeChanges(lines, params.strokes)) {
    drafts.push({
      page: pageIndex,
      target: 'stroke',
      kind: group.kind,
      count: group.count,
      ...(group.oldCount === undefined ? {} : { oldCount: group.oldCount }),
      oldValue: null,
      newValue: null,
      oldBox: group.was && unregisterRect(registration, group.was),
      newBox: group.now,
      oldAttrs: null,
      newAttrs: null,
      review: unreviewed(),
      at: (group.now ?? group.was)!,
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
  const [oldPixels, newPixels] = await Promise.all([
    older.rasterize(
      {
        pageIndex: oldPage,
        scale: grid.scale * registration.scaleX,
        scaleY: grid.scale * registration.scaleY,
        x: (bounds.x - registration.dx) / registration.scaleX,
        y: (bounds.y - registration.dy) / registration.scaleY,
      },
      grid.width,
      grid.height,
    ),
    newer.rasterize(
      { pageIndex: newPage, scale: grid.scale, x: bounds.x, y: bounds.y },
      grid.width,
      grid.height,
    ),
  ]);
  const rects: Rect[] = [...cells.rects, ...notes.rects];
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
  const residual = findResidual(oldPixels, newPixels, grid, { rects, strokes, shifted }, params);
  for (const region of residual.regions) {
    drafts.push({
      page: pageIndex,
      target: 'region',
      kind: 'unexplained',
      count: 1,
      oldValue: null,
      newValue: null,
      oldBox: unregisterRect(registration, region.box),
      newBox: region.box,
      oldAttrs: null,
      newAttrs: null,
      review: unreviewed(),
      at: region.box,
    });
  }

  const page: PageReport = {
    index: pageIndex,
    old: oldPage,
    new: newPage,
    oldSize,
    newSize,
    transform,
    registration,
    alignment: { method: alignment.method, anchors: alignment.anchors, inliers: alignment.inliers },
    textCount: { old: allOldTexts.length, new: allNewTexts.length },
    strokeCount: { old: oldStrokes.length, new: newStrokes.length },
    imageShare: { old: imageShare(oldContent.images, oldSize), new: imageShare(newContent.images, newSize) },
    pens: strokeDiff.pens,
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
    old: { size: oldSize, words: [...allOldTexts, ...wordsNoted(oldContent.noted)], lines: oldStrokes, tables: read.sheets.old.tables },
    new: { size: newSize, words: [...allNewTexts, ...wordsNoted(newContent.noted)], lines: newStrokes, tables: read.sheets.new.tables },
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
      old: lookAtSheet(sheets.old, wordsUnseen(oldContent, oldSize, params)),
      new: lookAtSheet(sheets.new, wordsUnseen(newContent, newSize, params)),
    },
  };
}

/**
 * What a file says is written on a sheet whose letters are drawn as shapes:
 * text that is not painted (MicroStation puts it under its plots, so that the
 * sheet can be searched). It is compared nowhere (see resolveVisibility),
 * and read only for what the sheet is called. Not on a page that is a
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

/** What the pairing needs of a page: what to recognise it by, and how much is on it. */
interface Surveyed {
  signature: PageSignature;
  objects: number;
}

const surveyOf = (content: Parameters<typeof pageSignature>[0]): Surveyed => ({
  signature: pageSignature(content),
  objects: objectCount(content),
});

/**
 * Reads every page once, for what the pairing needs to recognise it by.
 * Nothing of the content is kept: a page is read again when it is compared.
 * `known`: the pages that were read for it already (see lookAtFile).
 */
async function surveyPages(
  doc: ExtractionDocument,
  known: ReadonlyMap<number, Surveyed> = new Map(),
): Promise<{ signatures: PageSignature[]; objects: number }> {
  const signatures: PageSignature[] = [];
  let objects = 0;
  for (let i = 0; i < doc.pages.length; i++) {
    const page = known.get(i) ?? surveyOf(await doc.extract(i));
    signatures.push(page.signature);
    objects += page.objects;
  }
  return { signatures, objects };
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
    surveyed.set(index, surveyOf(content));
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
    const [oldSurvey, newSurvey] = await Promise.all([surveyPages(oldDoc, looked?.old), surveyPages(newDoc, looked?.new)]);
    const pairs = pairPagesByContent(oldSurvey.signatures, newSurvey.signatures, params.pairing);
    hooks.onStart?.(pairs);

    const pages: PageReport[] = [];
    const items: ChangeItem[] = [];
    // The same change at the same place on several pages is one item (see repeats.ts).
    const repeats: RepeatIndex = new Map();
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
        );
        ({ page, drafts } = compared);
        looks.old[pair.old] = compared.looks.old;
        looks.new[pair.new] = compared.looks.new;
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
      const numbered = drafts.map(({ at: _at, ...item }, n) => ({
        id: `p${index + 1}-${n + 1}`,
        ...item,
      }));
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
      items: withRepeats(items, repeats, params.repeat),
      warnings,
    };
  } finally {
    await Promise.all([oldDoc.close(), newDoc.close()]);
  }
}
