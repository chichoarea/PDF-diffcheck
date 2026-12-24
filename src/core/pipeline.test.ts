import { describe, expect, it } from 'vitest';
import { PdfOpenError, type ExtractionEngine, type FileDates, type RawPath, type RawText } from './engine';
import { sha256Hex } from './ingest';
import { runPipeline } from './pipeline';
import { summarize, type ChangeItem, type PageReport } from './report';

// A stand-in engine: a "file" is JSON describing its pages. This keeps the
// test about the pipeline; real PDFs are covered in src/engine.
interface FakePage {
  width: number;
  height: number;
  /** With how wide each letter is set, if not 6; and its colour, if not black. */
  texts: [text: string, x: number, y: number, advance?: number, rgb?: [number, number, number]][];
  /** Stroked lines: x0, y0, x1, y1, and how wide, if not 0.5. */
  lines?: number[][];
  /** Things only the picture shows (an image, a fill): x, y, width, height. */
  inks?: number[][];
}

const file = (name: string, pages: FakePage[], dates?: FileDates) => ({
  name,
  bytes: new TextEncoder().encode(JSON.stringify(dates ? { pages, dates } : pages)),
});

const raw = ([str, x, y, advance = 6]: FakePage['texts'][number]): RawText => ({
  str,
  x,
  y,
  bbox: { x, y: y - 8, width: str.length * advance, height: 10 },
  // Every letter is as wide as the next.
  edges: Array.from({ length: str.length + 1 }, (_, n) => n / str.length),
  angle: 0,
  size: 10,
  invisible: false,
  order: 0,
  layerOn: true,
  clip: -1,
});

const stroked = ([x0, y0, x1, y1, width = 0.5]: number[]): RawPath => ({
  subpaths: [[[x0!, y0!, x1!, y1!]]],
  stroke: { width, color: '#000000', alpha: 1, dash: [], dashPhase: 0 },
  fill: null,
  order: 0,
  layerOn: true,
  clip: -1,
});

function fakeEngine(log: string[] = []): ExtractionEngine {
  return {
    async open(bytes) {
      const text = new TextDecoder().decode(bytes);
      if (text === 'locked') throw new PdfOpenError('encrypted');
      const read = JSON.parse(text) as FakePage[] | { pages: FakePage[]; dates: FileDates };
      const { pages, dates } = Array.isArray(read) ? { pages: read, dates: { created: null, modified: null } } : read;
      log.push('open');
      return {
        pages: pages.map(({ width, height }) => ({ width, height })),
        dates,
        extract: async (i) => ({
          texts: pages[i]!.texts.map(raw),
          paths: (pages[i]!.lines ?? []).map(stroked),
          clips: [],
          unplacedTexts: 0,
          images: [],
        }),
        rasterize: async (region, width, height) => {
          // Black boxes on white: texts as their bounds, lines twice as thick as they are wide.
          const page = pages[region.pageIndex]!;
          const pixels = new Uint8ClampedArray(width * height * 4).fill(255);
          const box = (x: number, y: number, w: number, h: number, rgb = [0, 0, 0]) => {
            const x0 = Math.max(0, Math.round((x - region.x) * region.scale));
            const x1 = Math.min(width, Math.round((x + w - region.x) * region.scale));
            const y0 = Math.max(0, Math.round((y - region.y) * (region.scaleY ?? region.scale)));
            const y1 = Math.min(height, Math.round((y + h - region.y) * (region.scaleY ?? region.scale)));
            for (let yy = y0; yy < y1; yy++) {
              for (let xx = x0; xx < x1; xx++) pixels.set(rgb, (yy * width + xx) * 4);
            }
          };
          page.texts.forEach((text) => {
            const t = raw(text);
            box(t.bbox.x, t.bbox.y, t.bbox.width, t.bbox.height, text[4]);
          });
          for (const [x0, y0, x1, y1, by = 0.5] of page.lines ?? []) {
            box(Math.min(x0!, x1!) - by, Math.min(y0!, y1!) - by, Math.abs(x1! - x0!) + 2 * by, Math.abs(y1! - y0!) + 2 * by);
          }
          for (const [x, y, w, h] of page.inks ?? []) box(x!, y!, w!, h!);
          log.push('rasterize');
          return pixels;
        },
        close: async () => void log.push('close'),
      };
    },
  };
}

const A3 = { width: 1190.55, height: 841.89 };
const deps = (log?: string[]) => ({
  engine: fakeEngine(log),
  tool: { name: 'pdf-sabun', version: '0.0.0-test' },
  now: () => new Date('2026-12-17T00:00:00Z'),
});

const frame: FakePage['texts'] = [
  ['X1', 100, 700],
  ['X2', 200, 700],
  ['X3', 300, 700],
  ['Y1', 50, 600],
  ['S-101', 900, 780],
];

describe('runPipeline', () => {
  it('reports no items for identical files', async () => {
    const page = { ...A3, texts: frame };
    const report = await runPipeline(file('a.pdf', [page]), file('b.pdf', [page]), deps());
    expect(report.items).toEqual([]);
    expect(report.pages).toHaveLength(1);
    expect(report.pages[0]!.textCount).toEqual({ old: 5, new: 5 });
    // Page against page is what is done unless something else is asked for.
    expect(report.mode).toBe('fixed');
    expect(report.compared).toEqual({ text: true, strokes: true, pixels: true });
    expect(report.flow).toBeUndefined();
  });

  it('lists what changed as one reads the sheet: columns of notes one after the other', async () => {
    // Two columns of three clauses, the second a little higher; a mark beside
    // them, and one above.
    const page = (figures: readonly number[], mark: string): FakePage => ({
      ...A3,
      texts: [
        ...frame,
        ['DETAIL ' + mark, 60, 40],
        ['SECTION ' + mark, 60, 180],
        ...figures.flatMap((figure, n): FakePage['texts'] => {
          const [x, y] = n < 3 ? [400, 100 + n * 60] : [760, 94 + (n - 3) * 60];
          return [
            [`${n + 1}. The clear cover of the bars in part ${n + 1} is`, x, y],
            [`no less than ${figure} mm, measured to the links.`, x + 16, y + 15],
          ];
        }),
      ],
    });
    const report = await runPipeline(file('old.pdf', [page([20, 25, 30, 35, 40, 45], 'A')]), file('new.pdf', [page([21, 26, 31, 36, 41, 46], 'B')]), deps());
    expect(report.items.map((i) => i.newValue)).toEqual(['DETAIL B', 'SECTION B', '21 mm', '26 mm', '31 mm', '36 mm', '41 mm', '46 mm']);
    expect(report.items.map((i) => i.id)).toEqual(['p1-1', 'p1-2', 'p1-3', 'p1-4', 'p1-5', 'p1-6', 'p1-7', 'p1-8']);
  });

  it('turns each kind of text difference into one item', async () => {
    const older = { ...A3, texts: [...frame, ['910', 400, 300], ['筋かい', 500, 400], ['NOTE', 60, 60]] };
    const newer = { ...A3, texts: [...frame, ['1820', 400, 300], ['新設', 700, 200], ['NOTE', 90, 40]] };
    const report = await runPipeline(
      file('old.pdf', [older as FakePage]),
      file('new.pdf', [newer as FakePage]),
      deps(),
    );
    const brief = report.items.map((i) => [i.kind, i.oldValue, i.newValue]);
    expect(brief).toEqual([
      ['moved', 'NOTE', 'NOTE'],
      ['added', null, '新設'],
      ['changed', '910', '1820'],
      ['removed', '筋かい', null],
    ]);
    expect(summarize(report.items)).toEqual({ changes: 3, unexplained: 0, moved: 1 });
    expect(report.items.every((i) => i.review.status === 'unreviewed')).toBe(true);
    expect(report.items.map((i) => i.id)).toEqual(['p1-1', 'p1-2', 'p1-3', 'p1-4']);
  });

  it('tells a label with other spaces between its letters as one that is set otherwise', async () => {
    const page = (label: string): FakePage => ({ ...A3, texts: [...frame, [label, 400, 300]] });
    const report = await runPipeline(file('old.pdf', [page('100 - 200')]), file('new.pdf', [page('100-200')]), deps());
    expect(report.items.map(({ kind, relaid, oldValue, newValue }) => ({ kind, relaid, oldValue, newValue }))).toEqual([
      { kind: 'moved', relaid: true, oldValue: '100 - 200', newValue: '100-200' },
    ]);
  });

  describe('with several figures on the sheet', () => {
    /** A figure 160 wide and 120 high, like no other: a frame, spokes, labels, and something only the picture shows. */
    const figure = (seed: number, name: string, r = { scale: 1, dx: 0, dy: 0 }, value = '910', more: number[][] = []): FakePage => {
      const [x, y] = [120 + 300 * seed, 200];
      const lines = [[x, y, x + 160, y], [x + 160, y, x + 160, y + 120], [x + 160, y + 120, x, y + 120], [x, y + 120, x, y]];
      // Level and upright ones only: the stand-in draws others as boxes.
      for (let k = 0; k < 40; k++) {
        const [a, b] = [((k * 37 + seed * 11) % 101) / 101, ((k * 53 + seed * 29) % 97) / 97];
        const from = [x + 6 + 120 * a, y + 6 + 100 * b] as const;
        lines.push(k % 2 ? [...from, from[0] + 8 + 20 * b, from[1]] : [...from, from[0], from[1] + 4 + 8 * a]);
      }
      const at = (px: number, py: number) => [px * r.scale + r.dx, py * r.scale + r.dy] as const;
      const texts: FakePage['texts'] = [[`${name}A`, ...at(x + 20, y - 14)], [`${name}B`, ...at(x + 100, y - 14)], [value, ...at(x + 60, y + 140)]];
      return { ...A3, texts, lines: [...lines, ...more].map(([x0, y0, x1, y1]) => [...at(x0!, y0!), ...at(x1!, y1!)]) };
    };
    const sheet = (...figures: FakePage[]): FakePage => ({ ...A3, texts: [...frame, ...figures.flatMap((f) => f.texts)], lines: figures.flatMap((f) => f.lines ?? []) });
    const compare = (older: FakePage, newer: FakePage) => runPipeline(file('old.pdf', [older]), file('new.pdf', [newer]), deps());
    const THERE = { scale: 1.06, dx: 14, dy: 90 };

    it('says one thing of a figure that was moved and made larger', async () => {
      const { items, pages } = await compare(sheet(figure(0, 'P'), figure(1, 'Q')), sheet(figure(0, 'P'), figure(1, 'Q', THERE)));
      expect(items).toHaveLength(1);
      expect(items[0]).toMatchObject({ target: 'stroke', kind: 'moved', count: 44, figure: { scale: 1.06, texts: 3 } });
      expect(items[0]!.oldBox!.y).toBeLessThan(200);
      expect(items[0]!.newBox!.y).toBeGreaterThan(270);
      expect(pages[0]!.apart).toHaveLength(1);
      expect(pages[0]!.residual!.unexplained).toBe(0);
      expect(summarize(items)).toEqual({ changes: 0, unexplained: 0, moved: 1 });
    });

    it('finds what changed in it: a value, a line, a line that went', async () => {
      const [went, came] = [[425, 325, 475, 325], [530, 325, 575, 325]];
      const { items } = await compare(sheet(figure(0, 'P'), figure(1, 'Q', undefined, '910', [went])), sheet(figure(0, 'P'), figure(1, 'Q', THERE, '1820', [came])));
      expect(items.map(({ kind, target, oldValue, newValue }) => [kind, target, oldValue, newValue]).sort()).toEqual([
        ['added', 'stroke', null, null],
        ['changed', 'text', '910', '1820'],
        ['moved', 'stroke', null, null],
        ['removed', 'stroke', null, null],
      ]);
      // Where it was on the old page, not where the sheet as a whole would have it.
      const box = items.find((item) => item.kind === 'removed')!.oldBox!;
      expect(box.x).toBeCloseTo(425, 0);
      expect(box.y).toBeCloseTo(325, 0);
    });

    it('says that nothing in it changed where a label of it only stands elsewhere', async () => {
      const older = figure(1, 'Q');
      const newer = figure(1, 'Q', THERE);
      const [first, ...others] = newer.texts;
      const { items } = await compare(sheet(figure(0, 'P'), older), sheet(figure(0, 'P'), { ...newer, texts: [[first![0], first![1] + 25, first![2]], ...others] }));
      expect(items.map((item) => item.kind)).toEqual(['moved', 'moved']);
      expect(items.find((item) => item.figure)!.figure!.changed).toBeUndefined();
    });

    it('is not misled by what of the sheet lies in the place of the figure', async () => {
      // A line of the sheet right through where the figure was, and a note half in it: both stay.
      const through = [380, 262.5, 700, 262.5];
      const stays: FakePage = { ...A3, texts: [['据置注記', 560, 262]], lines: [through] };
      const { items } = await compare(sheet(figure(0, 'P'), figure(1, 'Q'), stays), sheet(figure(0, 'P'), figure(1, 'Q', { ...THERE, dy: 250 }), stays));
      expect(items.map(({ kind, target }) => [kind, target])).toEqual([['moved', 'stroke']]);
      expect(items[0]!.figure!.changed).toBeUndefined();
    });

    it('frames the same of it on both sheets, whatever else is there on one of them', async () => {
      const older = figure(1, 'Q');
      const { items } = await compare(sheet(figure(0, 'P'), { ...older, texts: [...older.texts, ['注記', 440, 350]] }), sheet(figure(0, 'P'), figure(1, 'Q', THERE)));
      const { oldBox, newBox } = items.find((item) => item.figure)!;
      expect(newBox!.height / oldBox!.height).toBeCloseTo(1.06, 1);
      expect(oldBox!.y + oldBox!.height).toBeLessThan(349);
    });

    it('still finds what only the picture shows, in the figure and beside it', async () => {
      const inked = (page: FakePage, inks: number[][]): FakePage => ({ ...page, inks });
      const older = sheet(figure(0, 'P'), figure(1, 'Q'));
      const newer = sheet(figure(0, 'P'), figure(1, 'Q', THERE));
      const { items } = await compare(older, inked(newer, [[470, 405, 12, 8], [700, 600, 12, 8]]));
      const unexplained = items.filter((item) => item.kind === 'unexplained');
      expect(unexplained.length).toBeGreaterThanOrEqual(1);
      expect(unexplained.some(({ newBox }) => newBox!.x > 690)).toBe(true);
      // What both have in the figure went with it.
      const at = (x: number, y: number) => [x * THERE.scale + THERE.dx, y * THERE.scale + THERE.dy, 12 * THERE.scale, 8 * THERE.scale];
      const same = await compare(inked(older, [[500, 325, 12, 8]]), inked(newer, [at(500, 325)]));
      expect(same.items.filter((item) => item.kind === 'unexplained')).toEqual([]);
    });

    it('leaves a sheet alone whose figures all went the same way', async () => {
      const { items, pages } = await compare(sheet(figure(0, 'P'), figure(1, 'Q')), sheet(figure(0, 'P'), figure(1, 'Q')));
      expect(items).toEqual([]);
      expect(pages[0]!.apart).toBeUndefined();
    });
  });

  describe('with a table on the sheet', () => {
    /** A table of quantities, columns 100 points wide and rows 20 high, its top left corner at (x, y). */
    const table = (rows: string[][], x = 600, y = 300): { texts: FakePage['texts']; lines: number[][] } => {
      const [right, bottom] = [x + 100 * rows[0]!.length, y + 20 * rows.length];
      return {
        texts: rows.flatMap((row, r) => row.map((text, c): FakePage['texts'][number] => [text, x + 5 + 100 * c, y + 15 + 20 * r])),
        lines: [
          ...Array.from({ length: rows.length + 1 }, (_, r) => [x, y + 20 * r, right, y + 20 * r]),
          ...Array.from({ length: rows[0]!.length + 1 }, (_, c) => [x + 100 * c, y, x + 100 * c, bottom]),
        ],
      };
    };
    const sheet = (rows: string[][], more: FakePage['texts'] = [], at: [number, number] = [600, 300]): FakePage => {
      const { texts, lines } = table(rows, ...at);
      return { ...A3, texts: [...frame, ...texts, ...more], lines };
    };
    const compare = (older: FakePage[], newer: FakePage[]) => runPipeline(file('old.pdf', older), file('new.pdf', newer), deps());
    const STEEL = [
      ['種別', '数量', '単位'],
      ['71A1', '0.39', 'm3'],
      ['71B1', '0.36', 'm3'],
      ['71C1', '1.20', 'm3'],
    ];
    const with_ = (row: number, column: number, value: string) => STEEL.map((cells, r) => cells.map((cell, c) => (r === row && c === column ? value : cell)));

    it('names a cell that changed by its row and its column, and text outside by nothing', async () => {
      const { items, pages } = await compare([sheet(STEEL, [['910', 400, 300]])], [sheet(with_(2, 1, '0.4'), [['1820', 400, 300]])]);
      expect(items).toHaveLength(2);
      const byValue = (value: string) => items.find((item) => item.newValue === value)!;
      expect(byValue('0.4')).toMatchObject({
        page: 0,
        target: 'table',
        kind: 'changed',
        oldValue: '0.36',
        table: { caption: null, part: 'cell', row: ['71B1'], column: ['数量'] },
        oldBox: { x: 700, y: 340, width: 100, height: 20 },
        newBox: { x: 700, y: 340, width: 100, height: 20 },
        review: { status: 'unreviewed', note: '' },
      });
      expect(byValue('1820')).toMatchObject({ target: 'text', oldValue: '910' });
      expect(byValue('1820').table).toBeUndefined();
      // The text of the table is counted with that of the page.
      expect(pages[0]!.textCount).toEqual({ old: 18, new: 18 });
    });

    it('names what changed in a text that goes over several cells by the cell it is in', async () => {
      // Two cells of a row in one text, the second value 100 points after the first.
      const both = (amount: string): FakePage['texts'][number] => [`0.36${' '.repeat(16)}${amount}`, 705, 355, 5];
      const rows = [['種別', '数量', '金額'], ['71A1', '0.39', '390'], ['71B1', '', ''], ['71C1', '1.20', '1,200']];
      const { items } = await compare([sheet(rows, [both('360')])], [sheet(rows, [both('380')])]);
      expect(items).toHaveLength(1);
      expect(items[0]).toMatchObject({ target: 'table', kind: 'changed', oldValue: '360', newValue: '380', table: { row: ['71B1'], column: ['金額'] }, newBox: { x: 800, y: 340, width: 100, height: 20 } });
    });

    it('says one thing of a row put in at the top, not that every row after it became another', async () => {
      const newer = [STEEL[0]!, ['70A1', '0.35', 'm3'], ...STEEL.slice(1)];
      const { items } = await compare([sheet(STEEL)], [sheet(newer)]);
      expect(items).toHaveLength(1);
      expect(items[0]).toMatchObject({
        id: 'p1-1',
        target: 'table',
        kind: 'added',
        newValue: '70A1 | 0.35 | m3',
        table: { part: 'row', row: ['70A1'] },
        oldBox: null,
        newBox: { x: 600, y: 320, width: 300, height: 20 },
        // Where it would stand on the old sheet: under the header.
        oldSpans: [{ page: 0, box: { x: 600, y: 320, width: 300, height: 0 } }],
      });
    });

    it('says one thing of a table that moved, its rules with it', async () => {
      // The drawing beside it, which stayed.
      const labels = Array.from({ length: 20 }, (_, n): FakePage['texts'][number] => [`W-${n + 1}`, 60 + 100 * (n % 5), 100 + 100 * Math.floor(n / 5)]);
      const { items } = await compare([sheet(STEEL, labels)], [sheet(STEEL, labels, [640, 420])]);
      expect(items).toHaveLength(1);
      expect(items[0]).toMatchObject({
        target: 'table',
        kind: 'moved',
        table: { part: 'table' },
        oldBox: { x: 600, y: 300, width: 300, height: 80 },
        newBox: { x: 640, y: 420, width: 300, height: 80 },
      });
      expect(summarize(items)).toEqual({ changes: 0, unexplained: 0, moved: 1 });
    });

    it('says of a table that moved, or was put in or taken out, that its title was too, not once more of the title', async () => {
      const labels = Array.from({ length: 20 }, (_, n): FakePage['texts'][number] => [`W-${n + 1}`, 60 + 100 * (n % 5), 100 + 100 * Math.floor(n / 5)]);
      /** The table with its title, the unit of its figures beside that, and a note under it. */
      const titled = (x: number, y: number, title = 'Steel schedule'): FakePage => {
        const above: FakePage['texts'] = [[title, x, y - 10], ['(mm)', x + 200, y - 10], ['Note 1', x, y + 100]];
        return sheet(STEEL, [...labels, ...above], [x, y]);
      };
      const without: FakePage = { ...A3, texts: [...frame, ...labels] };
      const table = { x: 640, y: 420, width: 300, height: 80 };
      const both = { x: 640, y: 402, width: 300, height: 98 };

      const moved = (await compare([titled(600, 300)], [titled(640, 420)])).items;
      expect(moved.map((item) => [item.target, item.kind, item.newValue?.split('\n')[0]])).toEqual([
        ['table', 'moved', '種別 | 数量 | 単位'],
        ['text', 'moved', 'Note 1'],
      ]);
      expect(moved[0]).toMatchObject({ table: { caption: 'Steel schedule (mm)' }, oldBox: { x: 600, y: 282, width: 300, height: 98 }, newBox: both });

      const added = (await compare([without], [titled(640, 420)])).items;
      expect(added.map((item) => [item.target, item.kind])).toEqual([['table', 'added'], ['text', 'added']]);
      expect(added[0]).toMatchObject({ oldBox: null, newBox: both });
      const removed = (await compare([titled(640, 420)], [without])).items;
      expect(removed.map((item) => [item.target, item.kind])).toEqual([['table', 'removed'], ['text', 'removed']]);
      expect(removed[0]).toMatchObject({ oldBox: both, newBox: null });

      // A title that says something else now is a change of its own; one that stayed is none.
      const renamed = (await compare([titled(640, 410)], [titled(640, 420, 'Steel list')])).items;
      expect(renamed.map((item) => [item.target, item.kind])).toEqual([['table', 'moved'], ['text', 'changed'], ['text', 'moved']]);
      expect(renamed[1]).toMatchObject({ oldValue: 'Steel schedule', newValue: 'Steel list' });
      const stayed = (await compare([sheet(STEEL, [...labels, ['Steel schedule', 640, 400]], [640, 420])], [sheet(STEEL, [...labels, ['Steel schedule', 640, 400]], [640, 410])])).items;
      expect(stayed).toHaveLength(1);
      expect(stayed[0]).toMatchObject({ target: 'table', kind: 'moved', oldBox: table });
    });

    it('nor of one with a number before it, which is compared as the notes are', async () => {
      const labels = Array.from({ length: 20 }, (_, n): FakePage['texts'][number] => [`W-${n + 1}`, 60 + 100 * (n % 5), 100 + 100 * Math.floor(n / 5)]);
      const titled = (x: number, y: number, title = 'Bolts for hanging'): FakePage =>
        sheet(STEEL, [...labels, ['(h)', x - 30, y - 10], [title, x, y - 10]], [x, y]);
      const without: FakePage = { ...A3, texts: [...frame, ...labels] };
      const moved = (await compare([titled(600, 300)], [titled(640, 420)])).items;
      expect(moved.map((item) => [item.target, item.kind])).toEqual([['table', 'moved']]);
      expect(moved[0]).toMatchObject({
        table: { caption: '(h) Bolts for hanging' },
        oldBox: { x: 570, y: 282, width: 330, height: 98 },
        newBox: { x: 610, y: 402, width: 330, height: 98 },
      });
      const added = (await compare([without], [titled(640, 420)])).items;
      expect(added.map((item) => [item.target, item.kind])).toEqual([['table', 'added']]);
      expect(added[0]).toMatchObject({ newBox: { x: 610, y: 402, width: 330, height: 98 } });
      const removed = (await compare([titled(640, 420)], [without])).items;
      expect(removed.map((item) => [item.target, item.kind])).toEqual([['table', 'removed']]);
      // What changed in it is told, though it moved along.
      const renamed = (await compare([titled(600, 300)], [titled(640, 420, 'Bolts for pipes')])).items;
      expect(renamed.map((item) => [item.target, item.kind, item.oldValue?.split('\n')[0]])).toEqual([
        ['text', 'changed', 'hanging'],
        ['table', 'moved', '種別 | 数量 | 単位'],
      ]);
    });

    it('says one thing of a table taken out: neither its text nor its rules besides', async () => {
      const { items } = await compare([sheet(STEEL)], [{ ...A3, texts: frame }]);
      expect(items).toHaveLength(1);
      expect(items[0]).toMatchObject({ target: 'table', kind: 'removed', table: { part: 'table' }, newBox: null, newValue: null });
      expect(items[0]!.oldValue!.split('\n')).toHaveLength(4);
    });

    it('takes the same change to the table of three sheets as one', async () => {
      const pages = (rows: string[][]) => ['A-101', 'A-102', 'A-103'].map((name) => sheet(rows, [[name, 60, 60], [`${name}の平面図です`, 60, 90]]));
      const { items } = await compare(pages(STEEL), pages(with_(2, 1, '0.4')));
      expect(items).toHaveLength(1);
      expect(items[0]).toMatchObject({ page: 0, repeats: [1, 2], target: 'table', newValue: '0.4' });
    });
  });

  it('says one thing of a figure that was corrected and underlined for it', async () => {
    const page = (value: string, lines: number[][] = []): FakePage => ({ ...A3, texts: [...frame, [value, 400, 300], ['1,234', 500, 300]], lines });
    const compare = async (older: FakePage, newer: FakePage) => {
      const { items } = await runPipeline(file('old.pdf', [older]), file('new.pdf', [newer]), deps());
      return items.map((item) => [item.target, item.kind, item.newValue]);
    };
    const line = [400, 302, 430, 302];
    expect(await compare(page('6,516'), page('6,068', [line]))).toEqual([['text', 'changed', '6,068']]);
    expect(await compare(page('6,516', [line]), page('6,068'))).toEqual([['text', 'changed', '6,068']]);
    // Under the one that says what it said, it is all that changed.
    expect(await compare(page('6,516'), page('6,068', [[500, 302, 530, 302]]))).toEqual([
      ['text', 'changed', '6,068'],
      ['stroke', 'added', null],
    ]);
  });

  it('keeps each box in its own page coordinates when the sheet was shifted', async () => {
    const shift = (texts: FakePage['texts'], dx: number, dy: number): FakePage['texts'] =>
      texts.map(([s, x, y]) => [s, x + dx, y + dy]);
    const older = { ...A3, texts: [...frame, ['910', 400, 300]] as FakePage['texts'] };
    const newer = { ...A3, texts: [...shift(frame, 20, 10), ['1820', 420, 310]] as FakePage['texts'] };
    const report = await runPipeline(file('old.pdf', [older]), file('new.pdf', [newer]), deps());

    expect(report.pages[0]!.transform).toEqual({ scale: 1, dx: 20, dy: 10 });
    expect(report.pages[0]!.alignment.method).toBe('text-anchors');
    // The frame only followed the sheet: nothing to report there.
    expect(report.items).toHaveLength(1);
    const [item] = report.items;
    expect(item).toMatchObject({ kind: 'changed', oldValue: '910', newValue: '1820' });
    expect(item!.oldBox!.x).toBe(400);
    expect(item!.newBox!.x).toBe(420);
  });

  it('leaves alone what stayed in place on the sheet while the drawing was shifted', async () => {
    const shift = (texts: FakePage['texts'], dx: number, dy: number): FakePage['texts'] =>
      texts.map(([s, x, y]) => [s, x + dx, y + dy]);
    // A footer and a border line that belong to the sheet, not to the drawing.
    const older = { ...A3, texts: [...frame, ['FOOTER', 1000, 820]] as FakePage['texts'], lines: [[10, 10, 1180, 10], [100, 500, 300, 500]] };
    const newer = {
      ...A3,
      texts: [...shift(frame, 20, 10), ['FOOTER', 1000, 820]] as FakePage['texts'],
      lines: [[10, 10, 1180, 10], [120, 510, 320, 510]],
    };
    const report = await runPipeline(file('old.pdf', [older]), file('new.pdf', [newer]), deps());
    expect(report.pages[0]!.transform).toEqual({ scale: 1, dx: 20, dy: 10 });
    expect(report.pages[0]!.alignment).toEqual({ method: 'text-anchors', anchors: 6, inliers: 5 });
    // Neither as a change nor as an unexplained difference in the picture.
    expect(report.items).toEqual([]);
  });

  it('leaves alone the sheet around a table that lost a row, whose rows below went up', async () => {
    const [top, pitch] = [100, 25];
    const xs = [100, 180, 300, 420];
    /** Doors by their sign, what they measure and where they are; under them another table, right below the first. */
    const page = (signs: string[]): FakePage => {
      const rows = [['記号', '寸法', '場所'], ...signs.map((sign) => [sign, `${800 + 10 * Number(sign.slice(1))}`, `室${sign.slice(1)}`])];
      const ys = rows.map((_, n) => top + pitch * n);
      const end = top + pitch * rows.length;
      return {
        ...A3,
        texts: [
          ...rows.flatMap((row, r) => row.map((value, c): FakePage['texts'][number] => [value, xs[c]! + 5, ys[r]! + 16])),
          // The title block at the foot of the sheet, its rows as high as those of the table.
          ...(['工事名称', '図面番号', 'A-101', '縮尺', '1:100'] as const).map((value, n): FakePage['texts'][number] => [value, 705 + 90 * n, n % 2 ? 766 : 791]),
        ],
        lines: [
          ...[...ys, end].map((y) => [xs[0]!, y, xs.at(-1)!, y]),
          ...xs.map((x) => [x, top, x, end]),
          ...[750, 775, 800].map((y) => [700, y, 1150, y]),
        ],
      };
    };
    const signs = Array.from({ length: 12 }, (_, n) => `D${n + 1}`);
    const report = await runPipeline(file('old.pdf', [page(signs)]), file('new.pdf', [page(signs.filter((sign) => sign !== 'D2'))]), deps());
    // More text went up with the rows than stayed, yet the sheet lies where it lay.
    expect(report.pages[0]!.transform).toEqual({ scale: 1, dx: 0, dy: 0 });
    expect(report.items.map(({ target, kind, table }) => [target, kind, table?.part, table?.row])).toEqual([['table', 'removed', 'row', ['D2']]]);
  });

  it('matches lines when the drawing was resized a little differently in each direction', async () => {
    // A figure pasted into a document: 0.2 % wider, 0.1 % less tall, and shifted.
    const at = (x: number, y: number): [number, number] => [x * 1.002 + 5, y * 0.999 + 3];
    const texts: FakePage['texts'] = [['A1', 100, 200], ['A2', 250, 200], ['A3', 400, 200], ['B1', 100, 450], ['B2', 400, 450], ['C1', 250, 700]];
    const lines: number[][] = [];
    for (let i = 0; i <= 6; i++) lines.push([80 + i * 60, 150, 80 + i * 60, 750]);
    for (let j = 0; j <= 6; j++) lines.push([80, 150 + j * 100, 440, 150 + j * 100]);
    const older = { ...A3, texts, lines };
    const newer = {
      ...A3,
      texts: texts.map(([s, x, y]) => [s, ...at(x, y)]) as FakePage['texts'],
      lines: lines.map(([x0, y0, x1, y1]) => [...at(x0!, y0!), ...at(x1!, y1!)]),
    };
    const report = await runPipeline(file('old.pdf', [older]), file('new.pdf', [newer]), deps());
    const page = report.pages[0]!;
    expect(page.registration.scaleX).toBeCloseTo(1.002, 4);
    expect(page.registration.scaleY).toBeCloseTo(0.999, 4);
    // What the pages are shown under stays one scale for both directions.
    expect(page.transform.scale).toBeCloseTo(1.0005, 3);
    // No line and no label is reported. (The stand-in engine's pictures are
    // too coarse to say anything about a fraction of a pixel, so the picture
    // comparison is left out of this.)
    expect(report.items.filter((item) => item.target !== 'region')).toEqual([]);
  });

  it('marks a page only one file has as added or removed, whole', async () => {
    const page = { ...A3, texts: frame };
    const more = await runPipeline(file('a', [page]), file('b', [page, page]), deps());
    expect(more.items).toHaveLength(1);
    expect(more.items[0]).toMatchObject({
      id: 'p2-1',
      page: 1,
      kind: 'added',
      target: 'page',
      oldBox: null,
      newBox: { x: 0, y: 0, ...A3 },
    });
    expect(more.pages[1]).toMatchObject({ old: null, new: 1 });

    const fewer = await runPipeline(file('a', [page, page]), file('b', [page]), deps());
    expect(fewer.items[0]).toMatchObject({ kind: 'removed', target: 'page', newBox: null });
  });

  it('records file hashes, parameters, tool version and time', async () => {
    const older = file('old.pdf', [{ ...A3, texts: frame }]);
    const expectedHash = await sha256Hex(older.bytes);
    const report = await runPipeline(older, file('new.pdf', [{ ...A3, texts: frame }, { ...A3, texts: [] }]), deps());
    expect(report.format).toBe('pdf-sabun.report');
    expect(report.files.old).toEqual({
      name: 'old.pdf',
      sha256: expectedHash,
      byteLength: older.bytes.byteLength,
      pageCount: 1,
      created: null,
      modified: null,
      imageOnly: false,
    });
    expect(report.files.new.pageCount).toBe(2);
    expect(report.tool).toEqual({ name: 'pdf-sabun', version: '0.0.0-test' });
    expect(report.createdAt).toBe('2026-12-17T00:00:00.000Z');
    expect(report.params.text.positionTolerance).toBe(0.5);
  });

  it('says when each file says it was made and last changed, as soon as both are open', async () => {
    const page = { ...A3, texts: frame };
    const older = { created: '2024-11-02T01:00:00.000Z', modified: '2024-11-05T09:30:00.000Z' };
    const newer = { created: '2025-03-14T00:00:00.000Z', modified: null };
    const events: string[] = [];
    const report = await runPipeline(file('a.pdf', [page], older), file('b.pdf', [page], newer), deps(), {
      onOpen: (dates) => events.push(`open ${dates.old.modified} ${dates.new.created}`),
      onStart: () => events.push('start'),
    });
    expect(events).toEqual(['open 2024-11-05T09:30:00.000Z 2025-03-14T00:00:00.000Z', 'start']);
    expect(report.files.old).toMatchObject(older);
    expect(report.files.new).toMatchObject(newer);
  });

  it('reports progress page by page, in order, before it finishes', async () => {
    const page = (label: string): FakePage => ({ ...A3, texts: [...frame, [label, 400, 300]] });
    const events: string[] = [];
    const report = await runPipeline(
      file('a', [page('a1'), page('a2'), page('a3')]),
      file('b', [page('b1'), page('a2'), page('b3')]),
      deps(),
      {
        onStart: (pairs) => events.push(`start ${pairs.length}`),
        onPage: (p: PageReport, items: ChangeItem[]) => events.push(`page ${p.index} items ${items.length}`),
      },
    );
    expect(events).toEqual(['start 3', 'page 0 items 1', 'page 1 items 0', 'page 2 items 1']);
    expect(report.items.map((i) => i.page)).toEqual([0, 2]);
  });

  it('lists a change made at the same place on three pages or more once, on the first of them', async () => {
    const page = (label: string, edition: string): FakePage => ({ ...A3, texts: [...frame, [label, 400, 300], [edition, 1000, 40]] });
    const events: string[] = [];
    const report = await runPipeline(
      file('a', [page('a1', 'R4'), page('a2', 'R4'), page('a3', 'R4'), page('a4', 'R4')]),
      file('b', [page('a1', 'R7'), page('b2', 'R7'), page('a3', 'R7'), page('a4', 'R7')]),
      deps(),
      {
        onPage: (p, items, repeated, absorbed) =>
          events.push(
            `page ${p.index}: ${items.map((i) => i.id).join(' ')} / ${repeated.join(' ')} / ${absorbed.map((a) => `${a.id}>${a.into}`).join(' ')}`,
          ),
      },
    );
    // While it runs, each page says which items of the pages before it it has
    // too; the third makes the item of the second part of the first.
    expect(events).toEqual([
      'page 0: p1-1 /  / ',
      'page 1: p2-1 p2-2 /  / ',
      'page 2:  / p1-1 / p2-1>p1-1',
      'page 3:  / p1-1 / ',
    ]);
    expect(report.items.map((i) => [i.id, i.page, i.oldValue, i.newValue, i.repeats])).toEqual([
      ['p1-1', 0, 'R4', 'R7', [1, 2, 3]],
      ['p2-2', 1, 'a2', 'b2', undefined],
    ]);
    expect(report.params.repeat).toEqual({ tolerance: 2, minPages: 3 });
  });

  it('tells where on its sheet a change is, of one on several pages on the first of them, and of a whole page nothing', async () => {
    const sheet = (edition: string, width: string): FakePage => ({ width: 900, height: 600, texts: [['STAIR', 400, 300], [width, 400, 320], [edition, 700, 60]], lines: [[100, 100, 800, 100]] });
    const old = [sheet('R4', 'W=900'), sheet('R4', 'W=900'), sheet('R4', 'W=900')];
    const now = [sheet('R7', 'W=950'), sheet('R7', 'W=900'), sheet('R7', 'W=900'), { width: 900, height: 600, texts: [['another sheet', 100, 100]] } as FakePage];
    const { items } = await runPipeline(file('a.pdf', old), file('b.pdf', now), deps());
    expect(items.map((item) => [item.newValue ?? item.target, item.repeats, item.where])).toEqual([
      ['R7', [1, 2], { part: { x: 2, y: 0 } }],
      ['W=950', undefined, { near: 'STAIR', part: { x: 1, y: 1 } }],
      ['page', undefined, undefined],
    ]);
  });

  it('closes both documents, also when a page fails', async () => {
    const log: string[] = [];
    const page = { ...A3, texts: frame };
    await runPipeline(file('a', [page]), file('b', [page]), deps(log));
    expect(log).toEqual(['open', 'open', 'rasterize', 'rasterize', 'close', 'close']);

    const failing = deps();
    const inner = failing.engine;
    failing.engine = {
      async open(bytes) {
        const doc = await inner.open(bytes);
        return { ...doc, extract: () => Promise.reject(new Error('boom')), close: async () => void log.push('closed-after-error') };
      },
    };
    await expect(runPipeline(file('a', [page]), file('b', [page]), failing)).rejects.toThrow('boom');
    expect(log.filter((e) => e === 'closed-after-error')).toHaveLength(2);
  });

  it('lists stroke changes as grouped items between the text items, in reading order', async () => {
    const walls = [
      [80, 100, 980, 100],
      [80, 100, 80, 700],
    ];
    const older = { ...A3, texts: frame, lines: walls };
    const newer = {
      ...A3,
      texts: [...frame, ['新設', 700, 500]] as FakePage['texts'],
      // A new room: three lines that touch → one item.
      lines: [...walls, [600, 100, 600, 300], [600, 300, 800, 300], [800, 300, 800, 100]],
    };
    const report = await runPipeline(file('a', [older]), file('b', [newer]), deps());
    expect(report.items.map((i) => [i.id, i.target, i.kind, i.count])).toEqual([
      ['p1-1', 'stroke', 'added', 3],
      ['p1-2', 'text', 'added', 1],
    ]);
    expect(report.items[0]).toMatchObject({
      oldBox: null,
      newBox: { x: 600, y: 100, width: 200, height: 200 },
      oldValue: null,
      newValue: null,
    });
    expect(report.pages[0]!.strokeCount).toEqual({ old: 2, new: 5 });
    expect(summarize(report.items)).toEqual({ changes: 2, unexplained: 0, moved: 0 });
  });

  it('says of a page that its lines have other widths all over, and lists what else changed', async () => {
    const walls = (width: number) => Array.from({ length: 40 }, (_, i) => [80, 100 + i * 10, 980, 100 + i * 10, width]);
    const older = { ...A3, texts: frame, lines: walls(0.24) };
    const newer = { ...A3, texts: frame, lines: [...walls(0.75), [1020, 100, 1020, 300, 0.75]] };
    const report = await runPipeline(file('a', [older]), file('b', [newer]), deps());
    expect(report.pages[0]!.pens).toEqual({ widths: true, dashes: false });
    expect(report.items.map((i) => [i.target, i.kind, i.count])).toEqual([['stroke', 'added', 1]]);
    // Not in the picture either: that the lines are thicker is accounted for.
    expect(report.pages[0]!.residual!.differing).toBeGreaterThan(0);
    expect(report.pages[0]!.residual!.unexplained).toBe(0);
    const same = await runPipeline(file('a', [older]), file('b', [older]), deps());
    expect(same.pages[0]!.pens).toEqual({ widths: false, dashes: false });
  });

  it('says nothing of the pens where the drawing is larger now and a table beside it, set anew, is not', async () => {
    const sheet = (scale: number, [first, second]: [number, number]): FakePage => {
      const xs = [700, 700 + first, 700 + first + second, 1100];
      const rows = Array.from({ length: 21 }, (_, n) => 200 + 20 * n);
      return {
        ...A3,
        texts: [
          ...Array.from({ length: 48 }, (_, n): FakePage['texts'][number] => [`K${n}`, 60 + scale * 45 * (n % 8), 100 + scale * 40 * Math.floor(n / 8)]),
          ...rows.slice(1).flatMap((y, n): FakePage['texts'] => [n === 0 ? ['記号', 710, y - 6] : [`D${n}`, 710, y - 6], [n === 0 ? '数量' : '4', xs[1]! + 10, y - 6], [n === 0 ? '単位' : '本', xs[2]! + 10, y - 6]]),
        ],
        // The lines of the drawing are as much wider as it is larger.
        lines: [
          ...Array.from({ length: 30 }, (_, n) => [60, 100 + scale * (8 * n + 5), 60 + scale * 320, 100 + scale * (8 * n + 5), 0.6 * scale]),
          ...rows.map((y) => [700, y, 1100, y]),
          ...xs.map((x) => [x, 200, x, 600]),
        ],
      };
    };
    const report = await runPipeline(file('a', [sheet(1, [100, 150])]), file('b', [sheet(1.5, [150, 120])]), deps());
    expect(report.pages[0]!.registration.scaleX).toBeCloseTo(1.5);
    expect(report.pages[0]!.pens).toEqual({ widths: false, dashes: false });
    expect(report.items.filter(({ target }) => target === 'stroke')).toEqual([]);
  });

  it('lets go of what differs at a line rounded to another dot of the printer, and of nothing beside it', async () => {
    // The sheet put a little further along, and printed anew: one of two lines side by side came out 0.12 points off.
    const page = (dx: number, off: number, inks: number[][] = []): FakePage => ({
      ...A3,
      texts: frame.map(([s, x, y]) => [s, x + dx, y] as FakePage['texts'][number]),
      lines: [[100, 400, 500, 400, 0.6], [100, 401.4 + off, 500, 401.4 + off, 0.6]].map(([x0, y0, x1, y1, w]) => [x0! + dx, y0!, x1! + dx, y1!, w!]),
      inks,
    });
    const between = [220, 400.5, 60, 0.5];
    const kinds = async (off: number, ...inks: number[][]) =>
      (await runPipeline(file('a', [page(0, 0)]), file('b', [page(20, off, inks)]), deps())).items.map((i) => i.kind);
    expect(await kinds(0.12)).toEqual([]);
    expect(await kinds(0.12, between)).toEqual([]);
    // As it was to the last digit: then nothing says why the picture is another one there.
    expect(await kinds(0, between)).toEqual(['unexplained']);
    expect(await kinds(0.12, [220, 403.5, 60, 0.5])).toEqual(['unexplained']);
  });

  it('lets go of a thin line that comes out otherwise on a sheet drawn larger, and of nothing beside it', async () => {
    const sheet = (scale: number, inks: number[][] = []): FakePage => ({
      ...A3,
      // Not to be seen in the pictures.
      texts: Array.from({ length: 48 }, (_, n) => [`K${n}`, 60 + scale * 45 * (n % 8), 100 + scale * 20 * Math.floor(n / 8), 6, [255, 255, 255]]),
      // One pixel wide in both.
      lines: [[60, 100 + scale * 133.5, 60 + scale * 320, 100 + scale * 133.5, 0.2 * scale]],
      inks,
    });
    const regions = async (older: FakePage, newer: FakePage) => {
      const report = await runPipeline(file('a', [older]), file('b', [newer]), deps());
      return report.items.map(({ target }) => target);
    };
    // A pixel more on either side of it.
    const wider = [[200, 299.5, 300, 1.5]];
    expect(await regions(sheet(1), sheet(1.5, wider))).toEqual([]);
    expect(await regions(sheet(1.5), sheet(1.5, wider))).toEqual(['region']);
    // Something else that is a pixel away from it.
    expect(await regions(sheet(1), sheet(1.5, [[200, 301, 300, 1]]))).toEqual(['region']);
  });

  it('compares strokes in the aligned frame and reports boxes in each page\'s own coordinates', async () => {
    const lines = [
      [80, 100, 980, 100],
      [80, 100, 80, 700],
      [500, 400, 560, 400],
    ];
    const moveAll = (dx: number, dy: number, page: FakePage): FakePage => ({
      ...page,
      texts: page.texts.map(([t, x, y]) => [t, x + dx, y + dy]),
      lines: page.lines!.map(([x0, y0, x1, y1]) => [x0! + dx, y0! + dy, x1! + dx, y1! + dy]),
    });
    const older = { ...A3, texts: frame, lines };
    // The whole sheet shifted by (30, -20); one short line is gone.
    const newer = moveAll(30, -20, { ...A3, texts: frame, lines: lines.slice(0, 2) });
    const report = await runPipeline(file('a', [older]), file('b', [newer]), deps());
    expect(report.pages[0]!.transform).toMatchObject({ scale: 1, dx: 30, dy: -20 });
    expect(report.items.map((i) => [i.target, i.kind])).toEqual([['stroke', 'removed']]);
    const box = report.items[0]!.oldBox!;
    expect([box.x, box.y, box.width, box.height].map((v) => +v.toFixed(2))).toEqual([500, 400, 60, 0]);
  });

  it('reports a difference only the picture shows as unexplained', async () => {
    const report = await runPipeline(
      file('a.pdf', [{ ...A3, texts: frame, inks: [[400, 300, 40, 20]] }]),
      file('b.pdf', [{ ...A3, texts: frame, inks: [[400, 300, 40, 20], [600, 500, 30, 10]] }]),
      deps(),
    );
    expect(report.items).toHaveLength(1);
    expect(report.items[0]).toMatchObject({
      id: 'p1-1',
      kind: 'unexplained',
      target: 'region',
      count: 1,
      oldValue: null,
      newValue: null,
      oldBox: { x: 600, y: 500, width: 30, height: 10 },
      newBox: { x: 600, y: 500, width: 30, height: 10 },
      review: { status: 'unreviewed', note: '' },
    });
    expect(summarize(report.items)).toEqual({ changes: 0, unexplained: 1, moved: 0 });
    expect(report.pages[0]!.residual).toEqual({
      scale: 2,
      width: 2382,
      height: 1684,
      differing: 1200,
      unexplained: 1200,
    });
  });

  it('lets the reported changes account for their own pixels', async () => {
    const report = await runPipeline(
      file('a.pdf', [{ ...A3, texts: [...frame, ['910', 500, 400], ['OLD', 700, 200]], lines: [[100, 100, 300, 100]] }]),
      file('b.pdf', [{ ...A3, texts: [...frame, ['1820', 500, 400], ['NEW', 700, 300]], lines: [[100, 100, 300, 100], [100, 150, 300, 150]] }]),
      deps(),
    );
    expect(report.items.map((i) => i.kind)).not.toContain('unexplained');
    expect(report.pages[0]!.residual!.differing).toBeGreaterThan(0);
    expect(report.pages[0]!.residual!.unexplained).toBe(0);
  });

  it('does not report text set a little otherwise as unexplained: the text is the same', async () => {
    // The same label in the same place, its letters set 5 % wider (another font's widths).
    const report = await runPipeline(
      file('a.pdf', [{ ...A3, texts: [...frame, ['ABCDEFGHIJ', 500, 400]] }]),
      file('b.pdf', [{ ...A3, texts: [...frame, ['ABCDEFGHIJ', 500, 400, 6.3]] }]),
      deps(),
    );
    expect(report.items).toEqual([]);
    expect(report.pages[0]!.residual!.differing).toBeGreaterThan(0);
  });

  it('still reports text set a little otherwise that turned red: only the picture shows the colour', async () => {
    const report = await runPipeline(
      file('a.pdf', [{ ...A3, texts: [...frame, ['ABCDEFGHIJ', 500, 400]] }]),
      file('b.pdf', [{ ...A3, texts: [...frame, ['ABCDEFGHIJ', 500, 400, 6.3, [220, 0, 0]]] }]),
      deps(),
    );
    expect(report.items.map((i) => i.kind)).toEqual(['unexplained']);
  });

  it('compares the pictures in the aligned frame', async () => {
    const shifted = frame.map(([s, x, y]) => [s, x + 30, y - 20] as FakePage['texts'][number]);
    const report = await runPipeline(
      file('a.pdf', [{ ...A3, texts: frame, inks: [[400, 300, 40, 20], [200, 200, 10, 10]] }]),
      file('b.pdf', [{ ...A3, texts: shifted, inks: [[430, 280, 40, 20]] }]),
      deps(),
    );
    // The first box moved with the sheet; the second is gone.
    expect(report.items).toHaveLength(1);
    expect(report.items[0]).toMatchObject({
      kind: 'unexplained',
      oldBox: { x: 200, y: 200, width: 10, height: 10 },
      newBox: { x: 230, y: 180, width: 10, height: 10 },
    });
    // The picture covers both sheets.
    expect(report.pages[0]!.residual).toMatchObject({ width: 2442, height: 1724 });
  });

  it('does not compare pictures for a page only one file has', async () => {
    const log: string[] = [];
    const report = await runPipeline(
      file('a.pdf', [{ ...A3, texts: frame }]),
      file('b.pdf', [{ ...A3, texts: frame }, { ...A3, texts: frame }]),
      deps(log),
    );
    expect(log.filter((entry) => entry === 'rasterize')).toHaveLength(2);
    expect(report.pages.map((p) => p.residual === null)).toEqual([false, true]);
  });

  it('says so when a file has nothing but pictures', async () => {
    const report = await runPipeline(
      file('scan.pdf', [{ ...A3, texts: [], inks: [[400, 300, 40, 20]] }, { ...A3, texts: [] }]),
      file('b.pdf', [{ ...A3, texts: frame, inks: [[400, 300, 40, 20]] }]),
      deps(),
    );
    expect(report.files.old.imageOnly).toBe(true);
    expect(report.files.new.imageOnly).toBe(false);
  });

  it('does not call a file pictures-only because of one empty page', async () => {
    const report = await runPipeline(
      file('a.pdf', [{ ...A3, texts: [] }, { ...A3, texts: frame }]),
      file('b.pdf', [{ ...A3, texts: [] }]),
      deps(),
    );
    expect(report.files.old.imageOnly).toBe(false);
    expect(report.files.new.imageOnly).toBe(true);
  });

  it('warns when the engine could not place some text', async () => {
    const page = { ...A3, texts: frame };
    const base = deps();
    const engine: ExtractionEngine = {
      async open(bytes) {
        const doc = await base.engine.open(bytes);
        return { ...doc, extract: async (i) => ({ ...(await doc.extract(i)), unplacedTexts: 2 }) };
      },
    };
    const report = await runPipeline(file('a', [page]), file('b', [page]), { ...base, engine });
    expect(report.warnings).toHaveLength(2);
    expect(report.warnings[0]).toContain('2 text runs');
  });

  it('passes an unreadable file on as the engine reported it', async () => {
    const locked = { name: 'locked.pdf', bytes: new TextEncoder().encode('locked') };
    const good = file('a', [{ ...A3, texts: frame }]);
    await expect(runPipeline(good, locked, deps())).rejects.toMatchObject({ reason: 'encrypted' });
  });
});

describe('sha256Hex', () => {
  it('matches the standard test vector', async () => {
    expect(await sha256Hex(new TextEncoder().encode('abc'))).toBe(
      'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
    );
  });
});
