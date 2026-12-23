import { OPS, PDFDateString, getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { describe, expect, it } from 'vitest';
import { A3, Content, buildPdf } from '../../scripts/lib/pdf-writer.mjs';
import { PdfOpenError } from '../core/engine';
import { normalizeTexts } from '../core/normalize';
import { DEFAULT_PARAMS } from '../core/params';
import { runPipeline } from '../core/pipeline';
import { normalizeStrokes } from '../core/strokes';
import { resolveVisibility } from '../core/visibility';
import { createPdfjsExtractor } from './pdfjsExtractor';

// Real PDFs through real pdf.js, in Node: the same extraction code the
// browser Worker runs. Every PDF here is generated on the spot.

const dataDir = (name: string) =>
  decodeURIComponent(new URL(`../../node_modules/pdfjs-dist/${name}/`, import.meta.url).pathname);

const engine = createPdfjsExtractor({ getDocument: getDocument as never, OPS, PDFDateString }, () => ({
  params: {
    cMapUrl: dataDir('cmaps'),
    cMapPacked: true,
    standardFontDataUrl: dataDir('standard_fonts'),
    verbosity: 0,
  },
}));

const H = A3.height;
type Draw = (c: InstanceType<typeof Content>) => void;
const page = (draw: Draw, extra: object = {}) => {
  const content = new Content();
  draw(content);
  return { ...A3, content, ...extra };
};

async function textsOf(pdf: Uint8Array, pageIndex = 0) {
  const doc = await engine.open(pdf);
  try {
    return { pages: doc.pages, texts: normalizeTexts((await doc.extract(pageIndex)).texts, DEFAULT_PARAMS.normalize) };
  } finally {
    await doc.close();
  }
}

describe('pdf.js extraction', () => {
  it('reads what AutoCAD notes beside text that it draws as lines, and no other annotation', async () => {
    const notes = [
      { title: 'AutoCAD SHX Text', says: '%%uSECTION%%u', box: [100, 500, 160, 510] },
      { title: 'AutoCAD SHX Text', says: '%%C13 %%P5 45%%D 50%%%', box: [200, 500, 300, 510] },
      { title: 'AutoCAD SHX Text', says: ' ', box: [300, 500, 310, 510] },
      { title: 'A reviewer', says: 'Please check', box: [400, 500, 500, 510] },
    ] as { title: string; says: string; box: [number, number, number, number] }[];
    const noted = async (extra: object) => {
      const doc = await engine.open(buildPdf([page((c) => c.line(100, 500, 160, 510), { notes, ...extra })]));
      try {
        const { texts, noted } = await doc.extract(0);
        expect(texts).toEqual([]);
        return noted!;
      } finally {
        await doc.close();
      }
    };
    const [title, sizes, ...others] = await noted({});
    expect(title).toEqual({ str: 'SECTION', bbox: { x: 100, y: expect.closeTo(H - 510, 3), width: 60, height: expect.closeTo(10, 3) } });
    expect(sizes!.str).toBe('Ø13 ±5 45° 50%');
    expect(others).toEqual([]);
    // On a page that is turned, where the page is as it is seen.
    const [turned] = await noted({ rotate: 90 });
    expect(turned!.bbox).toEqual({ x: expect.closeTo(500, 3), y: expect.closeTo(100, 3), width: expect.closeTo(10, 3), height: expect.closeTo(60, 3) });
  });

  it('reads Japanese and ASCII text at top-left page coordinates', async () => {
    const pdf = buildPdf([
      page((c) => c.text(100, 700, 12, '筋かい').text(300, 600, 10, '910')),
    ]);
    const { pages, texts } = await textsOf(pdf);
    expect(pages[0]!.width).toBeCloseTo(A3.width, 2);
    expect(pages[0]!.height).toBeCloseTo(H, 2);
    expect(texts.map((t) => t.text)).toEqual(['筋かい', '910']);

    const [brace, dim] = texts;
    expect(brace!.x).toBeCloseTo(100, 2);
    expect(brace!.y).toBeCloseTo(H - 700, 2);
    expect(brace!.size).toBeCloseTo(12, 2);
    expect(brace!.bbox.width).toBeCloseTo(36, 1); // three full-width glyphs
    expect(dim!.x).toBeCloseTo(300, 2);
    expect(dim!.y).toBeCloseTo(H - 600, 2);
    expect(dim!.angle).toBe(0);
    // The box sits around the baseline.
    expect(dim!.bbox.y).toBeLessThan(dim!.y);
    expect(dim!.bbox.y + dim!.bbox.height).toBeGreaterThan(dim!.y);
  });

  it('reports the direction of rotated text', async () => {
    const pdf = buildPdf([page((c) => c.text(400, 300, 10, 'Y1', { angle: 90 }))]);
    const { texts } = await textsOf(pdf);
    expect(texts[0]!.text).toBe('Y1');
    expect(texts[0]!.angle).toBeCloseTo(-90, 3); // reads upwards on screen
    expect(texts[0]!.bbox.height).toBeGreaterThan(texts[0]!.bbox.width);
  });

  it('reads vertical writing as a column down the page, each column a text of its own', async () => {
    // 「室内形」 and 「二位置」 set down the page side by side; the second goes on in a run of its own.
    const pdf = buildPdf([
      page((c) =>
        c
          .text(100, 700, 10, '室内形', { vertical: true })
          .text(112, 700, 10, '二位', { vertical: true })
          .text(112, 680, 10, '置', { vertical: true }),
      ),
    ]);
    const { texts } = await textsOf(pdf);
    expect(texts.map((t) => t.text).sort()).toEqual(['二位置', '室内形'].sort());
    const room = texts.find((t) => t.text === '室内形')!;
    expect(room.angle).toBeCloseTo(90, 3);
    expect(room.size).toBeCloseTo(10, 2);
    expect(room.bbox.x).toBeCloseTo(95, 1);
    expect(room.bbox.width).toBeCloseTo(10, 1);
    expect(room.bbox.y).toBeCloseTo(H - 700, 1);
    expect(room.bbox.height).toBeCloseTo(30, 1);
  });

  it('applies /Rotate: size and coordinates are those of the page as shown', async () => {
    const pdf = buildPdf([page((c) => c.text(100, 700, 12, 'X1'), { rotate: 90 })]);
    const { pages, texts } = await textsOf(pdf);
    expect(pages[0]!.width).toBeCloseTo(H, 2);
    expect(pages[0]!.height).toBeCloseTo(A3.width, 2);
    expect(texts[0]!.x).toBeCloseTo(700, 2);
    expect(texts[0]!.y).toBeCloseTo(100, 2);
    expect(texts[0]!.angle).toBeCloseTo(90, 3);
  });

  it('gives every page of a multi-page file', async () => {
    const pdf = buildPdf([page((c) => c.text(10, 10, 8, 'one')), page((c) => c.text(10, 10, 8, 'two'))]);
    expect((await textsOf(pdf, 1)).texts.map((t) => t.text)).toEqual(['two']);
  });

  it('rejects a password-protected PDF as encrypted', async () => {
    const pdf = buildPdf([page((c) => c.text(100, 700, 12, 'SECRET').text(100, 600, 12, '筋かい'))], {
      userPassword: 'kagi',
    });
    const error = await engine.open(pdf.slice()).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(PdfOpenError);
    expect((error as PdfOpenError).reason).toBe('encrypted');

    // It is a real encrypted file: with the password, pdf.js reads it.
    const doc = await getDocument({ data: pdf.slice(), password: 'kagi', verbosity: 0, cMapUrl: dataDir('cmaps'), cMapPacked: true }).promise;
    const content = await (await doc.getPage(1)).getTextContent();
    const strings = content.items.map((item) => ('str' in item ? item.str : ''));
    expect(strings.filter((s) => s !== '')).toEqual(['SECRET', '筋かい']);
    await doc.loadingTask.destroy();
  });

  it('opens a PDF that is only protected against changes', async () => {
    const pdf = buildPdf([page((c) => c.text(100, 700, 12, 'OPEN'))], { ownerPassword: 'owner' });
    const { texts } = await textsOf(pdf);
    expect(texts.map((t) => t.text)).toEqual(['OPEN']);
  });

  it('gives the dates the file says it was made and last changed, in UTC', async () => {
    const pdf = buildPdf([page((c) => c.text(10, 10, 8, 'one'))], {
      info: { CreationDate: "D:20241102093000+09'00'", ModDate: 'D:20250314120000Z' },
    });
    const doc = await engine.open(pdf);
    try {
      expect(doc.dates).toEqual({ created: '2024-11-02T00:30:00.000Z', modified: '2025-03-14T12:00:00.000Z' });
    } finally {
      await doc.close();
    }
  });

  it('gives no date where the file has none, or one it cannot have', async () => {
    const without = await engine.open(buildPdf([page((c) => c.text(10, 10, 8, 'one'))]));
    const unknown = await engine.open(
      buildPdf([page((c) => c.text(10, 10, 8, 'one'))], { info: { CreationDate: 'D:19000101000000', ModDate: 'yesterday' } }),
    );
    try {
      expect(without.dates).toEqual({ created: null, modified: null });
      expect(unknown.dates).toEqual({ created: null, modified: null });
    } finally {
      await without.close();
      await unknown.close();
    }
  });

  it('reads the dates of a file that is only protected against changes', async () => {
    const pdf = buildPdf([page((c) => c.text(10, 10, 8, 'one'))], {
      ownerPassword: 'owner',
      info: { ModDate: 'D:20250314120000Z' },
    });
    const doc = await engine.open(pdf);
    try {
      expect(doc.dates.modified).toBe('2025-03-14T12:00:00.000Z');
    } finally {
      await doc.close();
    }
  });

  it('rejects something that is not a PDF as corrupt', async () => {
    const junk = new TextEncoder().encode('not a pdf at all\n'.repeat(50));
    const error = await engine.open(junk).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(PdfOpenError);
    expect((error as PdfOpenError).reason).toBe('corrupt');
  });
});

describe('pipeline on real PDFs', () => {
  const grid = (c: InstanceType<typeof Content>) => {
    for (let i = 0; i < 6; i++) c.text(100 + i * 150, 60, 8, `X${i + 1}`);
    for (let j = 0; j < 4; j++) c.text(40, 150 + j * 150, 8, `Y${j + 1}`);
    c.text(900, 40, 14, '1F FRAMING PLAN');
  };

  const run = (older: Uint8Array, newer: Uint8Array) =>
    runPipeline({ name: 'old.pdf', bytes: older }, { name: 'new.pdf', bytes: newer }, {
      engine,
      tool: { name: 'pdf-sabun', version: 'test' },
      now: () => new Date(0),
    });

  it('finds a changed value, a removed label, an added note; hides nothing else', async () => {
    const older = buildPdf([
      page((c) => {
        grid(c);
        c.text(300, 400, 6, '910');
        c.text(500, 500, 5, '筋かい');
      }),
    ]);
    const newer = buildPdf([
      page((c) => {
        grid(c);
        c.text(300, 400, 6, '1820');
        c.text(700, 300, 6, '間仕切壁新設');
      }),
    ]);
    const report = await run(older, newer);
    expect(report.items.map((i) => [i.kind, i.oldValue, i.newValue])).toEqual([
      ['removed', '筋かい', null],
      ['changed', '910', '1820'],
      ['added', null, '間仕切壁新設'],
    ]);
    expect(report.pages[0]!.alignment.method).toBe('identity');
  });

  it('takes text runs as pdf.js splits them: a space in CJK text makes two runs', async () => {
    // Recorded behaviour, not a goal: runs are joined only across a gap too
    // small to be a column gap, and this one (a whole space) is wider.
    const pdf = buildPdf([page((c) => c.text(700, 300, 6, '間仕切壁 新設'))]);
    expect((await textsOf(pdf)).texts.map((t) => t.text)).toEqual(['間仕切壁', '新設']);
  });

  it('classifies text that only changed position as moved, not as a change', async () => {
    const note = 'NOTE: ALL DIMENSIONS IN MILLIMETRES';
    const older = buildPdf([page((c) => (grid(c), c.text(100, 760, 7, note)))]);
    const newer = buildPdf([page((c) => (grid(c), c.text(117, 772, 7, note)))]);
    const report = await run(older, newer);
    expect(report.items).toHaveLength(1);
    expect(report.items[0]).toMatchObject({ kind: 'moved', oldValue: note, newValue: note });
    expect(report.items[0]!.newBox!.x - report.items[0]!.oldBox!.x).toBeCloseTo(17, 1);
  });

  it('does not report full-width versus half-width spelling (NFKC)', async () => {
    const older = buildPdf([page((c) => (grid(c), c.text(300, 400, 6, '１８２０')))]);
    const newer = buildPdf([page((c) => (grid(c), c.text(300, 400, 6, '1820')))]);
    const report = await run(older, newer);
    // Same content after NFKC; the glyphs differ in width and font, so it may
    // only ever show up as a style change, never as different content.
    expect(report.items.every((i) => i.oldValue === i.newValue)).toBe(true);
    expect(report.items.filter((i) => i.kind === 'added' || i.kind === 'removed')).toEqual([]);
  });

  it('marks a surplus page as added and records both hashes', async () => {
    const one = page(grid);
    const report = await run(buildPdf([one]), buildPdf([one, page((c) => c.text(50, 50, 8, 'extra'))]));
    expect(report.items).toHaveLength(1);
    expect(report.items[0]).toMatchObject({ kind: 'added', target: 'page', page: 1 });
    expect(report.files.old.sha256).toMatch(/^[0-9a-f]{64}$/);
    expect(report.files.old.sha256).not.toBe(report.files.new.sha256);
  });
});

describe('pdf.js extraction: how things were painted', () => {
  const contentOf = async (pdf: Uint8Array) => {
    const doc = await engine.open(pdf);
    try {
      return await doc.extract(0);
    } finally {
      await doc.close();
    }
  };

  it('reads stroked lines in page coordinates with width, colour and dash', async () => {
    const { paths, unplacedTexts } = await contentOf(
      buildPdf([
        page((c) =>
          c
            .lineWidth(0.7)
            .line(100, 700, 400, 700)
            .strokeColor(1, 0, 0)
            .dash([6, 3], 1)
            .line(100, 600, 100, 500),
        ),
      ]),
    );
    expect(unplacedTexts).toBe(0);
    expect(paths).toHaveLength(2);
    const [first, second] = paths;
    expect(first!.subpaths[0]![0]!.map((v) => +v.toFixed(2))).toEqual([100, +(H - 700).toFixed(2), 400, +(H - 700).toFixed(2)]);
    expect(first!.stroke!.width).toBeCloseTo(0.7, 4);
    expect(first!.stroke).toMatchObject({ color: '#000000', alpha: 1, dash: [] });
    expect(second!.stroke).toMatchObject({ color: '#ff0000', dash: [6, 3], dashPhase: 1 });
    expect(second!.order).toBeGreaterThan(first!.order);
  });

  it('reads a rectangle as four closed sides and a curve as a curve', async () => {
    const { paths } = await contentOf(
      buildPdf([page((c) => c.rect(100, 100, 50, 30).curve(0, 0, 0, 50, 50, 100, 100, 100))]),
    );
    expect(paths[0]!.subpaths[0]).toHaveLength(4);
    expect(paths[1]!.subpaths[0]![0]).toHaveLength(8);
  });

  it('follows /Rotate for paths as for text', async () => {
    const { paths } = await contentOf(buildPdf([page((c) => c.line(100, 700, 400, 700), { rotate: 90 })]));
    expect(paths[0]!.subpaths[0]![0]!.map((v) => +v.toFixed(2))).toEqual([700, 100, 700, 400]);
  });

  it('tells invisible text, layers that are off, clips and fills apart', async () => {
    const pdf = buildPdf(
      [
        page((c) => {
          c.text(100, 700, 10, 'seen');
          c.text(100, 680, 10, 'unseen', { invisible: true });
          c.layer('draft', (d) => d.text(100, 660, 10, 'draft').line(0, 0, 10, 10));
          c.layer('final', (d) => d.text(100, 640, 10, 'final'));
          c.clipped(0, 0, 200, 200, (d) => d.text(50, 50, 10, 'clipped').line(0, 100, 500, 100));
          c.mask(300, 300, 100, 50);
        }),
      ],
      { layers: [{ name: 'draft', on: false }, { name: 'final', on: true }] },
    );
    const { texts, paths, clips } = await contentOf(pdf);
    const by = Object.fromEntries(texts.map((t) => [t.str, t]));
    expect(by.seen).toMatchObject({ invisible: false, layerOn: true, clip: -1 });
    expect(by.unseen).toMatchObject({ invisible: true });
    expect(by.draft).toMatchObject({ layerOn: false });
    expect(by.final).toMatchObject({ layerOn: true });
    expect(by.clipped!.clip).toBeGreaterThanOrEqual(0);
    expect(clips).toHaveLength(1);

    const [layerLine, clippedLine, mask] = paths;
    expect(layerLine).toMatchObject({ layerOn: false });
    expect(clippedLine!.clip).toBe(by.clipped!.clip);
    expect(mask!.stroke).toBeNull();
    expect(mask!.fill).toEqual({ color: '#ffffff', alpha: 1, evenOdd: false });
    expect(mask!.order).toBeGreaterThan(by.seen!.order);
  });

  it('gives the same canonical strokes for both ways of writing a dashed line', async () => {
    const canonical = async (draw: Draw) => {
      const content = await contentOf(buildPdf([page(draw)]));
      return normalizeStrokes(
        resolveVisibility(content, DEFAULT_PARAMS.visibility).strokes,
        DEFAULT_PARAMS.strokes,
      );
    };
    const byPattern = await canonical((c) => c.dash([6, 3]).line(100, 500, 190, 500));
    const byHand = await canonical((c) => {
      for (let x = 100; x < 190; x += 9) c.line(x, 500, x + 6, 500);
    });
    // One line, of ten dashes.
    expect(byPattern).toHaveLength(1);
    expect(byPattern[0]!.dashes).toHaveLength(20);
    expect(byPattern).toEqual(byHand);
  });
});

describe('pipeline on real PDFs: visibility and strokes', () => {
  const sheet: Draw = (c) => {
    for (let i = 0; i < 6; i++) c.text(100 + i * 150, 60, 8, `X${i + 1}`);
    for (let j = 0; j < 4; j++) c.text(40, 150 + j * 150, 8, `Y${j + 1}`);
    c.lineWidth(0.5).rect(80, 100, 900, 600);
    c.line(380, 100, 380, 700);
  };
  const run = (older: Uint8Array, newer: Uint8Array) =>
    runPipeline({ name: 'old.pdf', bytes: older }, { name: 'new.pdf', bytes: newer }, {
      engine,
      tool: { name: 'pdf-sabun', version: 'test' },
      now: () => new Date(0),
    });
  const brief = (report: Awaited<ReturnType<typeof run>>) =>
    report.items.map((i) => [i.target, i.kind, i.target === 'text' ? (i.newValue ?? i.oldValue) : i.count]);
  const both = (older: Draw, newer: Draw, options?: Parameters<typeof buildPdf>[1]) =>
    run(buildPdf([page((c) => (sheet(c), older(c)))], options), buildPdf([page((c) => (sheet(c), newer(c)))], options));

  it('reports nothing for the same drawing', async () => {
    const report = await both(() => {}, () => {});
    expect(report.items).toEqual([]);
    expect(report.pages[0]!.strokeCount).toEqual({ old: 5, new: 5 });
  });

  it('reports an added partition as one item, and a removed one', async () => {
    const wall: Draw = (c) => c.line(600, 100, 600, 400).line(600, 400, 980, 400);
    const added = await both(() => {}, wall);
    expect(brief(added)).toEqual([['stroke', 'added', 2]]);
    expect(added.items[0]!.oldBox).toBeNull();
    expect(added.items[0]!.newBox!.width).toBeCloseTo(380, 1);
    expect(brief(await both(wall, () => {}))).toEqual([['stroke', 'removed', 2]]);
  });

  it('treats text and lines under a white mask as gone', async () => {
    const note: Draw = (c) => c.text(500, 300, 8, 'OLD NOTE').line(480, 290, 560, 290);
    const report = await both(note, (c) => (note(c), c.mask(470, 280, 100, 40)));
    expect(brief(report)).toEqual([
      ['text', 'removed', 'OLD NOTE'],
      ['stroke', 'removed', 1],
    ]);
    expect(report.pages[0]!.hidden.new).toEqual({ texts: 1, strokes: 1 });
  });

  it('reports only the masked stretch of a line that is partly covered', async () => {
    const report = await both(() => {}, (c) => c.mask(360, 300, 40, 100));
    expect(brief(report)).toEqual([['stroke', 'removed', 1]]);
    const box = report.items[0]!.oldBox!;
    expect(box.x).toBeCloseTo(380, 1);
    expect(box.height).toBeCloseTo(100, 1);
  });

  it('does not report what is drawn again on top of a mask', async () => {
    const report = await both(
      (c) => c.text(500, 300, 8, '910'),
      (c) => c.text(500, 300, 8, '910').mask(490, 290, 60, 30).text(500, 300, 8, '1820'),
    );
    expect(brief(report)).toEqual([['text', 'changed', '1820']]);
  });

  it('ignores invisible text', async () => {
    const report = await both(() => {}, (c) => c.text(500, 300, 8, 'OCR GHOST', { invisible: true }));
    expect(report.items).toEqual([]);
    expect(report.pages[0]!.hidden.new.texts).toBe(1);
  });

  it('ignores a layer that is off, and sees it once it is on', async () => {
    const extra: Draw = (c) => c.layer('work', (d) => d.text(500, 300, 8, 'DRAFT').line(480, 290, 560, 290));
    const off = { layers: [{ name: 'work', on: false }] };
    const on = { layers: [{ name: 'work', on: true }] };
    const base = buildPdf([page(sheet)], off);
    const withOff = await run(base.slice(), buildPdf([page((c) => (sheet(c), extra(c)))], off));
    expect(withOff.items).toEqual([]);
    const withOn = await run(base.slice(), buildPdf([page((c) => (sheet(c), extra(c)))], on));
    expect(brief(withOn)).toEqual([
      ['text', 'added', 'DRAFT'],
      ['stroke', 'added', 1],
    ]);
  });

  it('ignores what lies outside the clip, and keeps the part of a line inside', async () => {
    const report = await both(() => {}, (c) =>
      c.clipped(500, 200, 100, 100, (d) => d.text(700, 250, 8, 'OUTSIDE').line(450, 250, 900, 250)),
    );
    expect(brief(report)).toEqual([['stroke', 'added', 1]]);
    const box = report.items[0]!.newBox!;
    expect(box.x).toBeCloseTo(500, 1);
    expect(box.width).toBeCloseTo(100, 1);
  });

  it('does not report a dashed line rewritten from a pattern into single dashes', async () => {
    const report = await both(
      (c) => c.dash([6, 3]).line(500, 300, 680, 300).dash([]),
      (c) => {
        for (let x = 500; x < 680; x += 9) c.line(x, 300, x + 6, 300);
      },
    );
    expect(report.items).toEqual([]);
  });

  it('folds a detail that moved as a whole into one "moved only" item', async () => {
    const detail = (x: number, y: number): Draw => (c) =>
      c.rect(x, y, 60, 40).line(x, y, x + 60, y + 40).curve(x, y + 40, x + 20, y + 60, x + 40, y + 60, x + 60, y + 40);
    const report = await both(detail(500, 300), detail(700, 450));
    expect(brief(report)).toEqual([['stroke', 'moved', 6]]);
    const [item] = report.items;
    expect(item!.newBox!.x - item!.oldBox!.x).toBeCloseTo(200, 1);
    expect(item!.newBox!.y - item!.oldBox!.y).toBeCloseTo(-150, 1);
  });

  it('reports only what changed on a drawing put out again: cut elsewhere, a fraction off, a near black', async () => {
    const xs = [450, 500, 550, 600, 650, 700];
    const grid = (again: boolean): Draw => (c) => {
      // The second time: #2c2e35 for black, the columns a third of a point to
      // the right, and the rows cut where a column crosses them, at its ink.
      if (again) c.strokeColor(0.173, 0.18, 0.208);
      c.lineWidth(0.48);
      for (const x of xs) c.line(x + (again ? 0.3 : 0), 150, x + (again ? 0.3 : 0), 350);
      for (let y = 150; y <= 350; y += 50) {
        if (!again) c.line(450, y, 700, y);
        else for (let k = 1; k < xs.length; k++) c.line(xs[k - 1]! + 0.54, y, xs[k]! + 0.06, y);
      }
      // A piece at a corner, the first time only.
      if (!again) c.line(449.8, 149.8, 450.2, 150.2);
      c.strokeColor(0, 0, 0);
    };
    const report = await both(
      (c) => (grid(false)(c), c.text(470, 380, 8, '1820')),
      (c) => (grid(true)(c), c.text(470, 380, 8, '3640'), c.lineWidth(0.48).line(800, 200, 850, 200)),
    );
    expect(brief(report)).toEqual([
      ['text', 'changed', '3640'],
      ['stroke', 'added', 1],
    ]);
  });

  it('reports a wall that moved on its own as a change, not as moved', async () => {
    const report = await both(
      (c) => c.line(600, 100, 600, 700),
      (c) => c.line(650, 100, 650, 700),
    );
    expect(brief(report).sort()).toEqual([
      ['stroke', 'added', 1],
      ['stroke', 'removed', 1],
    ]);
  });
});

describe('pdf.js rasterising', () => {
  const dark = (pixels: Uint8ClampedArray, width: number, x: number, y: number) =>
    pixels[(y * width + x) * 4]! < 128;

  it('draws a region of a page on white, top-left first', async () => {
    const pdf = buildPdf([page((c) => c.lineWidth(4).line(100, H - 50, 300, H - 50))]);
    const doc = await engine.open(pdf);
    try {
      // 2 px per point, starting at the point (90, 40): 120 × 20 points.
      const pixels = await doc.rasterize({ pageIndex: 0, scale: 2, x: 90, y: 40 }, 240, 40);
      expect(pixels).toHaveLength(240 * 40 * 4);
      expect(dark(pixels, 240, 100, 20)).toBe(true); // on the line: (140, 50)
      expect(dark(pixels, 240, 10, 20)).toBe(false); // left of its start: (95, 50)
      expect(dark(pixels, 240, 100, 5)).toBe(false); // above it: (140, 42.5)
      expect(pixels[3]).toBe(255); // paper is opaque white
      expect(pixels[0]).toBe(255);
    } finally {
      await doc.close();
    }
  });

  it('still extracts after rasterising, and the other way round', async () => {
    const pdf = buildPdf([page((c) => c.text(100, 700, 12, 'A1').line(100, 600, 300, 600))]);
    const doc = await engine.open(pdf);
    try {
      const before = await doc.extract(0);
      await doc.rasterize({ pageIndex: 0, scale: 1, x: 0, y: 0 }, 200, 200);
      const after = await doc.extract(0);
      expect(after.texts.map((t) => t.str)).toEqual(before.texts.map((t) => t.str));
      expect(after.paths).toHaveLength(before.paths.length);
    } finally {
      await doc.close();
    }
  });
});

describe('the residual on real PDFs', () => {
  const frame = (c: InstanceType<typeof Content>) =>
    c.text(100, 700, 12, 'X1').text(300, 700, 12, 'X2').text(500, 700, 12, 'X3').text(100, 500, 12, 'Y1');
  const run = (older: Draw, newer: Draw) =>
    runPipeline(
      { name: 'a.pdf', bytes: buildPdf([page(older)]) },
      { name: 'b.pdf', bytes: buildPdf([page(newer)]) },
      { engine, tool: { name: 't', version: '0' }, now: () => new Date(0) },
    );

  it('finds nothing in the same drawing', async () => {
    const draw: Draw = (c) => frame(c).line(100, 300, 400, 300).mask(600, 300, 50, 30, [0.5, 0.5, 0.5]);
    const report = await run(draw, draw);
    expect(report.items).toEqual([]);
    expect(report.pages[0]!.residual).toMatchObject({ differing: 0, unexplained: 0 });
  });

  it('reports a filled area that appeared as unexplained', async () => {
    const report = await run(
      (c) => frame(c),
      (c) => frame(c).mask(600, 300, 50, 30, [0.5, 0.5, 0.5]),
    );
    expect(report.items).toHaveLength(1);
    const [item] = report.items;
    expect(item).toMatchObject({ kind: 'unexplained', target: 'region' });
    // To the pixel: half a point at the default scale.
    const box = item!.newBox!;
    expect(Math.abs(box.x - 600)).toBeLessThanOrEqual(0.5);
    expect(Math.abs(box.y - (H - 330))).toBeLessThanOrEqual(0.5);
    expect(Math.abs(box.width - 50)).toBeLessThanOrEqual(0.5);
    expect(Math.abs(box.height - 30)).toBeLessThanOrEqual(0.5);
  });

  it('lets text and stroke changes account for their own pixels', async () => {
    const report = await run(
      (c) => frame(c).text(300, 400, 10, '910').text(600, 600, 10, '筋かい').line(100, 300, 400, 300),
      (c) =>
        frame(c)
          .text(300, 400, 10, '1820')
          .text(650, 200, 14, '新設', { angle: 30 })
          .line(100, 300, 300, 300)
          .lineWidth(2)
          .line(500, 100, 700, 250)
          .curve(100, 100, 150, 180, 250, 180, 300, 100),
    );
    expect(report.items.map((i) => i.kind)).not.toContain('unexplained');
    expect(report.pages[0]!.residual!.differing).toBeGreaterThan(0);
  });

  it('compares a shifted sheet in the aligned frame', async () => {
    const shifted = (c: InstanceType<typeof Content>) =>
      c.text(130.4, 720, 12, 'X1').text(330.4, 720, 12, 'X2').text(530.4, 720, 12, 'X3').text(130.4, 520, 12, 'Y1');
    const report = await run(
      (c) => frame(c).line(100, 300, 400, 300).mask(600, 300, 50, 30, [0.5, 0.5, 0.5]),
      (c) => shifted(c).line(130.4, 320, 430.4, 320).mask(630.4, 320, 50, 30, [0.5, 0.5, 0.5]),
    );
    expect(report.pages[0]!.transform.dx).toBeCloseTo(30.4, 1);
    expect(report.items).toEqual([]);
  });

  it('calls a file without text and paths pictures-only', async () => {
    const report = await run(
      (c) => c,
      (c) => frame(c),
    );
    expect(report.files.old.imageOnly).toBe(true);
    expect(report.files.new.imageOnly).toBe(false);
  });
});

describe('a file that is nothing but a picture', () => {
  // A 40 × 30 scan of a "drawing": two lines, and optionally a blot.
  const scan = (blot: boolean) => {
    const gray = new Uint8Array(40 * 30).fill(255);
    for (let x = 4; x < 36; x++) gray[10 * 40 + x] = 0;
    for (let y = 4; y < 26; y++) gray[y * 40 + 20] = 0;
    if (blot) for (let y = 20; y < 24; y++) for (let x = 28; x < 34; x++) gray[y * 40 + x] = 60;
    return buildPdf([page((c) => c.image(100, 100, 800, 600, 40, 30, gray))]);
  };
  const run = (older: Uint8Array, newer: Uint8Array) =>
    runPipeline(
      { name: 'a.pdf', bytes: older },
      { name: 'b.pdf', bytes: newer },
      { engine, tool: { name: 't', version: '0' }, now: () => new Date(0) },
    );

  it('is said to be pictures-only and compared by pixels', async () => {
    const same = await run(scan(false), scan(false));
    expect(same.files.old.imageOnly).toBe(true);
    expect(same.files.new.imageOnly).toBe(true);
    expect(same.items).toEqual([]);

    const report = await run(scan(false), scan(true));
    expect(report.items).toHaveLength(1);
    const [item] = report.items;
    expect(item!.kind).toBe('unexplained');
    // The blot: image pixels 28…34 × 20…24, each 20 points wide, from the top.
    const box = item!.newBox!;
    expect(box.x).toBeGreaterThan(100 + 28 * 20 - 25);
    expect(box.x + box.width).toBeLessThan(100 + 34 * 20 + 25);
    expect(box.y).toBeGreaterThan(H - 700 + 20 * 20 - 25);
    expect(box.y + box.height).toBeLessThan(H - 700 + 24 * 20 + 25);
  });
});
