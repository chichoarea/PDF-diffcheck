import type { PageContent } from './engine';
import type { Size } from './geometry';
import { imageShare } from './imageShare';
import { normalizeTexts, type TextEntity } from './normalize';
import type { KindParams, PipelineParams } from './params';
import type { Recognized } from './report';
import { normalizeStrokes } from './strokes';
import { resolveVisibility } from './visibility';

// Which way two files are to be compared, told from how their pages look, so
// that nobody has to say it before a comparison begins.
//
// What tells running text from a laid-out page is the line: prose is set in
// lines that run on, a drawing, a slide or a form in labels and cells. So a
// page is prose where a good part of its writing stands in long lines, little
// is drawn on it and no picture takes much of it; a file reads as flowing text where nearly all of its
// pages are prose, in both files.
//
// The two mistakes are not alike. Flowing text compares the wording and
// nothing else: a drawing compared so loses every change of a line or a
// picture, and nothing in the list says so. Prose compared page by page loses
// nothing; its list is longer than it need be. So flowing text is chosen only
// where the pages leave no doubt, and everything else is compared page by
// page, with `sure` saying whether that was a guess.
//
// Only the look of each file is used. What the two say together (the same
// lines broken anew, or on another page) was measured as well and tells less:
// a document changed where it stands shows none of it, and a set of sheets
// with one sheet more shows as much of it as a report does.

/** What a page is taken for. 'thin': too little on it to tell (a cover, the signatures, a blank). */
export type PageKind = 'prose' | 'laid' | 'thin';

/** What of a page is looked at. */
export interface PageLook {
  /** Letters of visible text: an ideograph, a kana or a syllable of Hangul is one, any other character half, a space none. */
  letters: number;
  /** The share of them (0…1) that stand in long level lines. */
  long: number;
  /** Lines drawn. */
  strokes: number;
  /** The share of the page that pictures cover (0…1). */
  pictures: number;
}

/** Of the pages of a file that were looked at: how many are prose, how many laid out. */
export interface FileLook {
  prose: number;
  laid: number;
}

// Ideographs, kana and the syllables and letters of Hangul: set as wide as they are high.
const WIDE = /[\u1100-\u11ff\u2e80-\u9fff\uac00-\ud7af\uf900-\ufaff\uff00-\uff60]/u;

/** How many letters a text has: see PageLook.letters. */
function lettersOf(text: string): number {
  let count = 0;
  for (const char of text) {
    if (/\s/u.test(char)) continue;
    count += WIDE.test(char) ? 1 : 0.5;
  }
  return count;
}

const isLevel = (text: TextEntity) => Math.abs(text.angle) < 1;
const footOf = (text: TextEntity) => text.bbox.y + text.bbox.height;

/**
 * The letters of each level line of a page. Texts are one line where they
 * stand on one foot and follow closely on one another: the pieces a line is
 * written in, not the cells of a table's row or two labels side by side.
 */
function lineLetters(texts: readonly TextEntity[], params: KindParams): number[] {
  const level = texts.filter(isLevel).sort((a, b) => footOf(a) - footOf(b) || a.bbox.x - b.bbox.x);
  const lines: { foot: number; left: number; right: number; letters: number }[] = [];
  for (const text of level) {
    const foot = footOf(text);
    const reach = params.lineFoot * text.size;
    // Lines are begun from the top down: only the last few can be on this foot.
    let line: (typeof lines)[number] | undefined;
    for (let n = lines.length - 1; n >= 0 && lines[n]!.foot > foot - reach; n--) {
      const candidate = lines[n]!;
      if (text.bbox.x - candidate.right < params.lineGap * text.size && text.bbox.x > candidate.left - 1) line = candidate;
    }
    if (line) {
      line.right = Math.max(line.right, text.bbox.x + text.bbox.width);
      line.letters += lettersOf(text.text);
    } else {
      lines.push({ foot, left: text.bbox.x, right: text.bbox.x + text.bbox.width, letters: lettersOf(text.text) });
    }
  }
  return lines.map((line) => line.letters);
}

/** What a page looks like, from its visible texts, how many lines are drawn on it and how much of it is pictures. */
export function lookOf(texts: readonly TextEntity[], strokes: number, pictures: number, params: KindParams): PageLook {
  const lines = lineLetters(texts, params);
  const level = lines.reduce((sum, letters) => sum + letters, 0);
  const turned = texts.reduce((sum, text) => sum + (isLevel(text) ? 0 : lettersOf(text.text)), 0);
  const long = lines.reduce((sum, letters) => sum + (letters >= params.longLine ? letters : 0), 0);
  const letters = level + turned;
  return { letters, long: letters > 0 ? long / letters : 0, strokes, pictures };
}

/** What a page is taken for (see the head of this file). */
export function pageKind(look: PageLook, params: KindParams): PageKind {
  if (
    look.letters >= params.proseLetters &&
    look.long >= params.proseLong &&
    look.strokes <= params.proseStrokes &&
    look.pictures <= params.prosePicture
  ) {
    return 'prose';
  }
  if (look.letters < params.proseLetters && look.strokes <= params.thinStrokes && look.pictures < params.picture) return 'thin';
  return 'laid';
}

/** What a page as the engine read it is taken for. */
export function kindOfPage(content: PageContent, size: Size, params: PipelineParams): PageKind {
  const visible = resolveVisibility(content, params.visibility);
  const texts = normalizeTexts(visible.texts, params.normalize);
  const strokes = normalizeStrokes(visible.strokes, params.strokes).length;
  return pageKind(lookOf(texts, strokes, imageShare(content.images, size), params.kind), params.kind);
}

/**
 * The pages of a file to look at (0-based, in order): all of them up to
 * `most`; of a longer file its first, its last and those evenly between
 * them. The same pages for the same file each time.
 */
export function pagesToLookAt(count: number, most: number): number[] {
  if (count <= most) return Array.from({ length: count }, (_, n) => n);
  const pages = new Set<number>();
  for (let n = 0; n < most; n++) pages.add(Math.round((n * (count - 1)) / (most - 1)));
  return [...pages].sort((a, b) => a - b);
}

/**
 * How to compare the files that look so. Flowing text where every file has
 * enough pages of prose and they are most of its pages; page by page
 * otherwise, and surely so where prose is rare in all of them, or there is
 * nothing to tell by (files without text are compared as they look).
 */
export function recognize(files: readonly FileLook[], params: KindParams): Recognized {
  const shares = files.filter((file) => file.prose + file.laid > 0).map((file) => file.prose / (file.prose + file.laid));
  const flowing =
    shares.length === files.length &&
    files.length > 0 &&
    files.every((file, n) => shares[n]! >= params.flowShare && file.prose >= params.flowPages);
  if (flowing) return { mode: 'flow', sure: true };
  return { mode: 'fixed', sure: shares.every((share) => share <= params.fixedShare) };
}
