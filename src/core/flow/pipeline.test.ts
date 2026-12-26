import { describe, expect, it } from 'vitest';
import type { ExtractionEngine, RawPath, RawText } from '../engine';
import { runPipeline } from '../pipeline';
import { summarize } from '../report';

// A stand-in engine, as in ../pipeline.test.ts: a "file" is JSON, a list of
// pages, each a list of lines of text [text, x, y] and, among them, rules
// ['rule', x0, y0, x1, y1]. Real PDFs are covered in src/engine.
type Line = [text: string, x: number, y: number] | [rule: 'rule', x0: number, y0: number, x1: number, y1: number];

const isRule = (line: Line): line is ['rule', number, number, number, number] => line.length === 5;

const stroked = ([, x0, y0, x1, y1]: ['rule', number, number, number, number]): RawPath => ({
  subpaths: [[[x0, y0, x1, y1]]],
  stroke: { width: 0.5, color: '#000000', alpha: 1, dash: [], dashPhase: 0 },
  fill: null,
  order: 0,
  layerOn: true,
  clip: -1,
});

const raw = ([str, x, y]: [string, number, number]): RawText => ({
  str,
  x,
  y,
  bbox: { x, y: y - 8, width: [...str].reduce((w, ch) => w + (/[　-鿿]/u.test(ch) ? 10 : 5), 0), height: 10 },
  angle: 0,
  size: 10,
  invisible: false,
  order: 0,
  layerOn: true,
  clip: -1,
});

function fakeEngine(log: string[] = []): ExtractionEngine {
  return {
    async open(bytes) {
      const pages = JSON.parse(new TextDecoder().decode(bytes)) as Line[][];
      return {
        pages: pages.map(() => ({ width: 595, height: 842 })),
        dates: { created: null, modified: null },
        extract: async (i) => ({
          texts: pages[i]!.flatMap((line) => (isRule(line) ? [] : [raw(line)])),
          paths: pages[i]!.flatMap((line) => (isRule(line) ? [stroked(line)] : [])),
          clips: [],
          unplacedTexts: 0,
          images: [],
        }),
        rasterize: async (_region, width, height) => {
          log.push('rasterize');
          return new Uint8ClampedArray(width * height * 4).fill(255);
        },
        close: async () => void log.push('close'),
      };
    },
  };
}

/**
 * Sets paragraphs as an A4 document: 14 pt a line, `width` characters to a
 * line (5 pt each), a header and a page number on every page.
 */
function typeset(paragraphs: string[], { width = 80, lines = 40, header = 'Design specification  2nd edition' } = {}) {
  const rows: string[] = [];
  for (const paragraph of paragraphs) {
    let row = '';
    for (const word of paragraph.split(' ')) {
      if (row !== '' && row.length + 1 + word.length > width) {
        rows.push(row);
        row = word;
      } else row = row === '' ? word : `${row} ${word}`;
    }
    rows.push(row, '');
  }
  const pages: Line[][] = [];
  rows.forEach((row, n) => {
    const page = Math.floor(n / lines);
    pages[page] ??= [
      [header, 60, 40],
      [`- ${page + 1} -`, 290, 810],
    ];
    if (row !== '') pages[page]!.push([row, 60, 120 + (n % lines) * 14]);
  });
  return pages;
}

const file = (name: string, pages: Line[][]) => ({ name, bytes: new TextEncoder().encode(JSON.stringify(pages)) });
const deps = (log?: string[]) => ({
  engine: fakeEngine(log),
  tool: { name: 'pdf-sabun', version: '0.0.0-test' },
  now: () => new Date('2026-12-18T00:00:00Z'),
  mode: 'flow' as const,
});
const run = (older: Line[][], newer: Line[][], log?: string[]) =>
  runPipeline(file('old.pdf', older), file('new.pdf', newer), deps(log));

const sentence = (n: number) =>
  `Clause ${n} says that the contractor shall deliver item ${n * 7} to the site in good order and on time.`;
const clauses = (count: number) => Array.from({ length: count }, (_, n) => `${sentence(n + 1)} ${sentence(n + 101)}`);

describe('runPipeline, flowing text', () => {
  it('reports no items for the same text, however its lines break', async () => {
    const text = clauses(40);
    const log: string[] = [];
    const report = await run(typeset(text), typeset(text, { width: 60, lines: 44 }), log);
    expect(report.items).toEqual([]);
    expect(report.mode).toBe('flow');
    expect(report.compared).toEqual({ text: true, strokes: false, pixels: false });
    expect(report.pages).toEqual([]);
    expect(report.flow!.old.pages.length).toBeLessThan(report.flow!.new.pages.length);
    expect(report.flow!.old.tokens).toBe(report.flow!.new.tokens);
    expect(report.flow!.old).toMatchObject({ headers: 1, footers: 0, pageNumbers: report.flow!.old.pages.length });
    // No picture is ever drawn.
    expect(log).toEqual(['close', 'close']);
  });

  it('reports a change once, although everything after it is on another line and page', async () => {
    const older = clauses(40);
    const newer = [...older];
    newer.splice(3, 0, 'An inserted paragraph that is long enough to push all that follows down by a few lines, so that every page after this one starts somewhere else.');
    newer[30] = newer[30]!.replace('good order', 'perfect order');
    const report = await run(typeset(older), typeset(newer));
    expect(report.items.map((item) => [item.kind, item.oldValue, item.newValue])).toEqual([
      ['added', null, newer[3]],
      ['changed', 'good', 'perfect'],
    ]);
    expect(report.items.map((item) => item.id)).toEqual(['t1', 't2']);
    expect(summarize(report.items, report.mode)).toEqual({ changes: 2, unexplained: 0, moved: 0 });
  });

  it('says where each item is in both files', async () => {
    const older = clauses(40);
    const newer = [...older];
    newer[30] = newer[30]!.replace('good order', 'perfect order');
    newer.splice(3, 0, ...clauses(12).map((clause) => `New: ${clause}`));
    const report = await run(typeset(older), typeset(newer));
    const changed = report.items.find((item) => item.kind === 'changed')!;
    // The paragraph is on another page of the new file than of the old one.
    expect(changed.oldSpans).toHaveLength(1);
    expect(changed.newSpans).toHaveLength(1);
    expect(changed.newSpans![0]!.page).toBeGreaterThan(changed.oldSpans![0]!.page);
    expect(changed.page).toBe(changed.newSpans![0]!.page);
    expect(changed.oldBox).toEqual(changed.oldSpans![0]!.box);
    expect(changed.newBox).toEqual(changed.newSpans![0]!.box);
    expect(changed.oldBox!.width).toBeGreaterThan(0);

    const added = report.items.find((item) => item.kind === 'added')!;
    expect(added.oldBox).toBeNull();
    expect(added.oldSpans).toHaveLength(1);
    expect(added.oldSpans![0]!.box.width).toBe(0);
    expect(added.newSpans!.length).toBeGreaterThan(10);
  });

  it('reports a paragraph that moved as one item, counted as a change', async () => {
    const older = clauses(30);
    const newer = [...older];
    const [moving] = newer.splice(4, 1);
    newer.splice(20, 0, moving!);
    const report = await run(typeset(older), typeset(newer));
    expect(report.items.map((item) => [item.kind, item.oldValue])).toEqual([['moved', moving]]);
    expect(summarize(report.items, report.mode).changes).toBe(1);
  });

  it('reports a header that changed as one item, and never a page number', async () => {
    const text = clauses(40);
    const report = await run(typeset(text), typeset(text, { width: 70, header: 'Design specification  3rd edition' }));
    expect(report.items.map(({ id, target, kind, oldValue, newValue }) => ({ id, target, kind, oldValue, newValue }))).toEqual([
      { id: 'h1', target: 'header', kind: 'changed', oldValue: 'Design specification 2nd edition', newValue: 'Design specification 3rd edition' },
    ]);
    const [header] = report.items;
    expect(header!.oldSpans).toHaveLength(report.flow!.old.pages.length);
    expect(header!.newSpans).toHaveLength(report.flow!.new.pages.length);
    expect(header!.page).toBe(0);
  });

  it('compares Japanese text, which has neither spaces nor fixed line ends', async () => {
    const older: Line[][] = [[['受注者は、契約締結の日から30日以内に、', 60, 120], ['工程表を提出する。', 60, 134]]];
    const newer: Line[][] = [[['受注者は、契約締結の日から', 60, 120], ['60日以内に、工程表を提出する。', 60, 134]]];
    const report = await run(older, newer);
    expect(report.items.map((item) => [item.kind, item.oldValue, item.newValue])).toEqual([
      ['changed', '30日以内', '60日以内'],
    ]);
  });

  it('tells how far it has read', async () => {
    const text = clauses(40);
    const seen: [number, number][] = [];
    await runPipeline(file('a.pdf', typeset(text)), file('b.pdf', typeset(text)), deps(), {
      onRead: (done, total) => seen.push([done, total]),
    });
    const pages = typeset(text).length * 2;
    expect(seen).toHaveLength(pages);
    expect(seen[0]).toEqual([1, pages]);
    expect(seen.at(-1)).toEqual([pages, pages]);
  });

  it('writes the parameters it used into the report', async () => {
    const report = await run(typeset(clauses(3)), typeset(clauses(3)));
    expect(report.params.flow.moves).toEqual({
      minTokens: 5,
      minWidth: 15,
      minAlike: 0.8,
      minAlikeWidth: 30,
      minPieceWidth: 20,
      pieceReach: 1,
    });
    expect(report.params.flow.sentences).toEqual({ wholeFrom: 3, maxLength: 400, minKept: 0.33, minSame: 0.5 });
  });

  describe('what of each file is where in the other', () => {
    const paragraph = (n: number) => `Clause ${n} is about item ${n} of the works and says what is to be done with it.`;
    const clauses = (from: number, to: number) => Array.from({ length: to - from }, (_, n) => paragraph(from + n));
    const at = async (older: string[], newer: string[]) => {
      const report = await runPipeline(file('old.pdf', typeset(older)), file('new.pdf', typeset(newer)), deps());
      return report.flow!.shared!.map(({ old, new: now }) => [old.page, old.from, old.to, now.page, now.from, now.to]);
    };

    it('is page by page the same where nothing changed', async () => {
      // 20 paragraphs of a line and an empty one a page, 14 pt apart.
      expect(await at(clauses(0, 60), clauses(0, 60))).toEqual([0, 1, 2].map((page) => [page, 112, 654, page, 112, 654]));
    });

    it('is further on after text that was put in', async () => {
      const more = ['Another clause was written here and is new.', 'And one more that nobody has read before today.'];
      expect(await at(clauses(0, 40), [...clauses(0, 15), ...more, ...clauses(15, 40)])).toEqual([
        [0, 112, 514, 0, 112, 514],
        [0, 532, 598, 0, 588, 654],
        [0, 616, 654, 1, 112, 150],
        [1, 112, 598, 1, 168, 654],
        [1, 616, 654, 2, 112, 150],
      ]);
    });

    it('is where it went for a paragraph that moved', async () => {
      const [moved, ...rest] = clauses(0, 20);
      const places = await at([moved!, ...rest], [...rest, moved!]);
      expect(places).toContainEqual([0, 112, 122, 0, 644, 654]);
      expect(places).toContainEqual([0, 140, 654, 0, 112, 626]);
    });
  });

  describe('a table ruled into cells', () => {
    /** A table at `top`, 100 points a column and 20 a row from x 60, with its title above it: its rules and its text. */
    const table = (rows: string[][], top: number, title: string): Line[] => {
      const xs = Array.from({ length: rows[0]!.length + 1 }, (_, n) => 60 + 100 * n);
      const ys = Array.from({ length: rows.length + 1 }, (_, n) => top + 20 * n);
      return [
        [title, 60, top - 6],
        ...ys.map((y): Line => ['rule', xs[0]!, y, xs.at(-1)!, y]),
        ...xs.map((x): Line => ['rule', x, ys[0]!, x, ys.at(-1)!]),
        ...rows.flatMap((row, r) => row.flatMap((cell, c): Line[] => (cell === '' ? [] : [[cell, xs[c]! + 5, ys[r]! + 14]]))),
      ];
    };
    const PRICES = [
      ['Item', 'Old', 'New'],
      ['Apples', '10', '12'],
      ['Pears', '5', '7'],
    ];
    const page = (lines: Line[]): Line[][] => [[['Prices are as follows.', 60, 100], ...lines, ['The prices are without tax.', 60, 400]]];

    it('compares the cells of a table both files have, and leaves its text out of the flowing text', async () => {
      const newer = [PRICES[0]!, ['Apples', '11', '12'], ['Grapes', '3', '4'], PRICES[2]!];
      const report = await run(page(table(PRICES, 200, 'Table 1 Prices')), page(table(newer, 200, 'Table 1 Prices')));
      expect(report.items.map(({ id, target, kind, oldValue, newValue, table }) => ({ id, target, kind, oldValue, newValue, table }))).toEqual([
        {
          id: 'c1',
          target: 'table',
          kind: 'changed',
          oldValue: '10',
          newValue: '11',
          table: { caption: 'Table 1 Prices', part: 'cell', row: ['Apples'], column: ['Old'], short: ['Old'] },
        },
        {
          id: 'c2',
          target: 'table',
          kind: 'added',
          oldValue: null,
          newValue: 'Grapes | 3 | 4',
          table: { caption: 'Table 1 Prices', part: 'row', row: ['Grapes'], column: [] },
        },
      ]);
      expect(report.items[0]!.newSpans).toEqual([{ page: 0, box: { x: 160, y: 220, width: 100, height: 20 } }]);
      expect(report.flow!.tables).toEqual({ old: 1, new: 1, compared: 1 });
      // The text of the table is not taken for a header or footer, nor counted as one.
      expect(report.flow!.new.pages[0]!.furnitureCount).toBe(0);
    });

    it('lists the items of a table among those of the text, in the order of the page', async () => {
      const older = page(table(PRICES, 200, 'Table 1 Prices'));
      const newer = page(table([PRICES[0]!, PRICES[1]!, ['Pears', '5', '8']], 200, 'Table 1 Prices'));
      newer[0]![0] = ['Prices are as follows today.', 60, 100];
      newer[0]!.push(['A new line at the foot.', 60, 500]);
      const report = await run(older, newer);
      expect(report.items.map((item) => item.id)).toEqual(['t1', 'c1', 't2']);
    });

    it('says where the cells both files have are in each of them', async () => {
      const older = page(table(PRICES, 200, 'Table 1 Prices'));
      const newer = page(table([PRICES[0]!, ['Grapes', '3', '4'], PRICES[1]!, PRICES[2]!], 200, 'Table 1 Prices'));
      const report = await run(older, newer);
      // The two rows below the one that was put in stand one row (20 pt) further down.
      const inTable = report.flow!.shared!.filter(({ old }) => old.from >= 215 && old.to <= 265);
      expect(inTable.length).toBeGreaterThan(0);
      for (const { old, new: now } of inTable) {
        expect(now.page).toBe(old.page);
        expect(now.from - old.from).toBeCloseTo(20, 0);
      }
    });

    it('compares a table only one file has as text', async () => {
      const report = await run(page([]), page(table(PRICES, 200, 'Table 1 Prices')));
      expect(report.items.every((item) => item.target === 'text')).toBe(true);
      expect(report.items.map((item) => item.newValue).join(' ')).toContain('Apples');
      expect(report.flow!.tables).toEqual({ old: 0, new: 1, compared: 0 });
    });
  });

  describe('a file without any text', () => {
    it('is compared page by page instead, and the report says so', async () => {
      const log: string[] = [];
      const report = await run([[]], typeset(clauses(3)), log);
      expect(report.mode).toBe('fixed');
      expect(report.compared).toEqual({ text: true, strokes: true, pixels: true });
      expect(report.pages).toHaveLength(1);
      expect(report.flow).toBeUndefined();
      expect(report.warnings.some((warning) => warning.includes('no text'))).toBe(true);
      expect(log).toContain('rasterize');
    });
  });

  it('fails outright when the comparison takes too long', async () => {
    // Two long texts with nothing in common, and a clock that runs fast.
    const words = (seed: number) => {
      let x = seed;
      return Array.from({ length: 30 }, () =>
        Array.from({ length: 40 }, () => `w${(x = (x * 1103515245 + 12345) % 2147483648) % 9973}`).join(' '),
      );
    };
    let time = Date.parse('2026-12-18T00:00:00Z');
    const fast = { ...deps(), now: () => new Date((time += 60_000)) };
    await expect(
      runPipeline(file('a.pdf', typeset(words(3))), file('b.pdf', typeset(words(5))), fast),
    ).rejects.toThrow('took too long');
  });
});
