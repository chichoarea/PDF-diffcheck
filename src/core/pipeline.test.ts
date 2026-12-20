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
  texts: [text: string, x: number, y: number][];
  /** Stroked lines: x0, y0, x1, y1. */
  lines?: number[][];
  /** Things only the picture shows (an image, a fill): x, y, width, height. */
  inks?: number[][];
}

const file = (name: string, pages: FakePage[], dates?: FileDates) => ({
  name,
  bytes: new TextEncoder().encode(JSON.stringify(dates ? { pages, dates } : pages)),
});

const raw = ([str, x, y]: FakePage['texts'][number]): RawText => ({
  str,
  x,
  y,
  bbox: { x, y: y - 8, width: str.length * 6, height: 10 },
  angle: 0,
  size: 10,
  invisible: false,
  order: 0,
  layerOn: true,
  clip: -1,
});

const stroked = ([x0, y0, x1, y1]: number[]): RawPath => ({
  subpaths: [[[x0!, y0!, x1!, y1!]]],
  stroke: { width: 0.5, color: '#000000', alpha: 1, dash: [], dashPhase: 0 },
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
          // Black boxes on white: texts as their bounds, lines one point thick.
          const page = pages[region.pageIndex]!;
          const pixels = new Uint8ClampedArray(width * height * 4).fill(255);
          const box = (x: number, y: number, w: number, h: number) => {
            const x0 = Math.max(0, Math.round((x - region.x) * region.scale));
            const x1 = Math.min(width, Math.round((x + w - region.x) * region.scale));
            const y0 = Math.max(0, Math.round((y - region.y) * (region.scaleY ?? region.scale)));
            const y1 = Math.min(height, Math.round((y + h - region.y) * (region.scaleY ?? region.scale)));
            for (let yy = y0; yy < y1; yy++) {
              for (let xx = x0; xx < x1; xx++) pixels.fill(0, (yy * width + xx) * 4, (yy * width + xx) * 4 + 3);
            }
          };
          for (const t of page.texts.map(raw)) box(t.bbox.x, t.bbox.y, t.bbox.width, t.bbox.height);
          for (const [x0, y0, x1, y1] of page.lines ?? []) {
            box(Math.min(x0!, x1!) - 0.5, Math.min(y0!, y1!) - 0.5, Math.abs(x1! - x0!) + 1, Math.abs(y1! - y0!) + 1);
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

  it('names a text that changed in a table of the sheet by its row and its column', async () => {
    // A table of quantities ruled on the sheet: 種別 / 数量 / 単位 over two rows.
    const xs = [600, 700, 800, 900];
    const ys = [300, 320, 340, 360];
    const lines = [...ys.map((y) => [xs[0]!, y, xs.at(-1)!, y]), ...xs.map((x) => [x, ys[0]!, x, ys.at(-1)!])];
    const cells = (amount: string): FakePage['texts'] => [
      ['種別', 605, 315],
      ['数量', 705, 315],
      ['単位', 805, 315],
      ['71A1', 605, 335],
      ['0.39', 705, 335],
      ['m3', 805, 335],
      ['71B1', 605, 355],
      [amount, 705, 355],
      ['m3', 805, 355],
    ];
    const older = { ...A3, texts: [...frame, ...cells('0.36'), ['910', 400, 300]], lines };
    const newer = { ...A3, texts: [...frame, ...cells('0.4'), ['1820', 400, 300]], lines };
    const report = await runPipeline(file('old.pdf', [older as FakePage]), file('new.pdf', [newer as FakePage]), deps());
    const byValue = (value: string) => report.items.find((item) => item.newValue === value)!;
    expect(byValue('0.4')).toMatchObject({
      target: 'text',
      kind: 'changed',
      oldValue: '0.36',
      table: { caption: null, part: 'cell', row: ['71B1'], column: ['数量'] },
    });
    // Outside the table: no place in one.
    expect(byValue('1820').table).toBeUndefined();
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
