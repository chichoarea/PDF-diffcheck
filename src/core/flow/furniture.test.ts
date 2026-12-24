import { describe, expect, it } from 'vitest';
import { DEFAULT_PARAMS } from '../params';
import { furnitureChanges, splitFurniture, type FlowPage } from './furniture';
import type { FlowRun } from './runs';

const params = DEFAULT_PARAMS.flow;

/** 10 pt text on an A4 page (842 pt high), 5 pt a character (10 pt if Japanese). */
const run = (text: string, x: number, y: number, page = 0): FlowRun => ({
  page,
  text,
  spaceBefore: false,
  spaceAfter: false,
  bbox: { x, y, width: [...text].reduce((w, ch) => w + (/[　-鿿]/u.test(ch) ? 10 : 5), 0), height: 10 },
  angle: 0,
  size: 10,
});

/** A document: on every page what `page` gives, and a line of body text. */
const pages = (count: number, page: (n: number) => FlowRun[]): FlowPage[] =>
  Array.from({ length: count }, (_, n) => ({
    height: 842,
    runs: [...page(n).map((r) => ({ ...r, page: n })), run(`Body of page ${n + 1}.`, 60, 400, n)],
  }));

const split = (doc: FlowPage[]) => splitFurniture(doc, params);
const classes = (doc: FlowPage[]) => split(doc).classes.map(({ band, text }) => `${band}: ${text}`);
const bodyOf = (doc: FlowPage[]) => split(doc).body.map((runs) => runs.map((r) => r.text));

describe('splitFurniture', () => {
  it('takes a line that stands at the same place on every page as a header or footer', () => {
    const doc = pages(3, () => [run('Design specification', 60, 40), run('Company Ltd.', 60, 800)]);
    expect(classes(doc)).toEqual(['header: Design specification', 'footer: Company Ltd.']);
    expect(bodyOf(doc)).toEqual([['Body of page 1.'], ['Body of page 2.'], ['Body of page 3.']]);
  });

  it('knows where it stands on each page', () => {
    const doc = pages(3, () => [run('Design specification', 60, 40)]);
    const [header] = split(doc).classes;
    expect(header!.spans.map((span) => span.page)).toEqual([0, 1, 2]);
    expect(header!.spans[0]!.box).toEqual({ x: 60, y: 40, width: 100, height: 10 });
  });

  it('puts the runs of a line together, and keeps apart what stands far apart on it', () => {
    const doc = pages(2, () => [run('Design', 60, 40), run('specification', 95, 40), run('2nd edition', 450, 40)]);
    expect(classes(doc)).toEqual(['header: Design specification', 'header: 2nd edition']);
  });

  it('does not mind where on the line it stands: left on even pages, right on odd ones', () => {
    const doc = pages(4, (n) => [run('Design specification', n % 2 ? 400 : 60, 40)]);
    expect(classes(doc)).toEqual(['header: Design specification']);
    expect(bodyOf(doc).flat()).toHaveLength(4);
  });

  it('takes the same words at another height as the same header', () => {
    const doc = pages(6, (n) => [run('Design specification', 60, n < 2 ? 30 : 48)]);
    const { classes: found } = split(doc);
    expect(found.map((item) => item.text)).toEqual(['Design specification']);
    expect(found[0]!.spans.map((span) => span.page)).toEqual([0, 1, 2, 3, 4, 5]);
  });

  it('drops page numbers', () => {
    for (const number of [(n: number) => `${n + 1}`, (n: number) => `- ${n + 1} -`, (n: number) => `Page ${n + 1} of 3`, (n: number) => `${n + 1} / 3`, (n: number) => `${n + 1}ページ`]) {
      const doc = pages(3, (n) => [run(number(n), 290, 800)]);
      expect(classes(doc)).toEqual([]);
      expect(bodyOf(doc).flat()).toHaveLength(3);
      expect(split(doc).pageNumbers).toBe(3);
    }
  });

  it('keeps what number is printed on each page: seldom the one the page has in its file', () => {
    const printed = (doc: FlowPage[]) => split(doc).printed;
    expect(printed(pages(3, (n) => [run(`- ${n + 12} -`, 290, 800)]))).toEqual(['12', '13', '14']);
    expect(printed(pages(3, (n) => [run(`Page ${n + 5} of 30`, 290, 800)]))).toEqual(['5', '6', '7']);
    expect(printed(pages(3, (n) => [run(`${n + 5} / 30`, 290, 800)]))).toEqual(['5', '6', '7']);
    // The part of the book before it: 9-27, 9-28.
    expect(printed(pages(3, (n) => [run(`9-${n + 27}`, 290, 800)]))).toEqual(['9-27', '9-28', '9-29']);
    // A page without one has none; two pages on a sheet are both named.
    expect(printed(pages(4, (n) => (n === 0 ? [] : [run(`${n + 1}`, 290, 800)])))).toEqual([undefined, '2', '3', '4']);
    expect(printed(pages(3, (n) => [run(`${2 * n + 2}`, 100, 800), run(`${2 * n + 3}`, 400, 800)]))).toEqual(['2–3', '4–5', '6–7']);
    // At the head and at the foot of the page, the same number: once.
    expect(printed(pages(3, (n) => [run(`${n + 12}`, 500, 40), run(`- ${n + 12} -`, 290, 800)]))).toEqual(['12', '13', '14']);
  });

  it('keeps none where the number does not count the pages, or two numbers on a page say different things', () => {
    const printed = (doc: FlowPage[]) => split(doc).printed;
    // The number of the chapter alone, the same for pages at a time: dropped as before, but no number of a page.
    expect(printed(pages(6, (n) => [run(`${n < 3 ? 1 : 2}`, 290, 800)]))).toEqual([undefined, undefined, undefined, undefined, undefined, undefined]);
    expect(printed(pages(3, (n) => [run(`${n + 12}`, 500, 40), run(`${n + 40}`, 290, 800)]))).toEqual([undefined, undefined, undefined]);
    expect(printed(pages(3, () => [run('Company Ltd.', 60, 800)]))).toEqual([undefined, undefined, undefined]);
  });

  it('shows a number that changes from page to page as #, and keeps one that does not', () => {
    const doc = pages(3, (n) => [run(`Spec 2024 sheet A-${n + 1}`, 60, 40)]);
    expect(classes(doc)).toEqual(['header: Spec 2024 sheet A-#']);
  });

  it('takes a number that counts the pages, also when a page has none', () => {
    const doc = pages(6, (n) => (n === 3 ? [] : [run(`L 304/${64 + n}`, 60, 40)]));
    expect(classes(doc)).toEqual(['header: L 304/#']);
    expect(bodyOf(doc).flat()).toHaveLength(6);
  });

  it('takes a number that stays for pages at a time, and page numbers that start again in each chapter', () => {
    const doc = pages(8, (n) => [
      run(`Section ${n < 4 ? 2 : 3} Materials`, 60, 40),
      run(`Spec ${n < 4 ? 3 : 4}-${n < 4 ? n + 10 : n - 3}`, 60, 800),
    ]);
    expect(classes(doc)).toEqual(['header: Section # Materials', 'footer: Spec #-#']);
  });

  it('drops the page numbers of two pages printed on one sheet', () => {
    const doc = pages(4, (n) => [run(`${2 * n + 2}`, 100, 800), run(`${2 * n + 3}`, 400, 800)]);
    expect(classes(doc)).toEqual([]);
    expect(split(doc).pageNumbers).toBe(8);
  });

  // EU directive 2011/83 as published: some pages begin with an article, at the
  // same height, and some end with footnotes; two columns on a page.
  it('leaves headings in the body whose number neither counts the pages nor stays', () => {
    const numbers = [[12], [], [21, 18], [], [32]];
    const doc = pages(5, (n) => numbers[n]!.map((number, column) => run(`Article ${number}`, 60 + column * 260, 70)));
    expect(classes(doc)).toEqual([]);
    expect(bodyOf(doc)[2]).toEqual(['Article 21', 'Article 18', 'Body of page 3.']);
  });

  it('leaves footnotes in the body, though they stand at the foot of page after page', () => {
    const notes = ['(1) OJ L 201, 31.7.2002, p. 37.', '(2) OJ L 95, 21.4.1993, p. 29.', '(1) OJ L 177, 4.7.2008, p. 6.', '(1) OJ L 33, 3.2.2009, p. 10.'];
    const doc = pages(4, (n) => [run(notes[n]!, 60, 790)]);
    expect(classes(doc)).toEqual([]);
    expect(bodyOf(doc)[1]).toEqual(['(2) OJ L 95, 21.4.1993, p. 29.', 'Body of page 2.']);
  });

  it('leaves numbers in the body that stand where page numbers would but do not count the pages', () => {
    const doc = pages(3, (n) => [run(`${[1200, 350, 78][n]}`, 300, 60)]);
    expect(split(doc).pageNumbers).toBe(0);
    expect(bodyOf(doc)[2]).toEqual(['78', 'Body of page 3.']);
  });

  it('leaves text at the top of a page in the body if no other page has it', () => {
    const doc = pages(3, (n) => (n === 1 ? [run('A heading high up', 60, 40)] : []));
    expect(classes(doc)).toEqual([]);
    expect(bodyOf(doc)[1]).toEqual(['A heading high up', 'Body of page 2.']);
  });

  it('leaves the headings of chapters in the body: they come back, but far apart', () => {
    const doc = pages(12, (n) => (n % 5 === 0 ? [run(`Chapter ${n / 5 + 1}`, 60, 40)] : []));
    expect(classes(doc)).toEqual([]);
    expect(bodyOf(doc)[5]).toEqual(['Chapter 2', 'Body of page 6.']);
  });

  it('takes a header that names the chapter as one header for each chapter', () => {
    const doc = pages(6, (n) => [run(n < 3 ? 'Chapter 1 General' : 'Chapter 2 Materials', 60, 40)]);
    expect(classes(doc)).toEqual(['header: Chapter 1 General', 'header: Chapter 2 Materials']);
  });

  it('leaves repeated text in the middle of the page alone', () => {
    const doc = pages(3, () => [run('Same line on every page', 60, 300)]);
    expect(classes(doc)).toEqual([]);
    expect(bodyOf(doc)[0]).toEqual(['Same line on every page', 'Body of page 1.']);
  });

  it('finds nothing in a document of one page', () => {
    expect(classes(pages(1, () => [run('Title', 60, 40)]))).toEqual([]);
  });
});

describe('furnitureChanges', () => {
  const changes = (older: FlowPage[], newer: FlowPage[]) =>
    furnitureChanges(split(older).classes, split(newer).classes, params).map(({ target, kind, oldValue, newValue }) => ({
      target,
      kind,
      oldValue,
      newValue,
    }));

  it('reports nothing when headers and footers are the same', () => {
    const doc = pages(3, (n) => [run('Design specification', 60, 40), run(`${n + 1}`, 290, 800)]);
    expect(changes(doc, pages(5, (n) => [run('Design specification', 60, 42), run(`- ${n + 1} -`, 290, 800)]))).toEqual([]);
  });

  it('reports a header that changed once, with every place it stands at', () => {
    const older = pages(3, () => [run('Design specification', 60, 40), run('2nd edition', 450, 40)]);
    const newer = pages(4, () => [run('Design specification', 60, 40), run('3rd edition', 450, 40)]);
    expect(changes(older, newer)).toEqual([
      { target: 'header', kind: 'changed', oldValue: '2nd edition', newValue: '3rd edition' },
    ]);
    const [change] = furnitureChanges(split(older).classes, split(newer).classes, params);
    expect(change!.oldSpans).toHaveLength(3);
    expect(change!.newSpans).toHaveLength(4);
  });

  it('reports a footer that was added, and one that was removed', () => {
    const plain = pages(3, () => []);
    const footed = pages(3, () => [run('Confidential', 60, 800)]);
    expect(changes(plain, footed)).toEqual([{ target: 'footer', kind: 'added', oldValue: null, newValue: 'Confidential' }]);
    expect(changes(footed, plain)).toEqual([{ target: 'footer', kind: 'removed', oldValue: 'Confidential', newValue: null }]);
  });

  it('does not take a header on another line for the one that changed', () => {
    const older = pages(3, () => [run('Official Journal', 60, 40)]);
    const newer = pages(3, () => [run('Consolidated text', 60, 44), run('Note B', 60, 75)]);
    expect(changes(older, newer)).toEqual([
      { target: 'header', kind: 'changed', oldValue: 'Official Journal', newValue: 'Consolidated text' },
      { target: 'header', kind: 'added', oldValue: null, newValue: 'Note B' },
    ]);
    expect(changes(older, pages(3, () => [run('Note B', 60, 75)]))).toEqual([
      { target: 'header', kind: 'removed', oldValue: 'Official Journal', newValue: null },
      { target: 'header', kind: 'added', oldValue: null, newValue: 'Note B' },
    ]);
  });

  it('pairs what changed with what stands nearest to its place, where part of the line stayed', () => {
    const older = pages(3, () => [run('Draft', 60, 40), run('Design specification', 250, 40), run('2nd edition', 450, 40)]);
    const newer = pages(3, () => [run('Final', 60, 40), run('Design specification', 250, 40), run('3rd edition', 450, 40)]);
    expect(changes(older, newer)).toEqual([
      { target: 'header', kind: 'changed', oldValue: 'Draft', newValue: 'Final' },
      { target: 'header', kind: 'changed', oldValue: '2nd edition', newValue: '3rd edition' },
    ]);
  });

  // EU directive 2011/83 as published, and as consolidated.
  it('reports a line of which every part changed as one change, in the order of its parts', () => {
    const older = pages(3, (n) => [
      run(`L 304/${64 + n}`, 45, 40),
      run('EN', 124, 40),
      run('Official Journal of the European Union', 229, 40),
      run('22.11.2011', 512, 40),
    ]);
    const newer = pages(3, (n) => [run(`02011L0083 — EN — 01.07.2018 — ${n + 1}`, 324, 44), run('▼B', 74, 75)]);
    expect(changes(older, newer)).toEqual([
      {
        target: 'header',
        kind: 'changed',
        oldValue: 'L 304/# EN Official Journal of the European Union 22.11.2011',
        newValue: '02011L0083 — EN — 01.07.2018 — #',
      },
      { target: 'header', kind: 'added', oldValue: null, newValue: '▼B' },
    ]);
    // Where it stands: the whole line, on every page.
    const [change] = furnitureChanges(split(older).classes, split(newer).classes, params);
    expect(change!.oldSpans).toEqual([0, 1, 2].map((page) => ({ page, box: { x: 45, y: 40, width: 517, height: 10 } })));
    expect(change!.newSpans).toHaveLength(3);
  });

  it('reports a line taken away whole as one change', () => {
    const older = pages(3, () => [run('Draft', 60, 40), run('2nd edition', 450, 40)]);
    expect(changes(older, pages(3, () => []))).toEqual([
      { target: 'header', kind: 'removed', oldValue: 'Draft 2nd edition', newValue: null },
    ]);
  });
});
