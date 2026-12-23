import { describe, expect, it } from 'vitest';
import { DEFAULT_PARAMS } from '../params';
import { linesAround, type Drawing } from './drawing';
import { figureIn, figuresOf } from './figures';
import { figure, frame, line, named, sheet, table, word } from './testSheet';
import { seriesOf, titlesOf } from './titles';

const { squares } = DEFAULT_PARAMS.where;
const labels = Array.from({ length: 12 }, (_, n) => word('柱', 500 + 8 * n, 30, 6));

/** The figures of a sheet by their names, or by a place in each: what is drawn at (x, y) is of which. */
const read = (drawing: Drawing) => figuresOf(drawing, titlesOf(drawing, linesAround(drawing.lines)), null, squares);
const at = (drawing: Drawing, x: number, y: number) => figureIn(read(drawing), { x, y })?.name ?? null;
const under = (text: string, x: number, y: number, size = 10) => ({ words: [named(text, x, y, size)], lines: [line(x - 40, y + 7, x + 40, y + 7)] });

describe('figuresOf', () => {
  it('gives each title what is drawn over it, two plans side by side', () => {
    const drawing = sheet(
      { words: labels }, { lines: figure(150, 200, 300, 350) }, { lines: figure(620, 200, 300, 350) }, under('1階平面図', 300, 600), under('2階平面図', 770, 600),
    );
    expect([at(drawing, 160, 210), at(drawing, 440, 540), at(drawing, 640, 400), at(drawing, 1100, 700)]).toEqual(['1階平面図', '1階平面図', '2階平面図', null]);
  });

  it('…or under it, where the sheet has its titles there', () => {
    const drawing = sheet(
      { words: labels },
      ...[['正面図', 200], ['側面図', 520], ['平面図', 840]].flatMap(([text, x]) => [
        under(text as string, x as number, 90), { lines: figure((x as number) - 80, 120, 160, 200) },
      ]),
      ...[['A-A断面図', 200], ['B-B断面図', 700]].flatMap(([text, x]) => [
        under(text as string, x as number, 420), { lines: figure((x as number) - 80, 450, 160, 200) },
      ]),
    );
    expect([
      at(drawing, 200, 200), at(drawing, 520, 200), at(drawing, 840, 200), at(drawing, 200, 550), at(drawing, 700, 550),
    ]).toEqual(['正面図', '側面図', '平面図', 'A-A断面図', 'B-B断面図']);
  });

  it('keeps to the cells that details are ruled in, a table among them too', () => {
    const cells = [0, 1, 2].flatMap((row) => [0, 1, 2].map((column) => ({ x: 60 + 350 * column, y: 40 + 250 * row, name: `DETAIL ${row * 3 + column + 1}` })));
    const drawing = sheet(
      { words: labels.map((one) => ({ ...one, text: 'TYP' })) },
      // As they come out of the drawing: each rule in one, whatever cells it is between.
      { lines: [...[60, 410, 760, 1110].map((x) => line(x, 40, x, 790)), ...[40, 290, 540, 790].map((y) => line(60, y, 1110, y))] },
      ...cells.map(({ x, y, name }) => ({ words: [word(name, x + 20, y + 230, 12)] })),
      ...cells.slice(0, 8).map(({ x, y }, n) => ({ lines: figure(x + 60 + 10 * (n % 3), y + 30, 180, 150) })),
      table(850, 560, [60, 60, 60], [['STUD', 'GAGE', 'SPAN'], ['362S', '33', '10'], ['600S', '43', '12']]),
    );
    for (const { x, y, name } of cells.slice(0, 8)) expect(at(drawing, x + 150, y + 100), name).toBe(name);
  });

  it('…and to cells that differ in width from one row of them to the next', () => {
    const cells = [[60, 40, 525], [585, 40, 525], [60, 415, 350], [410, 415, 350], [760, 415, 350]].map(([x, y, width], n) => ({
      x: x!,
      y: y!,
      width: width!,
      name: `DETAIL ${n + 1}`,
    }));
    const rules = [
      ...[60, 1110].map((x) => line(x, 40, x, 790)), ...[40, 415, 790].map((y) => line(60, y, 1110, y)), line(585, 40, 585, 415), line(410, 415, 410, 790),
      line(760, 415, 760, 790),
    ];
    const drawing = sheet(
      { words: labels.map((one) => ({ ...one, text: 'TYP' })), lines: rules },
      ...cells.map(({ x, y, width, name }) => ({ words: [word(name, x + 20, y + 350, 12)], lines: figure(x + 40, y + 30, width - 80, 250) })),
    );
    for (const { x, y, width, name } of cells) expect(at(drawing, x + width / 2, y + 150), name).toBe(name);
  });

  it('gives a title that stands right at those of two figures side by side all that these are of', () => {
    const below = (x: number, name: string) => [
      under(name, x + 120, 300), under(name, x + 330, 300), { lines: [...figure(x + 40, 100, 160, 170), ...figure(x + 250, 100, 160, 170)] },
    ] as const;
    const post = (text: string, x: number) => ({ words: [named(text, x + 220, 324, 13)], lines: [line(x + 20, 333, x + 430, 333)] });
    const sections = sheet(
      { words: labels }, ...below(60, 'SECTION'), post('POST AT WEST ELEVATION', 60), ...below(620, 'SECTION'), post('POST AT EAST ELEVATION', 620),
      under('ROOF PLAN', 300, 700), { lines: figure(100, 400, 400, 270) },
    );
    expect(read(sections).map(({ name }) => name).sort()).toEqual([
      'POST AT EAST ELEVATION', 'POST AT WEST ELEVATION', 'ROOF PLAN', 'SECTION', 'SECTION', 'SECTION', 'SECTION',
    ]);
    const post1 = read(sections).find(({ name }) => name === 'POST AT WEST ELEVATION')!;
    expect(post1.box.x).toBeCloseTo(100, -1);
    expect(post1.box.x + post1.box.width).toBeCloseTo(470, -1);
    // Over them, in letters as large as theirs, where the titles stand over their figures.
    const filter = sheet(
      { words: labels }, under('底フィルター図(参考)', 300, 100, 12), under('平面図', 252, 130, 12), under('断面図', 348, 130, 12),
      { lines: [...figure(210, 150, 80, 100), ...figure(310, 150, 80, 100)] }, under('正面図', 850, 100, 12), { lines: figure(700, 130, 300, 300) },
    );
    expect([at(filter, 220, 200), at(filter, 380, 200), at(filter, 300, 100), at(filter, 800, 200)]).toEqual(['平面図', '断面図', '底フィルター図(参考)', '正面図']);
    expect(read(filter).find(({ name }) => name === '底フィルター図(参考)')!.box.width).toBeCloseTo(180, -1);
  });

  it('are none where only one is named, or it cannot be told which belongs to which', () => {
    expect(read(sheet({ words: labels }, { lines: figure(150, 200, 300, 350) }, under('1階平面図', 300, 600)))).toEqual([]);
    // Two names in the middle of one drawing.
    const within = sheet(
      { words: labels }, { lines: figure(100, 100, 900, 600) }, { lines: figure(130, 130, 800, 500) }, under('平面図', 400, 380), under('断面図', 640, 420),
    );
    expect(read(within)).toEqual([]);
  });

  it('takes what stands alone between two figures for no reason to part them there', () => {
    // An arrow to the north, nearer to the first plan.
    const drawing = sheet(
      { words: labels }, { lines: figure(150, 200, 300, 350) }, { lines: frame(470, 210, 60, 60) }, { lines: figure(640, 200, 300, 350) },
      under('1階平面図', 300, 600), under('2階平面図', 790, 600),
    );
    expect([at(drawing, 440, 500), at(drawing, 660, 500)]).toEqual(['1階平面図', '2階平面図']);
  });
});

describe('figuresOf numbered titles', () => {
  const read = (drawing: Drawing) => {
    const found = figuresOf(drawing, seriesOf(drawing.words)[0] ?? [], null, squares, true);
    return (x: number, y: number) => figureIn(found, { x, y })?.name ?? null;
  };
  const heading = (text: string, x: number, y: number) => ({ words: [word(text, x, y, 10)] });

  it('gives each all that is under it, however far apart that is, tables too', () => {
    const at = read(
      sheet(
        heading('(a) 立形', 100, 80), { lines: figure(180, 110, 200, 150) }, heading('(b) 横形', 100, 320), { lines: figure(300, 360, 200, 120) },
        { lines: figure(620, 360, 60, 60) }, heading('(c) 寸法', 100, 540),
        table(120, 570, [80, 80, 80], [['記号', '長さ', '質量'], ['A-1', '500', '20kg'], ['A-2', '600', '24kg']]),
      ),
    );
    expect([at(200, 200), at(350, 400), at(650, 390), at(200, 600)]).toEqual(['(a) 立形', '(b) 横形', '(b) 横形', '(c) 寸法']);
  });

  it('…with all that is drawn under a heading, however far apart, but not what is only written there', () => {
    const at = read(sheet(
      heading('(b) ボールジョイント', 120, 60), { lines: [
        ...figure(120, 90, 200, 160), ...figure(120, 380, 200, 160),
      ] }, { words: [named('〔平面〕', 220, 262, 8), named('〔断面〕', 220, 552, 8)] },
      heading('(c) スリークッション', 700, 60), { lines: [
        ...figure(700, 90, 200, 160), ...figure(700, 380, 200, 160),
      ] }, { words: [named('施設整備課', 800, 790, 8)] },
    ));
    expect([
      at(200, 200), at(200, 500), at(800, 200), at(800, 500), at(800, 790),
    ]).toEqual(['(b) ボールジョイント', '(b) ボールジョイント', '(c) スリークッション', '(c) スリークッション', null]);
  });

  it('…also where all of them stand to the left of their figures: no cut goes between a title and its own', () => {
    const at = read(sheet(
      heading('(a) 立形', 100, 90), { lines: figure(420, 135, 200, 180) }, heading('(b) 横形', 100, 360), { lines: figure(400, 405, 220, 180) },
    ));
    expect([at(500, 200), at(500, 500)]).toEqual(['(a) 立形', '(b) 横形']);
  });

  it('…and what is over it, where they stand under their figures', () => {
    const at = read(sheet(
      { lines: figure(180, 60, 200, 150) }, heading('図1 充電回路', 230, 230), { lines: figure(180, 300, 200, 150) }, heading('図2 点火回路', 230, 470),
    ));
    expect([at(200, 100), at(200, 400)]).toEqual(['図1 充電回路', '図2 点火回路']);
  });

  it('gives a figure its labels, too, that stand under the one beside it: they hang together with nothing else', () => {
    const callouts = [['モルタル', 330], ['コンクリート', 380], ['D13円環', 430], ['砕石', 480]] as const;
    const at = read(
      sheet(heading('(a) SC-1', 130, 80), heading('(b) SC-4', 430, 80), { lines: [...figure(120, 110, 150, 130), ...figure(400, 110, 200, 420)] }, {
        words: callouts.map(([text, y]) => word(text, 230, y)),
        lines: callouts.map(([text, y]) => line(word(text, 230, y).bbox.x + word(text, 230, y).bbox.width + 4, y, 430, y + 6)),
      }),
    );
    expect([at(200, 170), at(500, 300)]).toEqual(['(a) SC-1', '(b) SC-4']);
    expect(callouts.map(([, y]) => at(245, y))).toEqual(callouts.map(() => '(b) SC-4'));
    // What is empty beside them is of none.
    expect(at(140, 400)).toBeNull();
  });

  it('…and leaves it its own, though a line goes on from there to the other', () => {
    const at = read(sheet(
      heading('(a) SC-1', 130, 80), heading('(b) SC-4', 430, 80),
      { lines: [...figure(120, 110, 150, 200), ...figure(400, 110, 200, 200), line(200, 340, 520, 340), line(200, 300, 200, 344), line(520, 300, 520, 344)] },
    ));
    expect([at(200, 200), at(250, 341), at(500, 200)]).toEqual(['(a) SC-1', '(a) SC-1', '(b) SC-4']);
  });

  it('…and the end of a long figure from over a small one: more than a line or two goes on there', () => {
    // The title of (b) stands over the right end of (a), and its own small figure between the two.
    const at = read(sheet(
      heading('(a) A-A断面図', 300, 80), heading('(b) 孔詳細図', 520, 80),
      { lines: [...figure(120, 150, 480, 190), ...[170, 190, 230, 250, 290, 310].map((y) => line(120, y, 600, y)), ...figure(535, 95, 34, 24)] },
    ));
    expect([at(200, 200), at(560, 200), at(590, 330), at(550, 105)]).toEqual(['(a) A-A断面図', '(a) A-A断面図', '(a) A-A断面図', '(b) 孔詳細図']);
  });

  it('…and all that is no label but as large as the figures: the cut is what tells of it', () => {
    // The pipe hangs on the ceiling, which goes on to the section; its dimensions, no less to draw, are at the title.
    const hangers = [100, 190, 280, 370, 460];
    const pipe = [line(60, 100, 700, 100), line(80, 150, 480, 150), ...hangers.map((x) => line(x, 100, x, 150))];
    const dimensions = [200, 215, 230].flatMap((y) => [line(100, y, 460, y), ...hangers.map((x) => line(x, y - 7, x, y + 7))]);
    const at = read(sheet(
      { lines: [...pipe, ...dimensions] }, heading('図1 立面図', 280, 270), { lines: figure(560, 100, 120, 150) }, heading('図2 断面図', 620, 270),
    ));
    expect([at(620, 200), at(280, 215)]).toEqual(['図2 断面図', '図1 立面図']);
    expect(at(280, 130)).not.toBe('図2 断面図');
  });

  it('cuts the sheet so that no figure is cut to pieces, not where the first cut is the cheapest', () => {
    // Two columns, the figures in them not level: a cut across, under (a), only
    // meets the pipe of (d); one down the sheet, between the columns, all of
    // the left end of (e).
    const dense = (y: number) => [
      ...figure(80, y, 370, 190), ...Array.from({ length: 36 }, (_, n) => line(90 + 10 * n, y, 90 + 10 * n, y + 190)),
      ...Array.from({ length: 9 }, (_, n) => line(80, y + 10 + 20 * n, 450, y + 10 + 20 * n)),
    ];
    const at = read(
      sheet(
        { words: [
          word('(a) 分岐', 200, 60, 10), word('(b) 放熱器', 460, 60, 10), word('(c) 曲り管及び偏心継手(蒸気配管)', 260, 300, 10), word('(d) 継手', 460, 220, 10),
          word('(e) 偏心継手', 460, 400, 10),
        ] },
        { lines: [...dense(80), ...figure(480, 80, 200, 110), ...dense(320), line(490, 235, 490, 330), ...figure(480, 330, 200, 50)] },
        { lines: [...figure(440, 420, 260, 90), ...[430, 440, 455, 470, 480, 495].map((y) => line(440, y, 700, y))] },
      ),
    );
    expect([at(200, 200), at(600, 130), at(200, 340), at(200, 490), at(490, 250), at(600, 350), at(600, 460)]).toEqual([
      '(a) 分岐', '(b) 放熱器', '(c) 曲り管及び偏心継手(蒸気配管)', '(c) 曲り管及び偏心継手(蒸気配管)', '(d) 継手', '(d) 継手', '(e) 偏心継手',
    ]);
  });

  it('gives a table that stands under two of them to neither, nor what comes after it', () => {
    const under = table(120, 420, [150, 150, 150, 150], [['記号', '長さ', '質量', 'ふた'], ['A-1', '500', '20kg', 'B-1'], ['A-2', '600', '24kg', 'B-2']]);
    const at = read(sheet(
      heading('(a) 角形', 150, 80), heading('(b) 丸形', 500, 80), { lines: figure(140, 110, 200, 250) }, { lines: figure(490, 110, 200, 250) }, under,
      { lines: figure(150, 520, 40, 40) },
    ));
    expect([at(200, 200), at(600, 200), at(200, 440), at(600, 440), at(170, 540)]).toEqual(['(a) 角形', '(b) 丸形', null, null, null]);
  });
});
