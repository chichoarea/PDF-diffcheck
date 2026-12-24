import { describe, expect, it } from 'vitest';
import type { RawText } from '../engine';
import { IDENTITY } from '../geometry';
import { DEFAULT_PARAMS } from '../params';
import { uniform } from '../registration';
import type { SheetItem } from '../tables/sheet';
import type { VisibleStroke } from '../visibility';
import { compareSheetNotes } from './sheet';

const params = DEFAULT_PARAMS;

const widthOf = (text: string, size: number) => [...text].reduce((w, ch) => w + (/[　-鿿＀-￯]/u.test(ch) ? size : size / 2), 0);

/** A text whose baseline starts at (x, y). */
const raw = (str: string, x: number, y: number, size = 10): RawText => ({
  str,
  x,
  y,
  bbox: { x, y: y - 0.8 * size, width: widthOf(str, size), height: size },
  angle: 0,
  size,
  invisible: false,
  order: 0,
  layerOn: true,
  clip: -1,
});

/**
 * Notes as they stand on a sheet: each with its number at `x`, its text 30
 * points further in, broken into lines of `width` characters, 16 points a line.
 */
function noted(notes: [number: string, text: string][], { x = 50, y = 500, width = 30, size = 10 } = {}): RawText[] {
  const out: RawText[] = [];
  let at = y;
  for (const [number, text] of notes) {
    if (number !== '') out.push(raw(number, x, at, size));
    const all = [...text];
    for (let from = 0; from < all.length; from += width) {
      out.push(raw(all.slice(from, from + width).join(''), x + 3 * size, at, size));
      at += 1.6 * size;
    }
  }
  return out;
}

const compare = (older: RawText[], newer: RawText[], registration = uniform(IDENTITY), strokes: VisibleStroke[] = []) =>
  compareSheetNotes({ page: 0, texts: older, strokes }, { page: 0, texts: newer, strokes }, registration, params);

/** An item as one line: what it is, and its values. */
const said = (item: SheetItem) =>
  `${item.kind}${item.renumbered ? ' numbers' : ''}${item.relaid ? ' relaid' : ''} ` +
  (item.kind === 'moved' && item.oldValue === item.newValue
    ? item.newValue
    : (item.parts && !item.sentence && !item.renumbered ? item.parts : [item]).map((part) => `${part.oldValue} → ${part.newValue}`).join(' / '));
/** The items as they come in the list, down the page. */
const sorted = (items: readonly SheetItem[]) => [...items].sort((p, q) => p.at.y - q.at.y || p.at.x - q.at.x);
const list = (older: RawText[], newer: RawText[]) => sorted(compare(older, newer).items).map(said);

const WATER = '給水入口、給水出口、膨張口、排水口、オーバーフロー、通気口及び電極取付座等の取付位置は、タンクの据付位置に適合させる。';
const BRACE = '必要に応じ、架台にブレースを入れる。';
const PLATE = '必要に応じ、側板に補強を入れる。';
const FACTORY = 'コンクリート部は、工場製品でもよい。';
const ROAD = '舗装面に設置する場合は、桝の上面を舗装面に合わせる。';

describe('the notes of two sheets', () => {
  it('leaves notes that did not change to be compared where they lie', () => {
    const notes = noted([['注(ｲ)', WATER], ['(ﾛ)', BRACE]]);
    const { items, aside, rects } = compare(notes, noted([['注(ｲ)', WATER], ['(ﾛ)', BRACE]]));
    expect(items).toEqual([]);
    expect(aside.old.size + aside.new.size).toBe(0);
    expect(rects).toEqual([]);
  });

  it('says once that a note is broken into lines otherwise', () => {
    const { items, aside, rects } = compare(noted([['(1)', WATER], ['(2)', BRACE]]), noted([['(1)', WATER], ['(2)', BRACE]], { width: 25 }));
    expect(items.map(said)).toEqual([`moved relaid (1)${WATER} (2)${BRACE}`]);
    expect(items[0]).toMatchObject({ target: 'text', count: 1 });
    // All of it was compared here: no line of it is to be found again by its place.
    expect([aside.old.size, aside.new.size]).toEqual([5, 6]);
    expect(rects.length).toBeGreaterThan(0);
  });

  it('says once that a note moved', () => {
    const { items } = compare(noted([['(1)', WATER], ['(2)', BRACE]]), noted([['(1)', WATER], ['(2)', BRACE]], { x: 80, y: 300 }));
    expect(items.map(said)).toEqual([`moved (1)${WATER} (2)${BRACE}`]);
    // Where all of it was, and where it is.
    expect(items[0]!.oldBox).toEqual({ x: 50, y: 492, width: 330, height: 42 });
    expect(items[0]!.newBox).toEqual({ x: 80, y: 292, width: 330, height: 42 });
  });

  it('finds what was put in and taken out in a list that is broken otherwise and numbered anew', () => {
    const older = noted([['注(ｲ)', WATER], ['(ﾛ)', FACTORY], ['(ﾊ)', BRACE], ['(ﾆ)', PLATE]]);
    const newer = noted([['注(ｱ)', WATER], ['(ｲ)', BRACE], ['(ｳ)', PLATE], ['(ｴ)', ROAD]], { width: 34 });
    const items = sorted(compare(older, newer).items);
    expect(items.map(said)).toEqual([
      'changed numbers (イ)–(ニ) → (ア)–(ウ)',
      `removed (ロ)${FACTORY} → null`,
      `added null → (エ)${ROAD}`,
    ]);
    const [numbers, removed, added] = items;
    expect(numbers).toMatchObject({ count: 3, renumbered: true });
    expect(numbers!.parts).toEqual([
      { oldValue: '(イ)', newValue: '(ア)', span: 0 },
      { oldValue: '(ハ)', newValue: '(イ)', span: 1 },
      { oldValue: '(ニ)', newValue: '(ウ)', span: 2 },
    ]);
    expect(numbers!.newSpans).toHaveLength(3);
    // Where it was; and where it would stand now, after the note before.
    expect(removed).toMatchObject({ newBox: null, oldBox: { x: 50, y: 524 } });
    expect(removed!.newSpans).toHaveLength(1);
    expect(removed!.newSpans![0]!.box.width).toBe(0);
    expect(added).toMatchObject({ oldBox: null, newBox: { x: 50, y: 556 } });
  });

  it('knows the notes of a list numbered by sections, though they go on in another column', () => {
    const title = (text: string, y: number, x = 50) => raw(text, x, y);
    const older = [title('四、機器', 484), ...noted([['4.1', WATER], ['4.2', FACTORY], ['4.3', BRACE]]), title('五、桝', 484, 450), ...noted([['5.1', PLATE], ['5.2', ROAD]], { x: 450 })];
    const newer = [title('四、機器', 484), ...noted([['4.1', WATER], ['4.2', FACTORY]]), ...noted([['4.3', '架台は、亜鉛めっきとする。'], ['4.4', BRACE]], { x: 450 }), title('五、桝', 584, 450), ...noted([['5.1', PLATE], ['5.2', ROAD]], { x: 450, y: 600 })];
    expect(sorted(compare(older, newer).items).map(said)).toEqual([
      'added null → 4.3架台は、亜鉛めっきとする。',
      'changed 4.3 → 4.4',
      `moved 4.3${BRACE} → 4.4${BRACE}`,
      `moved 五、桝 5.1${PLATE} 5.2${ROAD}`,
    ]);
  });

  it('has the number of a note with it, also where it reads like a sentence of its own', () => {
    // "2. DETAILS": a stop, and a capital letter after it.
    const older = noted([['1.', 'DO NOT SCALE THE DRAWINGS.'], ['2.', 'DETAILS ARE TYPICAL.'], ['3.', 'OPENINGS NEED APPROVAL.']]);
    const newer = noted([['1.', 'DO NOT SCALE THE DRAWINGS.'], ['2.', 'SUBMIT ALL SHOP DRAWINGS.'], ['3.', 'DETAILS ARE TYPICAL.'], ['4.', 'OPENINGS NEED APPROVAL.']]);
    expect(list(older, newer)).toEqual(['added null → 2. SUBMIT ALL SHOP DRAWINGS.', 'changed numbers 2.–3. → 3.–4.']);
  });

  it('reads the columns of a sheet from the left to the right, however high each begins', () => {
    const older = [...noted([['4.1', WATER], ['4.2', '抗渗等级为P8,并应掺入抗裂防水剂。']], { y: 520 }), ...noted([['4.3', BRACE], ['4.4', PLATE], ['4.5', FACTORY]], { x: 450 })];
    // The last note of the left column stands at the top of the right one, and a word of it is another.
    const newer = [...noted([['4.1', WATER]], { y: 520 }), ...noted([['4.2', '抗渗等级为P10,并应掺入抗裂防水剂。'], ['4.3', BRACE], ['4.4', PLATE], ['4.5', FACTORY]], { x: 450 })];
    expect(list(older, newer)).toEqual([
      'moved 4.2抗渗等级为P8,并应掺入抗裂防水剂。 → 4.2抗渗等级为P10,并应掺入抗裂防水剂。',
      'changed P8 → P10',
    ]);
  });

  it('says of a note that went to another list that it moved, once, and which number it has there', () => {
    const older = [...noted([['7.1', FACTORY], ['7.2', BRACE], ['7.3', PLATE]]), ...noted([['8.1', WATER], ['8.2', ROAD], ['8.3', '架台は、亜鉛めっきとする。']], { y: 700 })];
    const newer = [...noted([['7.1', FACTORY], ['7.2', WATER], ['7.3', BRACE], ['7.4', PLATE]]), ...noted([['8.1', ROAD], ['8.2', '架台は、亜鉛めっきとする。']], { y: 700 })];
    expect(list(older, newer)).toEqual([
      'changed 8.1 → 7.2',
      `moved 8.1${WATER} → 7.2${WATER}`,
      'changed numbers 7.2–7.3 → 7.3–7.4',
      'changed numbers 8.2–8.3 → 8.1–8.2',
    ]);
  });

  it('tells a single number of a list by the note it is of', () => {
    const older = noted([['(1)', WATER], ['(2)', BRACE]]);
    const newer = noted([['(1)', WATER], ['(3)', BRACE]]);
    const { items } = compare(older, newer);
    expect(items.map(said)).toEqual(['changed (2) → (3)']);
    expect(items[0]!.context).toBe(`(3)${BRACE}`);
    expect(items[0]!.renumbered).toBeUndefined();
  });

  it('tells letters, marks and the word for a note as what they are', () => {
    // Notes with letters; one that had no number; marks, once for all of a list.
    const three = (numbers: string[]) => noted([[numbers[0]!, WATER], [numbers[1]!, BRACE], [numbers[2]!, PLATE]]);
    expect(list(three(['a)', 'b)', 'c)']), three(['1)', '2)', '3)']))).toEqual(['changed numbers a)–c) → 1)–3)']);
    expect(list(noted([['注', WATER]]), noted([['注1', WATER]]))).toEqual(['changed 注 → 注1']);
    expect(list(noted([['注1', WATER]]), noted([['備考1', WATER]]))).toEqual(['changed 注1 → 備考1']);
    const { items } = compare(three(['・', '・', '・']), three(['●', '●', '●']));
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ kind: 'changed', oldValue: '・', newValue: '●', count: 3 });
    expect(items[0]!.renumbered).toBeUndefined();
    expect(items[0]!.newSpans).toHaveLength(3);
  });

  it('has a line with another number for one that changed, wherever its words are', () => {
    const { rects, same } = compare(noted([['(1)', BRACE], ['(2)', PLATE], ['(3)', WATER]]), noted([['(1)', BRACE], ['(3)', PLATE], ['(4)', WATER]]));
    // The lines with (2) and (3), old and new, each from its number to its end…
    expect(rects).toHaveLength(4);
    expect(rects.every((rect) => rect.x === 50 && rect.width > 100)).toBe(true);
    // …and not the first one, nor the one the last goes on with.
    expect(same).toHaveLength(2);
  });

  it('tells a word that changed, with the sentence it is in', () => {
    const { items } = compare(
      noted([['(1)', WATER], ['(2)', '防火区画の貫通部は、隙間をモルタルで充填する。']]),
      noted([['(1)', WATER], ['(2)', '防火区画の貫通部は、隙間をロックウールで充填する。']]),
    );
    expect(items.map(said)).toEqual(['changed モルタルで充填 → ロックウールで充填']);
    expect(items[0]).toMatchObject({ count: 1, context: '(2)防火区画の貫通部は、隙間をロックウールで充填する。' });
    expect(items[0]!.newSpans).toHaveLength(1);
    expect(items[0]!.newBox).toEqual(items[0]!.newSpans![0]!.box);
  });

  it('tells several changes of a sentence as one, and where each of them is', () => {
    const { items } = compare(
      noted([['(1)', '給水管の保温は、厚さ25mmのロックウールとし、屋外の露出部は、鋼板で仕上げ、継目を2か所以上で留める。']]),
      noted([['(1)', '給水管の保温は、厚さ40mmのロックウールとし、屋外の露出部は、鋼板で仕上げ、継目を4か所以上で留める。']]),
    );
    expect(items.map(said)).toEqual(['changed 25mmの → 40mmの / 2か所 → 4か所']);
    const [item] = items;
    expect(item).toMatchObject({ count: 2, oldAttrs: { size: 10, angle: 0 }, newAttrs: { size: 10, angle: 0 } });
    expect(item!.newSpans).toHaveLength(2);
    expect(item!.parts!.map((part) => part.span)).toEqual([0, 1]);
    // On the first line, and on the second.
    expect(item!.newSpans!.map(({ box }) => box.y)).toEqual([492, 508]);
  });

  it('says that a note moved and what changed in it', () => {
    const items = list(
      noted([['(1)', WATER], ['(2)', '保温材の厚さは25mm以上とする。']]),
      noted([['(1)', WATER], ['(2)', '保温材の厚さは40mm以上とする。']], { x: 80, y: 300 }),
    );
    expect(items).toEqual([
      `moved (1)${WATER} (2)保温材の厚さは25mm以上とする。 → (1)${WATER} (2)保温材の厚さは40mm以上とする。`,
      'changed 25mm以上とする → 40mm以上とする',
    ]);
  });

  it('does not say that a note moved because a line was put in over it', () => {
    expect(list(noted([['(1)', WATER], ['(2)', BRACE]]), noted([['(1)', ROAD], ['(2)', WATER], ['(3)', BRACE]]))).toEqual([
      `added null → (1)${ROAD}`,
      'changed numbers (1)–(2) → (2)–(3)',
    ]);
  });

  it('is not misled by a number that is written right before the text', () => {
    // Set apart in one edition, in one text with it in the other.
    const older = noted([['(1)', WATER], ['(2)', BRACE]], { width: 60 });
    const newer = [raw(`(1)${WATER}`, 50, 500), raw(`(2)${BRACE}`, 50, 516)];
    expect(list(older, newer)).toEqual([`moved relaid (1)${WATER} (2)${BRACE}`]);
  });

  it('nor for a line by itself', () => {
    const older = [raw('(2)', 50, 100), raw('設計用水平震度1.5G以下の場合', 72, 100)];
    const newer = [raw('(1)設計用水平震度1.5G以下の場合', 50, 100)];
    expect(list(older, newer)).toEqual(['changed (2) → (1)']);
    expect(list([raw('(1)', 50, 100), raw('設計用水平震度1.5G以下の場合', 72, 100)], newer)).toEqual([
      'moved relaid (1)設計用水平震度1.5G以下の場合',
    ]);
    // Near enough: nobody sees it.
    expect(list([raw('(1)', 50, 100), raw('設計用水平震度1.5G以下の場合', 67, 100)], newer)).toEqual([]);
  });

  it('tells of a line with a number before it once, not of its number and its text each', () => {
    const line = (number: string, text: string, x: number, y: number, size = 10) => [raw(number, x, y, size), raw(text, x + 2.5 * size, y, size)];
    const text = '構成素子は、ナイロンエレメントとする。';
    expect(list(line('注', text, 75, 284), line('注', text, 57, 296))).toEqual([`moved 注${text}`]);
    expect(list(line('(2)', '湿度調節器(検出部)', 50, 100, 11), line('(2)', '湿度調節器(検出部)', 50, 100, 9))).toEqual([
      'changed (2)湿度調節器(検出部) → (2)湿度調節器(検出部)',
    ]);
    expect(list(line('(b)', 'カセット形機器の振れ止め例', 50, 487), line('(b)', 'カセット形機器の振れ止めの例', 50, 407))).toEqual([
      'moved (b)カセット形機器の振れ止め例 → (b)カセット形機器の振れ止めの例',
      'changed 振れ止め → 振れ止めの',
    ]);
    expect(list([], line('注', '振れ止め機材は、参考例を示す。', 64, 700))).toEqual(['added null → 注振れ止め機材は、参考例を示す。']);
  });

  it('…however short its text is, but for a sign or a figure', () => {
    const line = (number: string, text: string, x: number, size = 10) => [raw(number, x, 100, size), raw(text, x + 2.5 * size, 100, size)];
    expect(list(line('(e)', '除水器', 79, 12), line('(e)', '除水器', 79, 11))).toEqual(['changed (e)除水器 → (e)除水器']);
    expect(list(line('(a)', '逆止弁', 79), line('(a)', '注油逆止弁', 79))).toEqual(['changed 逆止弁 → 注油逆止弁']);
    expect(compare(line('(1)', 'A', 79), line('(1)', 'B', 79)).aside.new.size).toBe(0);
  });

  it('has one with the same number a little further on for the same one, but none far away', () => {
    const line = (text: string, y: number) => [raw('(a)', 79, y), raw(text, 104, y)];
    expect(list(line('逆止弁', 117), line('注油逆止弁', 135))).toEqual([
      'moved (a)逆止弁 → (a)注油逆止弁',
      'changed 逆止弁 → 注油逆止弁',
    ]);
    expect(list(line('逆止弁', 117), line('注油逆止弁', 335))).toEqual(['removed (a)逆止弁 → null', 'added null → (a)注油逆止弁']);
  });

  it('…also those that begin a letter further out than its text, however that is rounded', () => {
    for (const off of [-0.01, 0, 0.01]) {
      const older = [raw('19.', 50, 100), raw('縁石ブロック', 80, 100), raw('縁石ブロック基礎', 70 + off, 116)];
      expect(list(older, [])).toEqual(['removed 19.縁石ブロック縁石ブロック基礎 → null']);
    }
  });

  it('takes the lines a short one goes on in with it', () => {
    // A label over three lines, broken elsewhere on the new sheet.
    const under = (number: string, lines: string[], x: number) => [raw(number, x, 231), ...lines.map((line, n) => raw(line, x + 28, 231 + 15 * n))];
    const older = [...under('(1)', ['床スラブと一', '体に配筋する', '場合'], 100), raw('H=200', 128, 290)];
    const newer = [...under('(1)', ['床スラブと一体', 'に配筋しない場合'], 100), raw('H=200', 128, 290)];
    expect(list(older, newer)).toEqual(['changed 配筋する → 配筋しない']);
  });

  it('pairs a title that went elsewhere with the one that says nearly the same', () => {
    const older = [raw('(a)基礎の高さと配筋要領', 96, 124), raw('(b)アンカーボルトの取付要領', 96, 278)];
    const newer = [raw('(a)基礎の高さと配筋要領', 96, 124), raw('(b)アンカーボルトの取付位置等', 351, 120), raw('(c)アンカーボルトの取付方法の例', 99, 311)];
    expect(list(older, newer)).toEqual([
      'moved (b)アンカーボルトの取付要領 → (b)アンカーボルトの取付位置等',
      'changed 取付要領 → 取付位置等',
      'added null → (c)アンカーボルトの取付方法の例',
    ]);
  });

  it('knows a line for the same though it is one text on the one sheet, and two on the other', () => {
    // The raised figure is a text of its own there.
    const older = [raw('コンクリート圧縮強度18N/mm²', 390, 423)];
    const newer = [raw('コンクリート圧縮強度18N/mm', 350, 435), raw('2', 480, 431, 6)];
    expect(list(older, newer)).toEqual(['moved コンクリート圧縮強度18N/mm2']);
    expect(list(newer, older)).toEqual(['moved コンクリート圧縮強度18N/mm2']);
    // Where it was, there is nothing to tell.
    expect(list([raw('コンクリート圧縮強度18N/mm²', 350, 435)], newer)).toEqual([]);
  });

  it('says nothing of texts at their places that only run together on one of the sheets', () => {
    // Set a hair closer on the new sheet: by their places, they would be one text there and two here.
    const names = (gap: number) => [raw('(3) ピッツバーグ', 270, 233), raw('(4) 円形差込み継手', 270 + 80 + gap, 233)];
    const older = [...names(6.1), raw('断面図', 100, 400)];
    const { items, aside } = compare(older, [...names(5.9), raw('断面図', 100, 400)]);
    expect(items).toEqual([]);
    expect([aside.old.size, aside.new.size]).toEqual([2, 2]);
    // One line here, three pieces there, for their sizes: by their places they are what they were.
    const sizes = (size: number) => [raw('(12', 81, 545, 10), raw('ヵ月間', 98, 545, size), raw(')', 128, 545, 10)];
    expect(compare(sizes(10), sizes(8.8)).items).toEqual([]);
  });

  it('knows a label for the same though it is broken into lines otherwise', () => {
    const label = (x: number, y: number, ...lines: string[]) => lines.map((line, n) => raw(line, x, y + 12 * n));
    // One line there, two here; next to a label it has nothing to do with.
    expect(list([...label(221, 367, '遊合形フランジ'), raw('平ワッシャー', 240, 388)], [...label(202, 373, '遊合形', 'フランジ'), raw('平ワッシャー', 240, 400)])).toEqual([
      'moved 遊合形フランジ',
    ]);
    // …and where one of its words is another besides.
    expect(list(label(419, 559, '一般配管用ステン', 'レス鋼管)に適', '用する。'), label(419, 559, '一般配管用ステン', 'レス鋼鋼管)に', '適用する。'))).toEqual([
      'changed レス → レス鋼',
    ]);
    // The same label at its place, and one more of them elsewhere, on two lines.
    const both = [...label(100, 100, '遊合形フランジ'), ...label(300, 300, '遊合形フランジ')];
    const { items, aside } = compare(both, [...label(100, 110, '遊合形フランジ'), ...label(300, 310, '遊合形', 'フランジ')]);
    expect(items.map((item) => [item.kind, item.oldBox!.x])).toEqual([['moved', 300]]);
    expect([aside.old.size, aside.new.size]).toEqual([1, 2]);
    // A label that says what its second line does has nothing to do with it.
    const flange = compare([...label(221, 367, '遊合形フランジ'), raw('フランジ', 167, 192)], [...label(202, 373, '遊合形', 'フランジ'), raw('フランジ', 150, 182)]);
    expect(flange.items.map(said)).toEqual(['moved 遊合形フランジ']);
    expect([flange.aside.old.size, flange.aside.new.size]).toEqual([1, 2]);
    // Nor has the one right beside it, on the same line.
    const beside = compare(
      [raw('鋼製フランジ', 153, 367), raw('遊合形フランジ', 221, 367), raw('ナット', 299, 367)],
      [raw('鋼製フランジ', 130, 376), ...label(202, 373, '遊合形', 'フランジ'), raw('ナット', 299, 376)],
    );
    expect(beside.items.map((item) => [said(item), item.oldBox!.x, item.oldBox!.width])).toEqual([['moved 遊合形フランジ', 221, 70]]);
    expect([beside.aside.old.size, beside.aside.new.size]).toEqual([1, 2]);
    // What stands apart on one line goes together, if it says the same as the line there.
    const years = [raw('前年度(自', 63, 78), raw('2013年4月1日', 116, 78), raw('至', 184, 78), raw('2014年3月31日)', 202, 78)];
    expect(list(years, [raw('前年度(自2013年4月1日', 63, 100), raw('至2014年3月31日)', 180, 100)])).toEqual(['moved 前年度(自2013年4月1日至2014年3月31日)']);
    // One that is the same on both sheets is not taken for another that is nearly so.
    const rubber = (y: number) => [raw('ゴムパット', 221, y), raw('ナット締め', 280, y - 1), raw('ストッパー', 206, y + 24)];
    expect(compare(rubber(367), rubber(380))).toMatchObject({ items: [], aside: { old: new Set(), new: new Set() } });
  });

  it('takes no label for a part of a note that has its words, and still has them', () => {
    // Put in a list of words; the note says it as before, broken otherwise.
    const older = [...noted([['1.', BRACE], ['2.', '屋外に露出する鋼材は溶融亜鉛めっき処理又は錆止め塗装とする。']], { width: 14 }), raw('SC', 500, 500), raw('支圧接合', 540, 500)];
    const newer = [...noted([['1.', BRACE], ['2.', '屋外の鋼材は溶融亜鉛めっき処理とする。'], ['3.', WATER]], { width: 16 }), raw('HDG', 500, 484), raw('溶融亜鉛めっき処理', 540, 484), raw('SC', 500, 500), raw('支圧接合', 540, 500)];
    const { aside } = compare(older, newer);
    expect([...aside.new].map(({ str }) => str)).not.toContain('溶融亜鉛めっき処理');
  });

  it('does not say that a note moved where another one stands with a few words of it', () => {
    const other = '工業用水と交通運輸の用地を区分し、開発の強度が高く、生態環境の質が基準に達しない海域は、重点の管理区とする。';
    const told = list(noted([['(9)', '生態環境の管理区']]), noted([['(9)', other]], { x: 60, y: 515 }));
    expect(told.map((one) => one.split(' ')[0])).toEqual(['changed']);
  });

  it('tells what was put in in two notes as two', () => {
    // The last of the one and the first of the other, which has a note from the first now.
    const older = [...noted([['1.', BRACE], ['2.', PLATE], ['3.', FACTORY]]), ...noted([['A.', ROAD]], { x: 450 })];
    const newer = [...noted([['1.', BRACE], ['2.', PLATE], ['3.', WATER]]), ...noted([['A.', '架台は、亜鉛めっきとする。'], ['B.', FACTORY], ['C.', ROAD]], { x: 450 })];
    expect(list(older, newer).filter((one) => one.startsWith('added'))).toEqual(['added null → A.架台は、亜鉛めっきとする。', `added null → 3.${WATER}`]);
  });

  // Of two notes in one item the list shows only how the first begins: the other was nearly missed, twice.
  it('tells notes that were put in, or taken out, one after the other one by one', () => {
    const two = noted([['(ｱ)', WATER], ['(ｲ)', BRACE]]);
    const four = noted([['(ｱ)', WATER], ['(ｲ)', BRACE], ['(ｳ)', PLATE], ['(ｴ)', ROAD]]);
    expect(list(two, four)).toEqual([`added null → (ウ)${PLATE}`, `added null → (エ)${ROAD}`]);
    expect(list(four, two)).toEqual([`removed (ウ)${PLATE} → null`, `removed (エ)${ROAD} → null`]);
    // The end of a note that was there is no part of the one after it.
    expect(list(two, noted([['(ｱ)', WATER], ['(ｲ)', BRACE + FACTORY], ['(ｳ)', PLATE]]))).toEqual([
      `added null → ${FACTORY}`,
      `added null → (ウ)${PLATE}`,
    ]);
  });

  it('…also where the word for a note stands before the number of the first', () => {
    const [two, four] = [[WATER, BRACE], [WATER, BRACE, PLATE, ROAD]].map((texts) => [
      raw('注', 34, 500),
      ...noted(texts.map((text, n) => [`(${'ｱｲｳｴ'[n]})`, text])),
    ]);
    expect(list(two!, four!)).toEqual([`added null → (ウ)${PLATE}`, `added null → (エ)${ROAD}`]);
  });

  it('…but not the boxes to tick for one question', () => {
    const boxes = [raw('□ひとり親', 50, 580), raw('□勤労学生', 50, 596)];
    const older = noted([['(1)', WATER], ['(2)', BRACE]]);
    expect(list(older, [...older, ...boxes])).toEqual(['added null → □ひとり親 □勤労学生']);
  });

  it('…but one with items of its own, further in, as one', () => {
    const older = noted([['(1)', WATER], ['(2)', BRACE]]);
    const newer = [
      ...noted([['(1)', WATER], ['(2)', BRACE], ['(3)', '次による。']]),
      ...noted([['(a)', PLATE], ['(b)', ROAD]], { x: 80, y: 564 }),
      ...noted([['(4)', FACTORY]], { y: 596 }),
    ];
    expect(list(older, newer)).toEqual([`added null → (3)次による。 (a)${PLATE} (b)${ROAD}`, `added null → (4)${FACTORY}`]);
  });

  it('tells the items of a note that were put in one after the other one by one too', () => {
    const items = (...texts: [string, string][]) => [...noted([['(1)', '附属品は、次による。']]), ...noted(texts, { x: 80, y: 516 })];
    const two = items(['(a)', WATER], ['(b)', BRACE]);
    const four = items(['(a)', WATER], ['(b)', BRACE], ['(c)', PLATE], ['(d)', ROAD]);
    expect(list(two, four)).toEqual([`added null → (c)${PLATE}`, `added null → (d)${ROAD}`]);
    expect(list(four, two)).toEqual([`removed (c)${PLATE} → null`, `removed (d)${ROAD} → null`]);
    // One of them, and the next note after it with items of its own.
    const newer = [
      ...items(['(a)', WATER], ['(b)', BRACE], ['(c)', PLATE]),
      ...noted([['(2)', '基礎は、次による。']], { y: 580 }),
      ...noted([['(a)', ROAD], ['(b)', FACTORY]], { x: 80, y: 596 }),
    ];
    expect(list(two, newer)).toEqual([`added null → (c)${PLATE}`, `added null → (2)基礎は、次による。 (a)${ROAD} (b)${FACTORY}`]);
  });

  it('…and where one was put in the place of another and one more after it, that one by itself', () => {
    expect(
      list(noted([['(1)', WATER], ['(2)', FACTORY]]), noted([['(1)', WATER], ['(2)', BRACE], ['(3)', '管の貫通部は、モルタルで埋め戻す。']])),
    ).toEqual([`changed (2)${FACTORY} → (2)${BRACE}`, 'added null → (3)管の貫通部は、モルタルで埋め戻す。']);
    // The end of a note became another one, and a note was put in after it.
    expect(
      list(
        noted([['(1)', WATER + FACTORY], ['(2)', PLATE]]),
        noted([['(1)', WATER + BRACE], ['(2)', ROAD], ['(3)', PLATE]]),
      ),
    ).toEqual([`changed ${FACTORY} → ${BRACE}`, `added null → (2)${ROAD}`, 'changed (2) → (3)']);
  });

  it('leaves labels to be compared where they lie', () => {
    const label = (x: number, height: string) => [raw('ダンプ用出入口扉', x, 100), raw(`(H=${height})`, x, 114)];
    const { items, aside } = compare(label(50, '1.0m'), label(50, '1.2m'));
    expect(items).toEqual([]);
    expect(aside.old.size + aside.new.size).toBe(0);
  });

  it('finds a line that only one of the sheets has within a note', () => {
    // Further off from the note on the old sheet than its lines are from one another.
    const older = [...noted([['(1)', WATER], ['(2)', BRACE]]), raw('管理計器の仕様', 50, 460)];
    const newer = [raw('管理計器の仕様', 50, 484), ...noted([['(1)', WATER], ['(2)', BRACE]], { y: 500 })];
    expect(list(older, newer)).toEqual(['moved 管理計器の仕様']);
  });

  it('finds a short line only near its note', () => {
    // 「共通」 over the note is a line of it there, and stands a little further off here; the one far away is another.
    const notes = (y: number) => noted([['(1)', WATER], ['(2)', BRACE]], { y });
    const older = [raw('[共通]', 50, 484), ...notes(500), raw('[共通]', 600, 100)];
    const newer = [raw('[共通]', 50, 470), ...notes(500), raw('[共通]', 600, 100)];
    expect(list(older, newer)).toEqual(['moved [共通]']);
    expect(compare(older, newer).aside.new.size).toBe(6);
  });

  it('knows a note whose lines stand further apart on one of the sheets', () => {
    const lines = ['管理計器は、次のものを設ける。', '圧力計、温度計及び流量計を各1個とする。', '目盛は、常用圧力の2倍程度とする。'];
    const stack = (gap: number) => lines.map((line, n) => raw(line, 50, 500 + n * gap));
    // Three lines by themselves there: the same note all the same, of which the first line is where it was.
    expect(list(stack(16), stack(40))).toEqual([`moved ${lines[1]}`, `moved ${lines[2]}`]);
  });

  it('pairs the same note in several places with the one nearest', () => {
    const at = (y: number) => noted([['(1)', BRACE], ['(2)', PLATE]], { y });
    const items = compare([...at(100), ...at(400)], [...at(130), ...at(430)]).items;
    expect(items.map(said)).toEqual([`moved (1)${BRACE} (2)${PLATE}`, `moved (1)${BRACE} (2)${PLATE}`]);
    expect(items.map((item) => item.newBox!.y - item.oldBox!.y)).toEqual([30, 30]);
  });

  it('reads a list of names line by line', () => {
    const names = ['空調ドレン管敷設要領(三)', '吹出口及び吸込口ボックス', '施工上の注意及び共通事項', '天井吊り機器の振れ止め', '制気口取付要領その他一覧'];
    const column = (some: string[]) => some.map((name, n) => raw(name, 50, 500 + n * 16));
    expect(list(column(names), column([...names.slice(0, 2), '保温施工要領及び仕上げ表', ...names.slice(2)]))).toEqual([
      'added null → 保温施工要領及び仕上げ表',
    ]);
  });

  it('knows a number that hangs out from the text for the next note, though the last one has no stop', () => {
    const older = noted([['(1)', '吊り金物の間隔は、2,000mm以下とする'], ['(2)', WATER]]);
    const newer = noted([['(1)', '吊り金物の間隔は、2,000mm以下とする'], ['(2)', '支持金物には、防振材を入れる'], ['(3)', WATER]]);
    expect(list(older, newer)).toEqual(['added null → (2)支持金物には、防振材を入れる', 'changed (2) → (3)']);
  });

  it('tells which lines of a note are set in another size', () => {
    const set = (size: number) => [raw('給水管の保温は、次による。', 50, 500), raw('屋外露出部の外装は、溶融アルミニウム亜鉛鉄板とする。', 50, 516, size), raw('天井内の外装は、アルミガラスクロスとする。', 50, 532)];
    const { items } = compare(set(10), set(9.4));
    expect(items.map(said)).toEqual(['changed 屋外露出部の外装は、溶融アルミニウム亜鉛鉄板とする。 → 屋外露出部の外装は、溶融アルミニウム亜鉛鉄板とする。']);
    expect(items[0]).toMatchObject({ oldAttrs: { size: 10, angle: 0 }, newAttrs: { size: 9.4, angle: 0 } });
  });

  it('leaves a label both sheets have to be compared where it lies, though a note says the same', () => {
    const label = (x: number) => raw('フレキシブルジョイント', x, 100);
    const notes = (number: string) => noted([[number, 'フレキシブルジョイントは、消防認定品とする。'], ['', BRACE]]);
    const { items, aside } = compare([label(300), ...notes('(イ)')], [label(320), ...notes('(ア)')]);
    expect(items.map(said)).toEqual(['changed (イ) → (ア)']);
    expect([...aside.old, ...aside.new].some((text) => text.y === 100)).toBe(false);
  });

  it('keeps what stands in a box apart from the note over it', () => {
    const box: VisibleStroke[] = [
      { kind: 'line', pts: [40, 505, 400, 505], width: 0.5, color: '#000000' },
      { kind: 'line', pts: [40, 540, 400, 540], width: 0.5, color: '#000000' },
    ];
    const texts = (figure: string) => [raw(BRACE, 50, 500), raw(PLATE, 50, 484), raw(`質量は、${figure}kg以下とする。`, 50, 520), raw('運転質量をいう。', 50, 536)];
    const items = compare(texts('120'), texts('150'), uniform(IDENTITY), box).items;
    expect(items.map(said)).toEqual(['changed 120kg以下とする → 150kg以下とする']);
    // Only what is in the box is compared with it.
    expect(compare(texts('120'), texts('150'), uniform(IDENTITY), box).aside.old.size).toBe(2);
    expect(compare(texts('120'), texts('150')).aside.old.size).toBe(4);
  });

  it('tells two notes that have nothing to do with one another as two', () => {
    const items = list(
      [...noted([['(1)', WATER], ['(2)', BRACE]]), ...noted([['', FACTORY + PLATE]], { y: 100, width: 18 })],
      [...noted([['(1)', WATER], ['(2)', BRACE]]), ...noted([['', ROAD + ROAD]], { x: 400, y: 700, width: 24 })],
    );
    expect(items).toEqual([`removed ${FACTORY}${PLATE} → null`, `added null → ${ROAD}${ROAD}`]);
  });

  it('tells a note put in the place of another as a change', () => {
    const items = list(noted([['', FACTORY + PLATE]], { width: 18 }), noted([['', ROAD + '蓋は特記による。']], { width: 18 }));
    expect(items).toEqual([`changed ${FACTORY}${PLATE} → ${ROAD}蓋は特記による。`]);
  });

  it('says once that a note is set in another size', () => {
    const { items } = compare(noted([['(1)', WATER], ['(2)', BRACE]]), noted([['(1)', WATER], ['(2)', BRACE]], { size: 11 }));
    expect(items.map(said)).toEqual([`changed (1)${WATER} (2)${BRACE} → (1)${WATER} (2)${BRACE}`]);
    expect(items[0]).toMatchObject({ oldAttrs: { size: 10, angle: 0 }, newAttrs: { size: 11, angle: 0 } });
  });

  it('says of a sentence that moved among the notes and changed that it changed', () => {
    const long = '排水管の勾配は、管径65以下は最小1/50、75及び100は最小1/100、125は最小1/150、150以上は最小1/200とし、逆勾配とならないようにする。';
    const items = compare(
      noted([['(1)', long], ['(2)', WATER], ['(3)', BRACE + FACTORY], ['(4)', ROAD]]),
      noted([['(1)', WATER], ['(2)', BRACE + FACTORY], ['(3)', ROAD], ['(4)', long.replace('1/150', '1/125')]]),
    ).items;
    const changed = items.filter((item) => item.kind === 'changed' && !item.renumbered);
    expect(changed).toHaveLength(1);
    expect(changed[0]).toMatchObject({ sentence: true, count: 1 });
    expect(changed[0]!.parts).toHaveLength(1);
    // Where it changed, in all that moved: each on its own sheet.
    const [part] = changed[0]!.parts!;
    expect(part!.oldSpans).toHaveLength(1);
    expect(part!.newSpans).toHaveLength(1);
    const around = { old: changed[0]!.oldBox!, new: changed[0]!.newBox! };
    for (const [spans, all] of [[part!.oldSpans!, around.old], [part!.newSpans!, around.new]] as const) {
      expect(spans[0]!.box.width).toBeLessThan(100);
      expect(spans[0]!.box.y).toBeGreaterThanOrEqual(all.y);
      expect(spans[0]!.box.y).toBeLessThan(all.y + all.height);
    }
    // Only moved ones are counted as such: none of them hides a change.
    expect(items.filter((item) => item.kind === 'moved' && item.parts)).toEqual([]);
  });

  it('goes by where the drawing is on the new sheet', () => {
    const shifted = { ...uniform(IDENTITY), dx: 20, dy: -30 };
    const notes = (dx: number, dy: number) => noted([['(1)', WATER], ['(2)', BRACE]], { x: 50 + dx, y: 500 + dy });
    expect(compare(notes(0, 0), notes(20, -30), shifted).items).toEqual([]);
    // …or not at all: the notes of a sheet do not always go with the drawing.
    expect(compare(notes(0, 0), notes(0, 0), shifted).items).toEqual([]);
    expect(compare(notes(0, 0), notes(0, -30), shifted).items).toHaveLength(1);
  });

  it('gives where the new sheet has notes, changed or not, for the order they are read in', () => {
    const turned: RawText = { ...raw('縦書きの注記は、ここでは読む順に入れない。', 900, 300), angle: 90 };
    const label = raw('機械室', 700, 120);
    const alone = raw('(e) 除水器', 700, 700);
    const texts = [...noted([['(1)', WATER], ['(2)', BRACE]]), label, alone, turned];
    // Two lines of the first, 16 points apart, and one of the second.
    expect(compare(texts, texts).places).toEqual([
      { x: 50, y: 492, width: 330, height: 42 },
      { x: 700, y: 692, width: 50, height: 10 },
    ]);
    expect(compare([], [label]).places).toEqual([]);
  });

  it('gives what it told for the lines drawn under it', () => {
    const { told } = compare(
      noted([['(1)', WATER], ['(2)', '保温材の厚さは25mm以上とする。']]),
      noted([['(1)', WATER], ['(2)', '保温材の厚さは40mm以上とする。']]),
    );
    expect(told.old).toHaveLength(1);
    expect(told.new).toHaveLength(1);
    expect(told.new[0]).toMatchObject({ size: 10 });
  });
});
