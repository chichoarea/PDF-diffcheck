import { describe, expect, it } from 'vitest';
import type { ExtractionEngine, RawPath, RawText } from './engine';
import { runPipeline, type PipelineHooks } from './pipeline';
import type { Recognized, Report } from './report';

// The pipeline told to find out itself how to compare two files (mode
// 'auto'). A stand-in engine, as in pipeline.test.ts: a "file" is JSON, a
// list of pages, each a list of texts [text, x, y] and of lines drawn
// ['rule', x0, y0, x1, y1].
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
  bbox: { x, y: y - 8, width: str.length * 5, height: 10 },
  angle: 0,
  size: 10,
  invisible: false,
  order: 0,
  layerOn: true,
  clip: -1,
});

/** `log`: 'extract old 3' for each page read, by the order the files were opened in. */
function fakeEngine(log: string[] = []): ExtractionEngine {
  let opened = 0;
  return {
    async open(bytes) {
      const side = opened++ === 0 ? 'old' : 'new';
      const pages = JSON.parse(new TextDecoder().decode(bytes)) as Line[][];
      return {
        pages: pages.map(() => ({ width: 595, height: 842 })),
        dates: { created: null, modified: null },
        extract: async (i) => {
          log.push(`extract ${side} ${i}`);
          return {
            texts: pages[i]!.flatMap((line) => (isRule(line) ? [] : [raw(line)])),
            paths: pages[i]!.flatMap((line) => (isRule(line) ? [stroked(line)] : [])),
            clips: [],
            unplacedTexts: 0,
            images: [],
          };
        },
        rasterize: async (_region, width, height) => new Uint8ClampedArray(width * height * 4).fill(255),
        close: async () => undefined,
      };
    },
  };
}

/** Pages of running text: 40 lines of 80 characters to a page. */
function prose(pages: number, changed: Record<number, string> = {}): Line[][] {
  return Array.from({ length: pages }, (_, page) =>
    Array.from({ length: 40 }, (_, row): Line => {
      const n = page * 40 + row;
      return [changed[n] ?? `Clause ${n} says that the contractor shall deliver item ${n * 7} to the site in good order.`.padEnd(80, '.'), 60, 120 + row * 14];
    }),
  );
}

/** Sheets of a drawing: a grid of lines and labels beside them. */
function sheets(pages: number, changed: Record<number, string> = {}): Line[][] {
  return Array.from({ length: pages }, (_, page) => {
    const lines: Line[] = [];
    for (let n = 0; n < 30; n++) {
      lines.push(['rule', 40, 60 + n * 24, 560, 60 + n * 24], ['rule', 40 + n * 17, 60, 40 + n * 17, 780]);
      lines.push([changed[page * 30 + n] ?? `P${page + 1}-${n}`, 60 + (n % 5) * 100, 75 + n * 24]);
    }
    return lines;
  });
}

const file = (name: string, pages: Line[][]) => ({ name, bytes: new TextEncoder().encode(JSON.stringify(pages)) });
const run = (older: Line[][], newer: Line[][], mode: 'auto' | 'fixed' | 'flow' | undefined, log?: string[], hooks?: PipelineHooks) =>
  runPipeline(
    file('old.pdf', older),
    file('new.pdf', newer),
    { engine: fakeEngine(log), tool: { name: 'pdf-sabun', version: '0.0.0-test' }, now: () => new Date('2026-12-24T00:00:00Z'), ...(mode && { mode }) },
    hooks,
  );
const without = ({ recognized: _recognized, ...rest }: Report) => rest;

describe('runPipeline, finding out itself how to compare', () => {
  it('compares pages of running text as flowing text, and says that it chose so', async () => {
    const newer = prose(4, { 50: 'Clause 50 says that the contractor shall deliver item 350 to the site in perfect order.'.padEnd(80, '.') });
    const report = await run(prose(4), newer, 'auto');
    expect(report.mode).toBe('flow');
    expect(report.recognized).toEqual({ mode: 'flow', sure: true });
    expect(report.items.map((item) => [item.kind, item.oldValue, item.newValue])).toEqual([['changed', 'good', 'perfect']]);
    // …and what it finds is what it finds when told to compare so
    expect(without(report)).toEqual(await run(prose(4), newer, 'flow'));
  });

  it('compares the sheets of a drawing page by page, and what it finds is what it finds when told to', async () => {
    const newer = sheets(3, { 40: 'P2-10A' });
    const report = await run(sheets(3), newer, 'auto');
    expect(report.mode).toBe('fixed');
    expect(report.recognized).toEqual({ mode: 'fixed', sure: true });
    expect(report.items.map((item) => [item.kind, item.oldValue, item.newValue])).toEqual([['changed', 'P2-10', 'P2-10A']]);
    expect(without(report)).toEqual(await run(sheets(3), newer, 'fixed'));
  });

  it('compares page by page where it cannot tell, and says that it could not', async () => {
    // two pages of prose: a flyer, or a letter
    expect((await run(prose(2), prose(2), 'auto')).recognized).toEqual({ mode: 'fixed', sure: false });
    // text in one file, a drawing in the other
    expect((await run(prose(4), sheets(4), 'auto')).recognized).toEqual({ mode: 'fixed', sure: false });
    // a specification with as many sheets of drawings after it
    const mixed = [...prose(3), ...sheets(3)];
    const report = await run(mixed, mixed, 'auto');
    expect(report.mode).toBe('fixed');
    expect(report.recognized).toEqual({ mode: 'fixed', sure: false });
  });

  it('compares files without text page by page, as they look', async () => {
    const report = await run([[], []], [[], []], 'auto');
    expect(report.mode).toBe('fixed');
    expect(report.recognized).toEqual({ mode: 'fixed', sure: true });
    expect(report.files.old.imageOnly).toBe(true);
    expect(report.warnings).toEqual([]);
  });

  it('says what it took the files for before it compares them', async () => {
    const calls: string[] = [];
    const seen: Recognized[] = [];
    await run(prose(4), prose(4), 'auto', undefined, {
      onOpen: () => calls.push('open'),
      onKind: (recognized) => {
        calls.push('kind');
        seen.push(recognized);
      },
      onRead: () => calls.push('read'),
    });
    expect(calls.slice(0, 3)).toEqual(['open', 'kind', 'read']);
    expect(seen).toEqual([{ mode: 'flow', sure: true }]);

    const paged: string[] = [];
    await run(sheets(2), sheets(2), 'auto', undefined, { onKind: () => paged.push('kind'), onStart: () => paged.push('start') });
    expect(paged).toEqual(['kind', 'start']);
  });

  it('chooses nothing where it is told how to compare', async () => {
    for (const mode of ['fixed', 'flow', undefined] as const) {
      const seen: Recognized[] = [];
      const report = await run(prose(4), prose(4), mode, undefined, { onKind: (recognized) => seen.push(recognized) });
      expect(report.mode).toBe(mode ?? 'fixed');
      expect('recognized' in report).toBe(false);
      expect(seen).toEqual([]);
    }
  });

  it('says the same of the same two files each time, and whichever is the old one', async () => {
    const mixed = [...prose(5), ...sheets(4)];
    const first = await run(mixed, prose(6), 'auto');
    expect((await run(mixed, prose(6), 'auto')).recognized).toEqual(first.recognized);
    expect((await run(prose(6), mixed, 'auto')).recognized).toEqual(first.recognized);
  });

  it('reads no page of a drawing more often than it does when told how to compare', async () => {
    const told: string[] = [];
    const found: string[] = [];
    await run(sheets(3), sheets(3), 'fixed', told);
    await run(sheets(3), sheets(3), 'auto', found);
    expect([...found].sort()).toEqual([...told].sort());
  });

  it('looks at 20 pages of a long file at most: its first, its last and those evenly between', async () => {
    const log: string[] = [];
    const report = await run(prose(60), prose(45), 'auto', log);
    expect(report.mode).toBe('flow');
    const times = (side: string) => {
      const count = new Map<number, number>();
      for (const entry of log) {
        const [, of, page] = entry.split(' ');
        if (of === side) count.set(Number(page), (count.get(Number(page)) ?? 0) + 1);
      }
      return count;
    };
    const twice = (side: string) => [...times(side)].filter(([, n]) => n === 2).map(([page]) => page);
    expect(twice('old')).toHaveLength(20);
    expect(twice('old')).toEqual(expect.arrayContaining([0, 59]));
    expect(twice('new')).toHaveLength(20);
    expect(twice('new')).toEqual(expect.arrayContaining([0, 44]));
    expect(Math.max(...times('old').values(), ...times('new').values())).toBe(2);
  });

  it('writes the parameters it told by into the report', async () => {
    const report = await run(prose(4), prose(4), 'auto');
    expect(report.params.kind).toEqual({
      pages: 20,
      lineFoot: 0.4,
      lineGap: 2.5,
      longLine: 22,
      proseLetters: 100,
      proseLong: 0.2,
      proseStrokes: 150,
      prosePicture: 0.15,
      thinStrokes: 20,
      picture: 0.5,
      flowShare: 0.8,
      flowPages: 3,
      fixedShare: 0.3,
    });
  });

  describe('where it cannot tell, and there is somebody to ask', () => {
    const changed = { 50: 'Clause 50 says that the contractor shall deliver item 350 to the site in perfect order.'.padEnd(80, '.') };

    it('asks, and compares as answered', async () => {
      const order: string[] = [];
      const asked: Recognized[] = [];
      const hooks: PipelineHooks = {
        onKind: (recognized) => order.push(`kind ${recognized.mode} ${recognized.sure}`),
        onUnsure: async (recognized) => {
          asked.push(recognized);
          order.push('asked');
          return 'flow';
        },
        onRead: () => order.at(-1) !== 'read' && order.push('read'),
      };
      const report = await run(prose(2), prose(2, changed), 'auto', undefined, hooks);
      expect(asked).toEqual([{ mode: 'fixed', sure: false }]);
      expect(order).toEqual(['kind fixed false', 'asked', 'read']);
      expect(report.mode).toBe('flow');
      // what the tool took the files for stays what it was: the way they were compared is the answer
      expect(report.recognized).toEqual({ mode: 'fixed', sure: false });
      expect(without(report)).toEqual(await run(prose(2), prose(2, changed), 'flow'));
    });

    it('compares page by page where that is the answer, as it does when told to', async () => {
      const report = await run(prose(2), prose(2, changed), 'auto', undefined, { onUnsure: async () => 'fixed' });
      expect(report.mode).toBe('fixed');
      expect(without(report)).toEqual(await run(prose(2), prose(2, changed), 'fixed'));
    });

    it('does not ask where it can tell', async () => {
      let asked = 0;
      const hooks: PipelineHooks = { onUnsure: async () => (asked++, 'fixed') };
      expect((await run(prose(4), prose(4, changed), 'auto', undefined, hooks)).mode).toBe('flow');
      expect((await run(sheets(3), sheets(3, { 40: 'P2-10A' }), 'auto', undefined, hooks)).mode).toBe('fixed');
      expect(asked).toBe(0);
    });
  });

  describe('pages of prose where it looked, and sheets full of lines between them', () => {
    // 100 pages: the 20 looked at are running text, the 80 between them a drawing each.
    const looked = new Set(Array.from({ length: 20 }, (_, n) => Math.round((n * 99) / 19)));
    const drawn = (page: number): Line[] => {
      const lines: Line[] = [];
      for (let n = 0; n < 60; n++) lines.push(['rule', 40, 60 + n * 12, 560, 60 + n * 12], ['rule', 40 + n * 8, 60, 40 + n * 8, 780]);
      for (let n = 0; n < 20; n++) lines.push([`S${page}-${n}`, 60 + (n % 5) * 100, 75 + n * 30]);
      return lines;
    };
    const mixed = (note: string): Line[][] => {
      const text = prose(100, { 50: note });
      return text.map((page, n) => (looked.has(n) ? page : drawn(n)));
    };
    const older = mixed('Clause 50 says that the contractor shall deliver item 350 to the site in good order.'.padEnd(80, '.'));
    const newer = mixed('Clause 50 says that the contractor shall deliver item 350 to the site in perfect order.'.padEnd(80, '.'));

    it('is not taken for flowing text: the lines of the sheets would go uncompared', async () => {
      const kinds: Recognized[] = [];
      const report = await run(older, newer, 'auto', undefined, { onKind: (recognized) => kinds.push(recognized) });
      expect(report.mode).toBe('fixed');
      expect(report.recognized).toEqual({ mode: 'fixed', sure: false });
      expect(kinds.at(-1)).toEqual({ mode: 'fixed', sure: false });
    }, 60_000);

    it('asks there too', async () => {
      let asked = 0;
      const report = await run(older, newer, 'auto', undefined, { onUnsure: async () => (asked++, 'flow') });
      expect(asked).toBe(1);
      expect(report.mode).toBe('flow');
      expect(report.recognized).toEqual({ mode: 'fixed', sure: false });
    }, 60_000);
  });
});
