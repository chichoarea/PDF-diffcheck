import { imageShare } from './imageShare';
import { alignTexts, type PagePair } from './align';
import { diffStrokes, groupStrokeChanges } from './diffStrokes';
import { diffText } from './diffText';
import { compareFlow } from './flow/compare';
import type { ExtractionDocument, ExtractionEngine, FileDates } from './engine';
import { IDENTITY, unionRect, type Rect, type Similarity } from './geometry';
import { sha256Hex } from './ingest';
import { normalizeTexts, type TextEntity } from './normalize';
import { pageSignature, pairPagesByContent, type PageSignature } from './pagePairing';
import { DEFAULT_PARAMS, type PipelineParams } from './params';
import {
  applyRegistration,
  meanScale,
  registerRect,
  registerStrokes,
  uniform,
  unregisterRect,
  type Registration,
} from './registration';
import { takeRepeats, withRepeats, type Absorbed, type RepeatIndex } from './repeats';
import { findResidual, rasterGrid } from './residual';
import { normalizeStrokes, type StrokeEntity } from './strokes';
import { flowRuns } from './flow/runs';
import { findTables } from './tables/grid';
import { namedTables, placeOf } from './tables/place';
import { resolveVisibility } from './visibility';
import {
  REPORT_FORMAT,
  REPORT_VERSION,
  type ChangeItem,
  type CompareMode,
  type FileReport,
  type PageReport,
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
  /** How to compare; page against page if not given. */
  mode?: CompareMode;
}

export interface PipelineHooks {
  /** Flowing text: called for every page read, of both files together. */
  onRead?(done: number, total: number): void;
  /** Called once both files are open, before anything is read: when each says it was made and changed. */
  onOpen?(dates: { old: FileDates; new: FileDates }): void;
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
): Promise<{ page: PageReport; drafts: Draft[] }> {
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
  const oldTexts = normalizeTexts(oldVisible.texts, params.normalize);
  const newTexts = normalizeTexts(newVisible.texts, params.normalize);
  const oldStrokes = normalizeStrokes(oldVisible.strokes, params.strokes);
  const newStrokes = normalizeStrokes(newVisible.strokes, params.strokes);

  // align: from the text for the whole sheet, then finely from the lines
  const oldSize = older.pages[oldPage]!;
  const alignment = alignTexts(oldTexts, newTexts, params.align);
  const registration = registerStrokes(oldStrokes, newStrokes, alignment.transform, params.align);
  const refined =
    registration.scaleX !== alignment.transform.scale ||
    registration.scaleY !== alignment.transform.scale ||
    registration.dx !== alignment.transform.dx ||
    registration.dy !== alignment.transform.dy;
  const transform = refined ? shownUnder(registration, oldSize) : alignment.transform;
  const oldInNew = intoNewFrame(oldTexts, registration);

  // diff
  const newSize = newer.pages[newPage]!;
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

  const oldStrokesInNew = strokesIntoNewFrame(oldStrokes, registration);
  const strokeDiff = diffStrokes(
    oldStrokesInNew,
    newStrokes,
    Math.hypot(newSize.width, newSize.height),
    params.strokes,
    transformed ? oldStrokes : oldStrokesInNew,
  );
  if (strokeDiff.gate !== null) {
    warnings.push(
      `page ${pageIndex + 1}: a large group of identical strokes was matched with moves ` +
        `limited to ${strokeDiff.gate.toFixed(1)} pt`,
    );
  }

  // Text in a table of its sheet is named by the row and the column it is
  // in: in the new file's table, else the old one's (see tables/place.ts).
  const tablesOf = (visible: typeof oldVisible, page: number, size: { width: number; height: number }) =>
    namedTables(findTables(visible.strokes, flowRuns(visible.texts, page), page, size, params.tables));
  const oldTables = tablesOf(oldVisible, oldPage, oldSize);
  const newTables = tablesOf(newVisible, newPage, newSize);
  const tableOf = (oldBox: Rect | null, newBox: Rect | null) => {
    const where = (newBox && placeOf(newTables, newBox)) ?? (oldBox && placeOf(oldTables, oldBox));
    return where ? { table: where } : {};
  };

  const base = { page: pageIndex, target: 'text' as const, count: 1 };
  const drafts: Draft[] = [];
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
  for (const [i, j] of diff.moved) {
    drafts.push({
      ...base,
      kind: 'moved',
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
  for (const i of diff.removed) {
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
  for (const j of diff.added) {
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

  // Neighbouring stroke changes of one kind are one item.
  for (const group of groupStrokeChanges(strokeDiff.changes, params.strokes)) {
    drafts.push({
      page: pageIndex,
      target: 'stroke',
      kind: group.kind,
      count: group.count,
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
  const rects: Rect[] = [];
  // What stayed on the sheet is drawn elsewhere in the aligned old picture:
  // that difference is accounted for as well.
  for (const [i, j] of [...diff.changed, ...diff.moved, ...diff.kept]) {
    rects.push(oldInNew[i]!.bbox, newTexts[j]!.bbox);
  }
  for (const i of diff.removed) rects.push(oldInNew[i]!.bbox);
  for (const j of diff.added) rects.push(newTexts[j]!.bbox);
  const strokes: { pts: readonly number[]; width: number }[] = [];
  for (const change of [...strokeDiff.changes, ...strokeDiff.kept]) {
    if (change.was) strokes.push({ pts: change.was, width: change.width });
    if (change.now) strokes.push({ pts: change.now, width: change.width });
  }
  const residual = findResidual(oldPixels, newPixels, grid, { rects, strokes }, params);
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
    textCount: { old: oldTexts.length, new: newTexts.length },
    strokeCount: { old: oldStrokes.length, new: newStrokes.length },
    imageShare: { old: imageShare(oldContent.images, oldSize), new: imageShare(newContent.images, newSize) },
    hidden: { old: oldVisible.hidden, new: newVisible.hidden },
    residual: {
      scale: grid.scale,
      width: grid.width,
      height: grid.height,
      differing: residual.differing,
      unexplained: residual.unexplained,
    },
  };
  return { page, drafts };
}

/**
 * Reads every page once, for what the pairing needs to recognise it by.
 * Nothing of the content is kept: a page is read again when it is compared.
 */
async function surveyPages(
  doc: ExtractionDocument,
): Promise<{ signatures: PageSignature[]; objects: number }> {
  const signatures: PageSignature[] = [];
  let objects = 0;
  for (let i = 0; i < doc.pages.length; i++) {
    const content = await doc.extract(i);
    signatures.push(pageSignature(content));
    objects += objectCount(content);
  }
  return { signatures, objects };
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

    if (deps.mode === 'flow') {
      const flow = await compareFlow(oldDoc, newDoc, params, () => deps.now().getTime(), hooks.onRead);
      if (flow) {
        return {
          ...head,
          createdAt: deps.now().toISOString(),
          mode: 'flow',
          compared: { text: true, strokes: false, pixels: false },
          files: { old: fileReport(oldInfo, oldDoc, false), new: fileReport(newInfo, newDoc, false) },
          pages: [],
          flow: flow.flow,
          items: flow.items,
          warnings: flow.warnings,
        };
      }
      warnings.push(
        'one of the files holds no text, so the two cannot be compared as flowing text; ' +
          'they were compared page by page instead',
      );
    }

    // Which page is which: by what is on them, since a revised set of sheets
    // seldom keeps every sheet at its old page number.
    const [oldSurvey, newSurvey] = await Promise.all([surveyPages(oldDoc), surveyPages(newDoc)]);
    const pairs = pairPagesByContent(oldSurvey.signatures, newSurvey.signatures, params.pairing);
    hooks.onStart?.(pairs);

    const pages: PageReport[] = [];
    const items: ChangeItem[] = [];
    // The same change at the same place on several pages is one item (see repeats.ts).
    const repeats: RepeatIndex = new Map();
    // Texts and paths per file, to tell a file that is nothing but pictures.
    const objects = { old: oldSurvey.objects, new: newSurvey.objects };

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
      } else {
        // A page only one file has: the whole page is one added / removed item.
        const oldSize = pair.old !== null ? oldDoc.pages[pair.old]! : null;
        const newSize = pair.new !== null ? newDoc.pages[pair.new]! : null;
        const whole = (size: typeof oldSize) =>
          size ? { x: 0, y: 0, width: size.width, height: size.height } : null;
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

      // Reading order, so ids are stable and the list reads top to bottom.
      // Every change of the page has its id, also one that turns out to be
      // the same change as on the pages before: ids do not depend on that.
      drafts.sort((a, b) => a.at.y - b.at.y || a.at.x - b.at.x);
      const numbered = drafts.map(({ at: _at, ...item }, n) => ({
        id: `p${index + 1}-${n + 1}`,
        ...item,
      }));
      const { kept, repeated, absorbed } = takeRepeats(repeats, index, numbered, params.repeat);

      pages.push(page);
      items.push(...kept);
      hooks.onPage?.(page, kept, repeated, absorbed);
    }

    return {
      ...head,
      createdAt: deps.now().toISOString(),
      mode: 'fixed',
      compared: { text: true, strokes: true, pixels: true },
      files: {
        old: fileReport(oldInfo, oldDoc, objects.old === 0),
        new: fileReport(newInfo, newDoc, objects.new === 0),
      },
      pages,
      items: withRepeats(items, repeats, params.repeat),
      warnings,
    };
  } finally {
    await Promise.all([oldDoc.close(), newDoc.close()]);
  }
}
