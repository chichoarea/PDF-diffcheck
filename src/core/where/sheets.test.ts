import { describe, expect, it } from 'vitest';
import type { Drawing, Word } from './drawing';
import { isNumberLike, isWording, lookAtSheet, sheetNames, type SheetName } from './sheets';
import { frame, line, sheet, table, upright, word } from './testSheet';

// Sheets made up for these tests: A3 on its side, 1190 × 842.

/** A title block in the lower right corner, ruled: a word in the first column and what is filled in after it. */
const block = (rows: readonly (readonly [string, string])[]) => table(830, 842 - 26 - 16 * rows.length, [90, 240], rows);

/** The names of the sheets of one file. */
const namesOf = (sheets: readonly Drawing[], file = 'set.pdf'): (SheetName | null)[] => sheetNames(sheets.map((one) => lookAtSheet(one)), file);

const round = frame(20, 20, 1150, 802);

describe('one sheet, by the words of its title block', () => {
  it('reads the number and the title beside their words', () => {
    const one = sheet(
      { lines: round },
      block([
        ['工事名称', '丘の上の家 新築工事'],
        ['図面名称', '1階平面図'],
        ['図面番号', 'A-04'],
        ['縮尺', '1:100'],
      ]),
    );
    expect(namesOf([one])).toEqual([{ number: 'A-04', title: '1階平面図' }]);
  });

  it('reads them in other languages, and under a word as well as after it', () => {
    const stacked = table(900, 842 - 26 - 16 * 6, [250], [['Bauvorhaben'], ['Haus am Hang'], ['Planinhalt'], ['Grundriss Erdgeschoss'], ['Plan-Nr.'], ['A-104']]);
    expect(namesOf([sheet({ lines: round }, stacked)])).toEqual([{ number: 'A-104', title: 'Grundriss Erdgeschoss' }]);
  });

  it('takes a word in two languages, one over the other in a cell, for one', () => {
    const one = sheet({ lines: round }, block([['工程名称', '山坡住宅'], ['图名', '一层平面图'], ['图号', '建施-04'], ['比例', '1:100']]));
    const english: Word[] = [word('DRAWING TITLE', 870, 842 - 26 - 16 * 3 + 12, 4), word('DRAWING NO.', 870, 842 - 26 - 16 * 2 + 12, 4)];
    expect(namesOf([{ ...one, words: [...one.words, ...english] }])).toEqual([{ number: '建施-04', title: '一层平面图' }]);
  });

  it('reads a word and what is filled in that come as one text', () => {
    const one = sheet({ lines: round }, block([['PROJECT', 'House on the hill'], ['', 'SHEET TITLE: GROUND FLOOR PLAN'], ['', 'SHEET NO: A-104'], ['SCALE', '1:100']]));
    expect(namesOf([one])).toEqual([{ number: 'A-104', title: 'GROUND FLOOR PLAN' }]);
  });

  it('puts together a word that comes as two texts: DWG and NO.', () => {
    const one = sheet({ lines: round }, block([['PROJECT', 'House on the hill'], ['', 'GROUND FLOOR PLAN'], ['', 'A-104'], ['SCALE', '1:100']]));
    const y = (row: number) => 842 - 26 - 16 * (4 - row) + 8;
    const heads: Word[] = [word('SHEET', 833, y(1), 7), word('TITLE', 858, y(1), 7), word('DWG', 833, y(2), 7), word('NO.', 850, y(2), 7)];
    expect(namesOf([{ ...one, words: [...one.words, ...heads] }])).toEqual([{ number: 'A-104', title: 'GROUND FLOOR PLAN' }]);
  });

  it('takes TITLE for the title of the sheet only where what stands there is one', () => {
    // TITLE is the building here, and ITEMS the sheet.
    const one = sheet({ lines: round }, block([['TITLE', '丘の上の家 新築工事'], ['ITEMS', '基礎伏図'], ['SCALE', '1:50'], ['No', '']]));
    expect(namesOf([one])).toEqual([{ title: '基礎伏図' }]);
    // Two that could be it, and neither says what kind of sheet it is: none.
    const none = sheet({ lines: round }, block([['TITLE', '丘の上の家'], ['ITEMS', '山田邸'], ['SCALE', '1:50'], ['DATE', '2024.03.01']]));
    expect(namesOf([none])).toEqual([null]);
  });

  it('takes a bare number under No for the number of the sheet only where the name of the file has it', () => {
    const one = sheet({ lines: round }, block([['工事名称', '丘の上の家'], ['図面名称', '平面図'], ['No', '15'], ['縮尺', '1:100']]));
    expect(namesOf([one])).toEqual([{ title: '平面図' }]);
    expect(namesOf([one], '15 平面図.pdf')).toEqual([{ number: '15', title: '平面図' }]);
    // One with letters in it has the form of a number of a sheet.
    const lettered = sheet({ lines: round }, block([['工事名称', '丘の上の家'], ['図面名称', '平面図'], ['No', 'A-15'], ['縮尺', '1:100']]));
    expect(namesOf([lettered])).toEqual([{ number: 'A-15', title: '平面図' }]);
  });

  it('writes neither a date nor a scale for a number, whatever word stands beside it', () => {
    const withNumber = (filled: string) => sheet({ lines: round }, block([['PROJECT', 'House on the hill'], ['SHEET TITLE', 'GROUND FLOOR PLAN'], ['SHEET NO.', filled], ['SCALE', '1:100']]));
    for (const filled of ['2024.03.01', '1:100', 'N.T.S.', 'plan.dwg']) expect(namesOf([withNumber(filled)]), filled).toEqual([{ title: 'GROUND FLOOR PLAN' }]);
    // Where the sheets are only counted, that is what is printed for their number.
    for (const filled of ['3/14', '1/14']) expect(namesOf([withNumber(filled)]), filled).toEqual([{ number: filled, title: 'GROUND FLOOR PLAN' }]);
  });

  it('takes a word in large letters under a title for its last line, not for a head', () => {
    // A block with a tall cell for the title, over the cell of the number.
    const one: Drawing = sheet({
      lines: [...round, ...frame(830, 660, 330, 156), line(830, 690, 1160, 690), line(830, 770, 1160, 770)],
      words: [
        word('PROJECT', 836, 668, 7),
        word('House on the hill', 900, 676, 9),
        word('SHEET TITLE', 836, 698, 7),
        word('ROOF', 840, 716, 14),
        word('FRAMING', 840, 733, 14),
        word('PLAN', 840, 750, 14),
        word('Sheet Number', 836, 778, 7),
        word('S2.1', 900, 796, 18),
      ],
      tables: [{ box: { x: 830, y: 660, width: 330, height: 156 }, cells: [] }],
    });
    expect(namesOf([one])).toEqual([{ number: 'S2.1', title: 'ROOF FRAMING PLAN' }]);
  });

  it('takes no word for the head of a text that stands far over it in one cell', () => {
    // A high cell over the rows of the block: a note at its top, the head of a list at its foot.
    const rows = block([['PROJECT', 'House on the hill'], ['SCALE', '1:100'], ['DATE', '2024.03.01'], ['DRAWN BY', 'KM']]);
    const high = (texts: readonly Word[]) =>
      sheet({ lines: round }, { ...rows, tables: [{ box: { x: 830, y: 500, width: 330, height: 316 }, cells: rows.tables!.flatMap(({ cells }) => cells) }] }, { lines: [...frame(830, 500, 150, 252), ...frame(980, 500, 180, 252)], words: texts });
    expect(namesOf([high([word('SEE DRAWINGS FOR DETAILS.', 835, 512, 7), word('DESCRIPTION', 835, 740, 7)])])).toEqual([null]);
    // Right under its word it is what the word says.
    expect(namesOf([high([word('DESCRIPTION', 835, 512, 7), word('STAIR DETAILS', 835, 524, 7)])])).toEqual([{ title: 'STAIR DETAILS' }]);
  });

  it('takes the one number with letters where two words say number and the other is a count', () => {
    const one = sheet({ lines: round }, block([['PROJECT', 'Splash pad'], ['SHEET NO', '2 of 3'], ['DRAWING NO', 'E02'], ['SCALE', 'AS NOTED']]));
    expect(namesOf([one])).toEqual([{ number: 'E02' }]);
    // Two with letters: which is the sheet's is not told.
    const two = sheet({ lines: round }, block([['PROJECT', 'Splash pad'], ['DOC NO', 'X-100'], ['DRAWING NO', 'E02'], ['SCALE', 'AS NOTED']]));
    expect(namesOf([two])).toEqual([null]);
  });

  it('reads a title in two parts, the first ending in a colon, as one', () => {
    const one = sheet({ lines: round }, block([['図面名称', ''], ['図面番号', '2-24'], ['縮尺', '1:5']]));
    const y = 842 - 26 - 16 * 3 + 8;
    const title: Word[] = [word('軽量鉄骨壁下地 ：', 923, y, 7), word('各部取合い', 923 + 7 * 8.5, y, 7)];
    expect(namesOf([{ ...one, words: [...one.words, ...title] }])).toEqual([{ number: '2-24', title: '軽量鉄骨壁下地 ： 各部取合い' }]);
  });

  it('reads with a title what its cell has in brackets under it, in smaller letters', () => {
    const one = sheet({ lines: round }, block([['공사명', '우수공 표준상세도'], ['도면명', ''], ['도면번호', 'C-02-001'], ['축척', 'NONE']]));
    const top = 842 - 26 - 16 * 3;
    const title: Word[] = [word('원심력 철근콘크리트관', 923, top + 4.5, 7), word('(1.2X1.2, H=3.0m)', 930, top + 12, 5)];
    expect(namesOf([{ ...one, words: [...one.words, ...title] }])).toEqual([{ number: 'C-02-001', title: '원심력 철근콘크리트관 (1.2X1.2, H=3.0m)' }]);
  });

  it('says nothing of a sheet without a title block', () => {
    expect(namesOf([sheet({ lines: round, words: [word('GROUND FLOOR PLAN', 400, 780, 12), word('A-104', 1100, 800, 14)] })])).toEqual([null]);
  });

  it('does not take a list of drawings for a title block', () => {
    const list = table(830, 500, [90, 240], [['図面番号', '図面名称'], ['A-01', '配置図'], ['A-02', '1階平面図'], ['A-03', '2階平面図'], ['A-04', '立面図'], ['A-05', '断面図']]);
    // Its rows go down to the foot of the sheet.
    const low = { ...list, words: list.words.map((one) => ({ ...one, bbox: { ...one.bbox, y: one.bbox.y + 230 } })), lines: list.lines.map(({ pts }) => line(pts[0]!, pts[1]! + 230, pts[2]!, pts[3]! + 230)), tables: list.tables.map((one) => ({ ...one, box: { ...one.box, y: one.box.y + 230 } })) };
    expect(namesOf([sheet({ lines: round }, low)])).toEqual([null]);
  });
});

describe('a set of sheets, by what differs from one to the next', () => {
  /** A strip down the right edge with no word for the number or the title: the office, the building, a date, the title read from below, the number in large letters. */
  const strip = (number: string, title: readonly string[], extra: readonly Word[] = []): Drawing =>
    sheet({
      lines: [...round, line(1040, 20, 1040, 822), line(1040, 300, 1170, 300), line(1040, 620, 1170, 620), line(1040, 700, 1170, 700), line(1040, 760, 1170, 760)],
      words: [
        upright('HILLSIDE ARCHITECTS', 1070, 160, 12),
        upright('12 Station Road', 1090, 160, 7),
        ...title.map((text, n) => upright(text, 1080 + 22 * n, 460, 14)),
        upright('HOUSE ON THE HILL', 1100, 660, 9),
        word('DATE:', 1046, 712, 6),
        word('03/31/2024', 1090, 712, 6),
        word('DRAWN BY:', 1046, 726, 6),
        word('KM', 1100, 726, 6),
        word('SCALE:', 1046, 740, 6),
        word('AS NOTED', 1090, 740, 6),
        word(number, 1060, 790, 30),
        ...extra,
      ],
    });
  const set = [strip('S1.0', ['GENERAL NOTES']), strip('S2.0', ['FOUNDATION PLAN']), strip('S2.1', ['FIRST FLOOR', 'FRAMING PLAN']), strip('S3.0', ['SECTIONS AND', 'DETAILS']), strip('S3.1', ['SECTIONS AND', 'DETAILS'])];

  it('takes what every sheet has another one of for the number, and the wording that differs for the title', () => {
    expect(namesOf(set)).toEqual([
      { number: 'S1.0', title: 'GENERAL NOTES' },
      { number: 'S2.0', title: 'FOUNDATION PLAN' },
      { number: 'S2.1', title: 'FIRST FLOOR FRAMING PLAN' },
      { number: 'S3.0', title: 'SECTIONS AND DETAILS' },
      { number: 'S3.1', title: 'SECTIONS AND DETAILS' },
    ]);
  });

  it('does not take what stands on every sheet for either', () => {
    const names = namesOf(set);
    for (const name of names) {
      expect(name?.title).not.toMatch(/HILL/u);
      expect(name?.number).not.toBe('03/31/2024');
    }
  });

  it('says nothing of the sheets of a file of two: what differs between two tells too little', () => {
    expect(namesOf(set.slice(0, 2))).toEqual([null, null]);
  });

  it('leaves out a number that every sheet of the set has, whatever word stands beside it', () => {
    const same = [1, 2, 3, 4].map((n) =>
      sheet({ lines: round }, block([['PROJECT', 'House on the hill'], ['DRAWING TITLE', ['SITE PLAN', 'FLOOR PLAN', 'ELEVATIONS', 'SECTIONS'][n - 1]!], ['DRAWING NO.', '90449'], ['SCALE', '1:100']])),
    );
    expect(namesOf(same)).toEqual([{ title: 'SITE PLAN' }, { title: 'FLOOR PLAN' }, { title: 'ELEVATIONS' }, { title: 'SECTIONS' }]);
  });

  it('reads each sheet of a set by its words too', () => {
    const ruled = (number: string, title: string) => sheet({ lines: round }, block([['工事名称', '丘の上の家 新築工事'], ['図面名称', title], ['図面番号', number], ['縮尺', '1:100']]));
    expect(namesOf([ruled('A-01', '配置図'), ruled('A-02', '1階平面図'), ruled('A-03', '立面図')])).toEqual([
      { number: 'A-01', title: '配置図' },
      { number: 'A-02', title: '1階平面図' },
      { number: 'A-03', title: '立面図' },
    ]);
  });

  it('takes a sheet of another size for none of the set', () => {
    const other: Drawing = { ...strip('S9.0', ['SITE PLAN']), size: { width: 1190, height: 1000 } };
    expect(namesOf([...set, other]).map((name) => name?.number)).toEqual(['S1.0', 'S2.0', 'S2.1', 'S3.0', 'S3.1', undefined]);
  });

  it('prefers the number with letters in it to the count of the sheets beside it', () => {
    const counted = set.map((one, n) => ({ ...one, words: [...one.words, word(String(n + 1), 1140, 680, 30)] }));
    expect(namesOf(counted).map((name) => name?.number)).toEqual(['S1.0', 'S2.0', 'S2.1', 'S3.0', 'S3.1']);
  });
});

describe('title blocks as files really have them', () => {
  /** A block with no rule round it: its words down the right edge, each over what is filled in. */
  const bare = (number: string, title: string, more: readonly Word[] = []): Drawing =>
    sheet({
      lines: round,
      words: [
        word('PROJECT NUMBER', 1050, 500, 5),
        word('2024-017', 1050, 510, 8),
        word('DRAWING TITLE', 1050, 560, 5),
        word(title, 1050, 575, 12),
        word('SCALE', 1050, 640, 5),
        word('AS NOTED', 1100, 640, 6),
        word('DRAWN BY', 1050, 655, 5),
        word('KM', 1100, 655, 6),
        word('DRAWING NUMBER', 1050, 700, 5),
        word(number, 1060, 730, 30),
        ...more,
      ],
    });

  it('finds a block that has no rules by its words, where they stand together by an edge', () => {
    expect(namesOf([bare('S2.0', 'FOUNDATION PLAN')])).toEqual([{ number: 'S2.0', title: 'FOUNDATION PLAN' }]);
  });

  it('takes its other words up the same strip for words of it, however far up', () => {
    // The title is filled in far over the rest, as down the side of a large sheet.
    const tall = bare('S2.0', '', [word('SHEET TITLE', 1050, 150, 5), word('FOUNDATION PLAN', 1050, 165, 12), word('SCALE', 1050, 120, 5)]);
    const words = tall.words.filter(({ text }) => text !== 'DRAWING TITLE' && text !== '');
    expect(namesOf([{ ...tall, words }])).toEqual([{ number: 'S2.0', title: 'FOUNDATION PLAN' }]);
  });

  it('finds none where such words stand far from one another: in notes, on what is drawn', () => {
    const apart = sheet({
      lines: round,
      words: [word('SCALE', 100, 700, 5), word('DATE', 500, 300, 5), word('DRAWN BY', 900, 100, 5), word('DRAWING NUMBER', 1000, 790, 5), word('A-1', 1000, 805, 12), word('NAME', 300, 500, 5)],
    });
    expect(namesOf([apart])).toEqual([null]);
  });

  it('reads once a text that is printed over itself to make it bold', () => {
    const one = sheet({ lines: round }, block([['工事名称', '丘の上の家 新築工事'], ['図面名称', '1階平面図'], ['図面番号', 'A-04'], ['縮尺', '1:100']]));
    const bold = one.words.flatMap((one) => [0, 0.3, 0.6].map((off) => ({ ...one, bbox: { ...one.bbox, x: one.bbox.x + off, y: one.bbox.y + off / 2 } })));
    expect(namesOf([{ ...one, words: bold }])).toEqual([{ number: 'A-04', title: '1階平面図' }]);
  });

  it('reads the text a file keeps unpainted under letters that are drawn as shapes', () => {
    const one = sheet({ lines: round }, block([['PROJECT', 'House on the hill'], ['DRAWING TITLE', 'GROUND FLOOR PLAN'], ['DRAWING NO.', 'HW/14/3/K2'], ['SCALE', '1:100']]));
    const drawn: Drawing = { ...one, words: [] };
    expect(namesOf([drawn])).toEqual([null]);
    expect(sheetNames([lookAtSheet(drawn, one.words)], 'set.pdf')).toEqual([{ number: 'HW/14/3/K2', title: 'GROUND FLOOR PLAN' }]);
  });

  it('…and takes the strokes of those letters for no rules, though they lie a little off where the file says the text is', () => {
    const one = sheet({
      lines: [...round, ...frame(830, 700, 330, 116), line(830, 770, 1160, 770)],
      words: [word('DRAWING TITLE', 836, 708, 5), word('KERB PAINTING', 840, 722, 8), word('(SHEET 2 OF 2)', 840, 733, 8), word('DRAWING NO.', 836, 778, 5), word('HW/14/3/K3', 900, 795, 8), word('SCALE', 1050, 778, 5), word('DATE', 1050, 795, 5)],
      tables: [{ box: { x: 830, y: 700, width: 330, height: 116 }, cells: [] }],
    });
    // Upright strokes of the first line of the title, 2 pt over its box, and the bar of a T of the second between the two lines.
    const strokes = [line(845, 716, 845, 724), line(870, 716, 870, 724), line(842, 728, 852, 728)];
    // Read as rules, they part the two lines of the title.
    expect(sheetNames([lookAtSheet({ ...one, lines: [...one.lines, ...strokes] })], 'set.pdf')[0]?.title).not.toBe('KERB PAINTING (SHEET 2 OF 2)');
    const drawn: Drawing = { ...one, words: [], lines: [...one.lines, ...strokes] };
    expect(sheetNames([lookAtSheet(drawn, one.words)], 'set.pdf')).toEqual([{ number: 'HW/14/3/K3', title: 'KERB PAINTING (SHEET 2 OF 2)' }]);
  });

  it('leaves unpainted text alone on a sheet that has painted text: it says something else there', () => {
    const one = sheet({ lines: round }, block([['PROJECT', 'House on the hill'], ['SCALE', '1:100'], ['DATE', '2024.03.01'], ['DRAWN BY', 'KM']]));
    const under = [word('DRAWING NO.', 833, 600, 7), word('X-99', 923, 600, 7)];
    expect(sheetNames([lookAtSheet(one, under)], 'set.pdf')).toEqual([null]);
  });

  it('reads a rule that begins a little inside the text over it as one that goes past it', () => {
    // In large letters, on a large sheet: the rule under the head begins 3 pt after the title does.
    const one = sheet({
      lines: [...round, line(1040, 20, 1040, 822), line(1045, 560, 1170, 560), line(1040, 640, 1170, 640), line(1040, 700, 1170, 700)],
      words: [
        word('DRAWING TITLE', 1042, 553, 6),
        word('LEGENDS, SCHEDULES,', 1042, 575, 11),
        word('AND DETAILS', 1042, 588, 11),
        word('SCALE', 1046, 650, 6),
        word('AS NOTED', 1100, 650, 6),
        word('DRAWN BY', 1046, 665, 6),
        word('KM', 1100, 665, 6),
        word('DRAWING NUMBER', 1046, 710, 6),
        word('M0.01', 1060, 760, 30),
      ],
    });
    expect(namesOf([one])).toEqual([{ number: 'M0.01', title: 'LEGENDS, SCHEDULES, AND DETAILS' }]);
  });

  it('reads the words of a block whose letters are set far apart to fill their cells', () => {
    const one = sheet({ lines: round }, block([['공사명', '언덕 위의 집 신축공사'], ['', '관 보호공 (1)'], ['', 'I-SU-800-1'], ['축척', '1:100']]));
    const y = (row: number) => 842 - 26 - 16 * (4 - row) + 8;
    const apart = (text: string, row: number) => [...text].map((letter, n) => word(letter, 834 + 26 * n, y(row), 7));
    expect(namesOf([{ ...one, words: [...one.words, ...apart('도면명', 1), ...apart('도면번호', 2)] }])).toEqual([{ number: 'I-SU-800-1', title: '관 보호공 (1)' }]);
  });
});

describe('a set of sheets whose blocks have more in them', () => {
  const ruled = (rows: readonly (readonly [string, string])[], more: readonly Word[] = []): Drawing => {
    const one = sheet({ lines: round }, block(rows));
    return { ...one, words: [...one.words, ...more] };
  };

  it('keeps a number that some sheets share: only one that every sheet has is the number of something else', () => {
    const titles = ['PUMP 1 OF 3', 'PUMP 2 OF 3', 'PUMP 3 OF 3', 'FILTERS', 'TANKS'];
    const numbers = ['P-100', 'P-100', 'P-100', 'P-200', 'P-300'];
    const set = titles.map((title, n) => ruled([['PROJECT', 'Water works'], ['DRAWING TITLE', title], ['DRAWING NO.', numbers[n]!], ['SCALE', 'NTS']]));
    expect(namesOf(set).map((name) => name?.number)).toEqual(numbers);
  });

  it('leaves out of a title the line over it that every sheet has: the building', () => {
    const y = 842 - 26 - 16 * 3;
    const set = ['PROCESS FLOW DIAGRAM', 'RAW WATER PUMPS', 'FILTERS', 'CLEAR WELL'].map((title, n) =>
      sheet({
        lines: [...round, ...frame(830, y - 20, 330, 20 + 16 * 3), line(830, y + 16, 1160, y + 16), line(830, y + 32, 1160, y + 32), line(920, y + 16, 920, y + 48)],
        words: [word('WATER WORKS UPGRADE - PACKAGE 3', 836, y - 10, 7), word(title, 836, y + 2, 7), word('DRAWING NO.', 833, y + 24, 6), word(`P-${n + 1}00`, 923, y + 24, 7), word('SCALE', 833, y + 40, 6), word('NTS', 923, y + 40, 7)],
        tables: [{ box: { x: 830, y: y - 20, width: 330, height: 68 }, cells: [] }],
      }),
    );
    expect(namesOf(set)).toEqual([
      { number: 'P-100', title: 'PROCESS FLOW DIAGRAM' },
      { number: 'P-200', title: 'RAW WATER PUMPS' },
      { number: 'P-300', title: 'FILTERS' },
      { number: 'P-400', title: 'CLEAR WELL' },
    ]);
  });

  it('does not believe a word that only one sheet has, in a note of what was revised', () => {
    const titles = ['SITE PLAN', 'FLOOR PLAN', 'ELEVATIONS', 'SECTIONS'];
    const set = titles.map((title, n) =>
      ruled(
        [['PROJECT', 'House on the hill'], ['', title], ['', `A-10${n + 1}`], ['SCALE', '1:100']],
        // The revisions, over the block: 「Drawing Title」 and what was done to it.
        n === 2 ? [word('Drawing Title', 833, 700, 6), word('Amended', 923, 700, 6)] : [],
      ),
    );
    expect(namesOf(set).map((name) => name?.title)).toEqual(titles);
  });

  it('reads a number that is filled in on two lines', () => {
    const y = 842 - 26 - 16 * 4;
    const set = ['KERBS', 'FOOTWAYS', 'CROSSINGS', 'ISLANDS'].map((title, n) =>
      sheet({
        lines: [...round, ...frame(830, y, 330, 64), line(830, y + 16, 1160, y + 16), line(920, y, 920, y + 64), line(830, y + 32, 920, y + 32), line(1060, y + 16, 1060, y + 64)],
        words: [
          word('DRAWING TITLE', 833, y + 8, 6),
          word(title, 923, y + 8, 7),
          word('SCALE', 833, y + 24, 6),
          word('NTS', 880, y + 24, 6),
          word('DATE', 833, y + 40, 6),
          word('2024', 880, y + 40, 6),
          word('REV', 1064, y + 24, 6),
          word('B', 1064, y + 46, 8),
          // No word says what this is: only that every sheet has another one.
          word('HW-SD', 940, y + 30, 12),
          word(`RD-0${n + 1}0`, 940, y + 46, 12),
        ],
        tables: [{ box: { x: 830, y, width: 330, height: 64 }, cells: [] }],
      }),
    );
    expect(namesOf(set).map((name) => name?.number)).toEqual(['HW-SD RD-010', 'HW-SD RD-020', 'HW-SD RD-030', 'HW-SD RD-040']);
  });

  it('takes the file a sheet was drawn in for no title, though each sheet has another', () => {
    const files = ['top.kicad_sch', 'power.kicad_sch', 'radio.kicad_sch', 'imu.kicad_sch'];
    const set = files.map((file, n) => ruled([['Title:', 'Quadcopter'], ['File:', ''], ['', file], ['Rev:', 'G'], ['', `Id: ${n + 1}/4`]]));
    expect(namesOf(set)).toEqual([null, null, null, null]);
  });

  it('takes nothing else that differs for the title where a word says which cell it is', () => {
    // Four sheets of details: what differs from sheet to sheet is the note in the row without a word.
    const titles = ['DETAILS', 'DETAILS', 'FLOOR PLAN', 'DETAILS', 'DETAILS'];
    const notes = ['HANGER NOTES', 'PIPE SCHEDULE', 'FLEX TO MODULE', 'KEY NOTES', 'VALVE LEGEND'];
    const set = titles.map((title, n) => ruled([['PROJECT', 'Server hall'], ['SHEET TITLE', title], ['SHEET NO.', `FX${n + 1}.1`], ['', notes[n]!]]));
    expect(namesOf(set).map((name) => name?.title)).toEqual(titles);
    // And where the first word of a title is a word of a block in another language.
    const data = ['DATA CENTER PLAN', 'DATA CENTER SECTIONS', 'DATA HALL DETAILS', 'GENERAL NOTES', 'SITE PLAN'];
    const other = data.map((title, n) => ruled([['PROJECT', 'Server hall'], ['SHEET TITLE', title], ['SHEET NO.', `FX${n + 1}.1`], ['', notes[n]!]]));
    expect(namesOf(other).map((name) => name?.title)).toEqual(data);
  });

  it('takes a title with a figure in it for no number, where a set has neither word', () => {
    const strip = (number: string, title: string): Drawing =>
      sheet({
        lines: [...round, line(20, 780, 1170, 780), line(600, 780, 600, 822), line(700, 780, 700, 822), line(900, 780, 900, 822), line(1080, 780, 1080, 822)],
        words: [word('Date', 604, 786, 5), word('2024/2/28', 610, 804, 8), word('Scale', 904, 786, 5), word('A1:1/100', 910, 804, 8), word(title, 704, 806, 12), word(number, 1100, 806, 12), word('丘の上の家 改修工事', 100, 804, 10)],
      });
    const set = [strip('M-01', '空調設備1階平面図'), strip('M-02', '空調設備2階平面図'), strip('M-03', '換気設備3階平面図'), strip('M-04', '機器表(1)'), strip('M-05', '機器表(2)')];
    expect(namesOf(set)).toEqual([
      { number: 'M-01', title: '空調設備1階平面図' },
      { number: 'M-02', title: '空調設備2階平面図' },
      { number: 'M-03', title: '換気設備3階平面図' },
      { number: 'M-04', title: '機器表(1)' },
      { number: 'M-05', title: '機器表(2)' },
    ]);
  });
});

describe('the pages of a book of drawings, by the number printed on them', () => {
  /** A page with a heading, a figure, and its number at the foot. */
  const page = (printed: string, x = 595): Drawing => ({
    size: { width: 1190, height: 842 },
    words: [word('標準構造図', 80, 60, 14), word('断面図', 300, 400, 9), word(printed, x, 812, 9)],
    lines: [line(200, 200, 900, 200), line(200, 200, 200, 600)],
    tables: [],
  });

  it('reads the numbers that count on with the pages', () => {
    expect(namesOf(['24', '25', '26', '27'].map((n) => page(n)))).toEqual([{ page: '24' }, { page: '25' }, { page: '26' }, { page: '27' }]);
  });

  it('reads them on the outer side of each page, and with the name of a part before them', () => {
    expect(namesOf([page('- 8 -', 100), page('- 9 -', 1090), page('- 10 -', 100)])).toEqual([{ page: '8' }, { page: '9' }, { page: '10' }]);
    expect(namesOf([page('参考図1-5'), page('参考図1-6'), page('参考図1-7')])).toEqual([{ page: '参考図1-5' }, { page: '参考図1-6' }, { page: '参考図1-7' }]);
  });

  it('reads them with the word for a page set off by a bar, as a word processor writes its footers', () => {
    expect(namesOf(['8 | S a y f a', '9 | S a y f a', '10 | S a y f a'].map((n) => page(n)))).toEqual([{ page: '8' }, { page: '9' }, { page: '10' }]);
    expect(namesOf(['Page | 8', 'Page | 9', 'Page | 10'].map((n) => page(n)))).toEqual([{ page: '8' }, { page: '9' }, { page: '10' }]);
  });

  it('leaves out what stands at the foot of every page and does not count', () => {
    expect(namesOf([page('2024'), page('2024'), page('2024'), page('2024')])).toEqual([null, null, null, null]);
    expect(namesOf([page('12'), page('7'), page('31'), page('2')])).toEqual([null, null, null, null]);
  });

  it('reads the number of one page alone where it stands as one', () => {
    expect(namesOf([page('- 41 -')])).toEqual([{ page: '41' }]);
    // Noughts count no page.
    expect(namesOf([page('000')])).toEqual([null]);
  });

  it('takes pages out of a book, which count on by more than one, where nearly every page has its number', () => {
    expect(namesOf(['12', '47', '103'].map((n) => page(n)))).toEqual([{ page: '12' }, { page: '47' }, { page: '103' }]);
  });

  it('does not take numbers on a few pages of many for those of the pages', () => {
    const bare = (): Drawing => ({ ...page(''), words: [word('標準構造図', 80, 60, 14), word('断面図', 300, 400, 9)] });
    // The numbers of some figures, growing down the file.
    const some = [bare(), page('6'), page('9'), bare(), bare(), bare(), page('12'), bare(), bare(), bare()];
    expect(namesOf(some)).toEqual(some.map(() => null));
    // One page of several that has a number.
    expect(namesOf([bare(), bare(), page('4'), bare()])).toEqual([null, null, null, null]);
  });

  it('…but two pages that follow one another and count on by one', () => {
    const bare = (): Drawing => ({ ...page(''), words: [word('標準構造図', 80, 60, 14), word('断面図', 300, 400, 9)] });
    expect(namesOf([page('1'), page('2'), bare(), bare(), bare()])).toEqual([{ page: '1' }, { page: '2' }, null, null, null]);
    expect(namesOf([page('1'), bare(), page('2'), bare(), bare()])).toEqual([null, null, null, null, null]);
  });

  it('writes none where two places count on with the pages and say different numbers', () => {
    // The page of the volume at the top, the sheet of the part at the foot.
    const both = (top: string, foot: string): Drawing => ({ ...page(foot, 1100), words: [...page(foot, 1100).words, word(top, 1100, 14, 9)] });
    expect(namesOf([both('10', '5'), both('11', '6'), both('12', '7'), both('13', '8')])).toEqual([null, null, null, null]);
    // A bare number at the top and one with the letters of a sheet before it at the foot: the bare one is the page.
    const lettered = (top: string, foot: string): Drawing => both(top, `NCB - ${foot}`);
    expect(namesOf([lettered('12', '12'), lettered('13', '12A'), lettered('14', '13'), lettered('15', '14'), lettered('16', '15')]).map((name) => name?.page)).toEqual(['12', '13', '14', '15', '16']);
    // Two places that share no page are not in each other's way: the foreword in small Roman figures, the numbers further out from there on.
    expect(namesOf([page('i', 590), page('1', 590), page('2', 590), page('3', 1000), page('4', 1000), page('5', 1000)]).map((name) => name?.page)).toEqual(['i', '1', '2', '3', '4', '5']);
    // The same number in both, however it is written: no doubt.
    expect(namesOf([both('05', '5'), both('06', '6'), both('07', '7')]).map((name) => Number(name?.page))).toEqual([5, 6, 7]);
  });

  it('writes no page number for a sheet with a title block', () => {
    const one = sheet({ lines: round, words: [word('3', 595, 832, 9)] }, table(830, 752, [90, 240], [['図面名称', '平面図'], ['図面番号', 'A-01'], ['縮尺', '1:100'], ['日付', '2024.03.01']]));
    expect(namesOf([one])).toEqual([{ number: 'A-01', title: '平面図' }]);
  });
});

describe('what a number and a title look like', () => {
  it('knows a number of a sheet from what else is short and has figures', () => {
    for (const text of ['A-101', 'S2.1', '建施-04', '15', 'D1101174', 'ART5.2', 'JS-04改1']) expect(isNumberLike(text), text).toBe(true);
    for (const text of ['2024.03.01', '03/31/2024', '1:100', '1/50', 'A1:1/100', '3/14', 'SHEET 3 OF 14', 'plan.dwg', 'GROUND FLOOR PLAN', '令和6年3月', '12 Station Road, Hilltown']) expect(isNumberLike(text), text).toBe(false);
    // Words with a figure among them are a title.
    for (const text of ['空調設備3階平面図', '特記仕様書(1)', '1階平面図', '仕上表 2', '2층 평면도']) expect(isNumberLike(text), text).toBe(false);
  });

  it('knows wording from figures', () => {
    for (const text of ['1階平面図', 'ROOF FRAMING PLAN', '特記仕様書 (2)', '総平面图']) expect(isWording(text), text).toBe(true);
    for (const text of ['A-101', '1:100', '2024.03.01', 'www.example.com', 'TEL 03-0000-0000']) expect(isWording(text), text).toBe(false);
  });
});
