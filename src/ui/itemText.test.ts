import { describe, expect, it } from 'vitest';
import type { ChangeItem } from '../core/report';
import { messages } from '../i18n';
import { searchKey } from '../state/listFilter';
import { changeText, changedPart, itemParts, itemText as itemTextIn, itemWhole, searchText, withNote } from './itemText';

const itemText = (it: ChangeItem) => itemTextIn(it, messages.ja);

const item = (over: Partial<ChangeItem>): ChangeItem => ({
  id: 'p1-1',
  page: 0,
  kind: 'changed',
  target: 'text',
  count: 1,
  oldValue: '910',
  newValue: '1820',
  oldBox: null,
  newBox: null,
  oldAttrs: null,
  newAttrs: null,
  review: { status: 'unreviewed', note: '' },
  ...over,
});

describe('itemText', () => {
  it('writes a text change as old → new', () => {
    expect(itemText(item({}))).toBe('910 → 1820');
  });
  it('writes a removal as the spec does', () => {
    expect(itemText(item({ kind: 'removed', oldValue: '筋かい', newValue: null }))).toBe('「筋かい」削除');
  });
  it('writes an addition', () => {
    expect(itemText(item({ kind: 'added', oldValue: null, newValue: '間仕切壁新設' }))).toBe('「間仕切壁新設」追加');
  });
  it('says, where there is room, that text that moved has the same words', () => {
    expect(itemTextIn(item({ kind: 'moved', oldValue: '材料', newValue: '材料' }), messages.ja, { room: true })).toBe(
      '「材料」移動（文言は同じ）',
    );
  });
  it('writes a move', () => {
    expect(itemText(item({ kind: 'moved', oldValue: 'NOTE', newValue: 'NOTE' }))).toBe('「NOTE」移動');
  });
  it('says of a note that is only broken into lines otherwise just that, and not that it says the same where it does not', () => {
    const said = (over: Partial<ChangeItem>, room = false) =>
      (['ja', 'en', 'zh'] as const).map((language) => itemTextIn(item({ kind: 'moved', oldValue: '注1', newValue: '注1', ...over }), messages[language], { room }));
    expect(said({ relaid: true })).toEqual(['「注1」レイアウト変更', '“注1” layout changed', '“注1”排版变动']);
    expect(said({ relaid: true }, true)).toEqual(['「注1」レイアウト変更（文言は同じ）', '“注1” layout changed (same words)', '“注1”排版变动（文字未变）']);
    // What changed in it is an item of its own.
    const other = { oldValue: '注' };
    expect(said({ relaid: true, ...other }, true)[0]).toBe('「注1」レイアウト変更（内容の変更は別の項目）');
    expect(said(other, true)).toEqual([
      '「注1」移動（内容の変更は別の項目）',
      '“注1” moved (changes in it listed separately)',
      '移动“注1”（内容的改动另行列出）',
    ]);
    // Its text may be cut short, what was done to it not.
    expect(itemParts(item({ kind: 'moved', relaid: true, oldValue: '注1', newValue: '注1' }), messages.ja, { room: true })).toEqual({
      body: '「注1',
      tail: '」レイアウト変更（文言は同じ）',
    });
  });
  it('does not show "X → X" when only the lettering changed', () => {
    expect(itemText(item({ oldValue: 'X1', newValue: 'X1' }))).toBe('「X1」書式変更');
  });
  it('says which way the lettering changed, and where there is room, from what to what', () => {
    const lettering = (old: [size: number, angle: number], now: [size: number, angle: number]) =>
      item({
        oldValue: '配管',
        newValue: '配管',
        oldAttrs: { size: old[0], angle: old[1] },
        newAttrs: { size: now[0], angle: now[1] },
      });
    const said = (it: ChangeItem, language: 'ja' | 'en' | 'zh') => [
      itemTextIn(it, messages[language]),
      itemTextIn(it, messages[language], { room: true }).replace(/\u00a0/g, ' '),
    ];
    // "Restyled" alone was read as a false alarm: the two pictures look the same.
    const smaller = lettering([11.04, 0], [10.32, 0]);
    expect(said(smaller, 'ja')).toEqual(['「配管」文字サイズ縮小', '「配管」文字サイズ 11 → 10.3 pt']);
    expect(said(smaller, 'en')).toEqual(['“配管” font smaller', '“配管” font size 11 → 10.3 pt']);
    expect(said(smaller, 'zh')).toEqual(['“配管” 的字号变小', '“配管” 字号 11 → 10.3 磅']);
    const larger = lettering([10, 0], [12, 0]);
    expect(said(larger, 'ja')).toEqual(['「配管」文字サイズ拡大', '「配管」文字サイズ 10 → 12 pt']);
    expect(said(larger, 'en')).toEqual(['“配管” font larger', '“配管” font size 10 → 12 pt']);
    expect(said(larger, 'zh')).toEqual(['“配管” 的字号变大', '“配管” 字号 10 → 12 磅']);
    const turned = lettering([10, 0], [10, -90]);
    expect(said(turned, 'ja')).toEqual(['「配管」回転', '「配管」左に 90° 回転']);
    expect(said(turned, 'en')).toEqual(['“配管” rotated', '“配管” rotated 90° counterclockwise']);
    expect(said(turned, 'zh')).toEqual(['“配管” 的方向变了', '“配管” 逆时针转 90°']);
    const both = lettering([10, 90], [8, 180]);
    expect(said(both, 'ja')).toEqual(['「配管」文字サイズ縮小・回転', '「配管」文字サイズ 10 → 8 pt、右に 90° 回転']);
    expect(said(both, 'en')).toEqual(['“配管” font smaller, rotated', '“配管” font size 10 → 8 pt, rotated 90° clockwise']);
    expect(said(both, 'zh')).toEqual(['“配管” 的字号变小、方向变了', '“配管” 字号 10 → 8 磅，顺时针转 90°']);
    // Upside down has no way round.
    expect(said(lettering([10, 0], [10, 180]), 'ja')[1]).toBe('「配管」180° 回転');
    // A long text is cut short, not what was done to it.
    expect(itemParts(smaller, messages.ja).tail).toBe('」文字サイズ縮小');
    // …and the two sizes stay on one line of the bar.
    expect(itemParts(smaller, messages.ja, { room: true }).tail).toBe('」文字サイズ 11\u00a0→\u00a010.3\u00a0pt');
  });
  it('writes stroke changes as a count, as the spec does', () => {
    const strokes = (kind: ChangeItem['kind'], count: number) =>
      itemText(item({ kind, target: 'stroke', count, oldValue: null, newValue: null }));
    expect(strokes('added', 4)).toBe('線分 4本 追加');
    expect(strokes('removed', 2)).toBe('線分 2本 削除');
    expect(strokes('changed', 1)).toBe('線分 1本 変更');
    expect(strokes('moved', 12)).toBe('線分 12本 移動');
    // Lines in the place of others: how many there were as well, where that differs.
    const replaced = (oldCount: number) => itemText(item({ kind: 'changed', target: 'stroke', count: 6, oldCount, oldValue: null, newValue: null }));
    expect(replaced(4)).toBe('線分 4 → 6本 変更');
    expect(replaced(6)).toBe('線分 6本 変更');
  });
  it('writes a mark of the legend by what the sheet calls it', () => {
    const SMOKE = ['煙感知器', '光電式2種'];
    const HEAT = ['熱感知器', '差動式スポット型2種（露出形）'];
    const mark = (kind: ChangeItem['kind'], old: string[] | null, now: string[] | null, over: Partial<ChangeItem> = {}, more: ChangeItem['known'] = {}) =>
      item({ kind, target: 'stroke', count: 4, oldValue: null, newValue: null, ...over, known: { mark: { old, new: now }, ...more } });
    expect(itemText(mark('added', null, SMOKE))).toBe('記号「煙感知器／光電式2種」追加');
    expect(itemText(mark('removed', SMOKE, null))).toBe('記号「煙感知器／光電式2種」削除');
    expect(itemText(mark('moved', SMOKE, SMOKE, {}, { shift: [60, 0] }))).toBe('記号「煙感知器／光電式2種」移動');
    // Of a long row, what it is called; all of it where there is room, or where that alone tells the two apart.
    expect(itemText(mark('changed', SMOKE, HEAT))).toBe('記号 煙感知器／光電式2種 → 熱感知器');
    expect(changeText([mark('added', null, HEAT)], messages.ja)).toBe('記号「熱感知器／差動式スポット型2種（露出形）」追加');
    expect(itemText(mark('changed', ['熱感知器', '定温式スポット型1種（露出形）'], HEAT))).toBe('記号 熱感知器／定温式スポット型1種（露出形） → 熱感知器／差動式スポット型2種（露出形）');
    // The same one, turned.
    expect(itemText(mark('changed', SMOKE, SMOKE, {}, { turn: 90 }))).toBe('記号「煙感知器／光電式2種」回転');
    expect(itemText(mark('changed', SMOKE, SMOKE, {}, { turn: 0, flipped: true }))).toBe('記号「煙感知器／光電式2種」左右反転');
    expect(changeText([mark('changed', SMOKE, SMOKE, {}, { turn: -90 })], messages.ja)).toBe('記号「煙感知器／光電式2種」左に 90° 回転');
    // Only what is written in it changed: that is what one sees, and is said too.
    const lettered = item({ oldValue: 'S', newValue: 'H', known: { mark: { old: ['煙感知器'], new: ['熱感知器'] } } });
    expect(itemText(lettered)).toBe('記号 煙感知器 → 熱感知器（S → H）');
    expect(itemTextIn(lettered, messages.zh)).toBe('符号 煙感知器 → 熱感知器（S → H）');
    expect(itemTextIn(lettered, messages.en)).toBe('Symbol 煙感知器 → 熱感知器 (S → H)');
    // One that is a character is said with it.
    expect(itemText(item({ kind: 'added', oldValue: null, newValue: '◎', known: { mark: { old: null, new: ['床コンセント'] } } }))).toBe('記号「床コンセント」追加（◎）');
    expect(itemText(item({ kind: 'moved', oldValue: '◎', newValue: '◎', known: { mark: { old: ['床コンセント'], new: ['床コンセント'] }, shift: [9, 0] } }))).toBe('記号「床コンセント」移動（◎）');
    // Two of one name in the legend, as it is and as it is new.
    expect(itemText(mark('changed', ['HYDRANT'], ['HYDRANT']))).toBe('記号「HYDRANT」の描き方を変更');
    expect(itemTextIn(mark('changed', ['HYDRANT'], ['HYDRANT']), messages.en)).toBe('Symbol “HYDRANT” drawn differently');
    // Several of the same are one change, and said with their name.
    expect(changeText([mark('added', null, SMOKE), mark('added', null, SMOKE)], messages.ja)).toBe('記号「煙感知器／光電式2種」追加');
    expect(searchText(mark('added', null, HEAT), messages.ja)).toContain('差動式スポット型2種');
  });
  it('writes a figure that stands elsewhere as one thing, and how large it is now', () => {
    const figure = (scale: number, changed = false) => item({ kind: 'moved', target: 'stroke', count: 159, figure: { scale, texts: 3, ...(changed && { changed }) }, oldValue: null, newValue: null });
    expect(itemText(figure(1))).toBe('図の移動');
    // Put out again a hair larger: nobody made it larger.
    expect(itemText(figure(1.002))).toBe('図の移動');
    expect(itemText(figure(1.06))).toBe('図の移動・拡大 106%');
    expect(itemText(figure(0.92))).toBe('図の移動・縮小 92%');
    expect(changeText([figure(1.06)], messages.ja)).toBe('図の移動・拡大 106%（内容は同じ）');
    expect(changeText([figure(1.06, true)], messages.ja)).toBe('図の移動・拡大 106%（内容の変更は別の項目）');
    expect(changeText([figure(1.06), figure(0.92)], messages.ja)).toBe('図の移動');
    expect(changeText([figure(0.92)], messages.zh)).toBe('整张图移动并缩小到 92%（内容未变）');
    expect(changeText([figure(1)], messages.en)).toBe('Drawing moved (same contents)');
  });
  it('writes whole pages', () => {
    expect(itemText(item({ kind: 'added', target: 'page', oldValue: null, newValue: null }))).toBe('ページ追加');
    expect(itemText(item({ kind: 'removed', target: 'page', oldValue: null, newValue: null }))).toBe('ページ削除');
  });
  it('names an unexplained difference', () => {
    expect(
      itemText(item({ kind: 'unexplained', target: 'region', oldValue: null, newValue: null })),
    ).toBe('未説明の差分');
  });
  it('writes every change of a sentence of flowing text, one after the other', () => {
    const sentence = item({
      oldValue: '30日以内',
      newValue: '60日以内',
      count: 3,
      parts: [
        { oldValue: '30日以内', newValue: '60日以内' },
        { oldValue: null, newValue: '原則として' },
        { oldValue: '書面で', newValue: null },
      ],
    });
    expect(itemText(sentence)).toBe('30日以内 → 60日以内 ／ 「原則として」追加 ／ 「書面で」削除');
    const two = item({ count: 2, parts: [{ oldValue: '30', newValue: '60' }, { oldValue: 'invoice', newValue: 'statement' }] });
    expect(itemTextIn(two, messages.en)).toBe('30 → 60 / invoice → statement');
  });
  it('writes a list that was numbered anew as one line: from which numbers to which, and how many', () => {
    const run = item({
      oldValue: '(4)–(10)',
      newValue: '(3)–(9)',
      count: 7,
      renumbered: true,
      parts: [
        { oldValue: '(4)', newValue: '(3)' },
        { oldValue: '(5)', newValue: '(4)' },
      ],
    });
    expect(itemText(run)).toBe('番号 (4)–(10) → (3)–(9)（7か所）');
    expect(itemTextIn(run, messages.en)).toBe('Numbering (4)–(10) → (3)–(9) (7 places)');
    expect(itemTextIn(run, messages.zh)).toBe('编号 (4)–(10) → (3)–(9)（7 处）');
  });
  it('writes a sentence that changed in many places as the sentence it is now, and in how many', () => {
    const rewritten = item({
      oldValue: '受注者は、監督職員の承諾を受けて、速やかに書面で報告しなければならない。',
      newValue: '新しい文。',
      count: 3,
      sentence: true,
      parts: [
        { oldValue: 'a', newValue: 'b' },
        { oldValue: 'c', newValue: 'd' },
        { oldValue: null, newValue: 'e' },
      ],
    });
    expect(itemText(rewritten)).toBe('「新しい文。」を3か所変更');
    expect(itemTextIn(rewritten, messages.en)).toBe('“新しい文。” changed in 3 places');
    expect(itemTextIn(rewritten, messages.zh)).toBe('“新しい文。” 改了 3 处');
  });
  it('writes such a sentence as old → new where both are short enough to be read side by side', () => {
    const date = item({
      oldValue: '令和7年3月19日国営設第192号',
      newValue: '令和7年11月5日国営設第110号',
      count: 4,
      sentence: true,
    });
    expect(itemText(date)).toBe('令和7年3月19日国営設第192号 → 令和7年11月5日国営設第110号');
    expect(itemParts(date, messages.ja).tail).toBe('');
  });
  it('writes what changed in text that moved', () => {
    const moved = item({
      kind: 'moved',
      oldValue: 'Within three days.',
      newValue: 'Within six days.',
      parts: [{ oldValue: 'three', newValue: 'six' }],
    });
    expect(itemText(moved)).toBe('「Within six days.」移動（three → six）');
    expect(itemTextIn(moved, messages.en)).toBe('“Within six days.” moved (three → six)');
    const two = item({
      kind: 'moved',
      oldValue: 'A',
      newValue: 'B',
      parts: [
        { oldValue: 'three', newValue: 'six' },
        { oldValue: null, newValue: 'soon' },
      ],
    });
    expect(itemText(two)).toBe('「B」移動（three → six ／ 「soon」追加）');
  });
  it('writes the part of a header that changed', () => {
    const header = item({
      target: 'header',
      oldValue: '公共建築工事標準仕様書(建築工事編) 令和4年版',
      newValue: '公共建築工事標準仕様書(建築工事編) 令和7年版',
    });
    expect(itemText(header)).toBe('ヘッダー：令和4年版 → 令和7年版');
    const footer = item({ target: 'footer', kind: 'added', oldValue: null, newValue: '社外秘' });
    expect(itemText(footer)).toBe('フッター：「社外秘」追加');
    expect(itemTextIn(footer, messages.en)).toBe('Footer: “社外秘” added');
  });
  it('writes a cell of a table by the names of its row and column, the cells of a row by their columns', () => {
    const where = { caption: '数量表', part: 'cell' as const, row: ['71 A 1'], column: ['コンクリート量', 'V(m3/m)'] };
    const cell = item({ target: 'table', oldValue: '0.39', newValue: '0.4', table: where });
    const roomy = (it: ChangeItem, language = messages.ja) => itemTextIn(it, language, { room: true });
    expect(roomy(cell)).toBe('71 A 1・コンクリート量 V(m3/m)：0.39 → 0.4');
    expect(roomy(cell, messages.en)).toBe('71 A 1, コンクリート量 V(m3/m):\u00a00.39 → 0.4');
    expect(roomy({ ...cell, kind: 'added', oldValue: null })).toBe('71 A 1・コンクリート量 V(m3/m)：「0.4」追加');
    // As much of the names of its column as tells it from the others, in a line of the list too.
    const short = { ...cell, table: { ...where, short: ['V(m3/m)'] } };
    expect(roomy(short)).toBe('71 A 1・V(m3/m)：0.39 → 0.4');
    expect(itemText(short)).toBe('71 A 1・V(m3/m)：0.39 → 0.4');
    expect(itemText({ ...cell, table: { ...where, row: [] } })).toBe('コンクリート量 V(m3/m)：0.39 → 0.4');
    // Where there is room, what changed stays in sight and the names give way…
    expect(itemParts(short, messages.ja, { room: true })).toEqual({ body: '71 A 1・V(m3/m)：', tail: '0.39 → 0.4' });
    expect(itemParts(short, messages.en, { room: true })).toEqual({ body: '71 A 1, V(m3/m):', tail: '\u00a00.39 → 0.4' });
    // …but for a long value, which is cut at its end, after the names.
    const long = { ...short, kind: 'added' as const, oldValue: null, newValue: '鉄筋はすべて SD345 とし、かぶりは 70mm 以上とし、継手は同じ位置に設けない' };
    expect(itemParts(long, messages.ja, { room: true })).toEqual({
      body: '71 A 1・V(m3/m)：「鉄筋はすべて SD345 とし、かぶりは 70mm 以上とし、継手は同じ位置に設けない',
      tail: '」追加',
    });
    // A row known by as few of its names as tell it apart: so in a line of
    // the list, by all of them where there is room.
    const total = item({
      target: 'table',
      oldValue: '9,776,425',
      newValue: '9,791,468',
      table: {
        caption: null,
        part: 'cell',
        row: ['資産の部', '【事業会社】', '資産合計'],
        rowShort: ['【事業会社】', '資産合計'],
        column: ['当期末'],
      },
    });
    expect(itemParts(total, messages.ja)).toEqual({ body: '【事業会社】 資産合計・当期末：9,776,425 → 9,791,468', tail: '' });
    expect(roomy(total)).toBe('資産の部 【事業会社】 資産合計・当期末：9,776,425 → 9,791,468');
    // Where there is room (the bar under the pages), what changed has a line
    // of its own, and the names give way: the new value is always in sight.
    expect(itemParts(total, messages.ja, { room: true })).toEqual({
      body: '資産の部 【事業会社】 資産合計・当期末：',
      tail: '9,776,425 → 9,791,468',
    });
    // The cells of a row: each so, without the names the one before gave.
    const row = item({
      target: 'table',
      oldValue: '1,119',
      newValue: '671',
      count: 3,
      parts: [
        { oldValue: '1,119', newValue: '671', column: ['第4四半期', '2014年度', '実績'], short: ['第4四半期', '実績'] },
        { oldValue: '△533', newValue: '△981', column: ['第4四半期', '2014年度', '増減'], short: ['第4四半期', '増減'] },
        { oldValue: '6,516', newValue: '6,068', column: ['通期', '2014年度', '実績'], short: ['通期', '実績'] },
      ],
      table: { caption: null, part: 'cell', row: ['営業利益'], column: [] },
    });
    expect(itemTextIn(row, messages.ja, { room: true })).toBe(
      '営業利益：第4四半期 実績 1,119 → 671 ／ 増減 △533 → △981 ／ 通期 実績 6,516 → 6,068（3か所）',
    );
    // A line of the list has room for the row and what changed in it; the page
    // shows which cells. How many there are is never cut off: the line may be.
    expect(itemParts(row, messages.ja)).toEqual({ body: '営業利益：1,119 → 671 ／ △533 → △981 ／ 6,516 → 6,068', tail: '（3か所）' });
    expect(itemParts(row, messages.en).tail).toBe(' (3 places)');
    const margin = { ...row, table: { ...row.table!, row: ['売上高', '営業利益', '<利益率>'], rowShort: ['営業利益', '<利益率>'] } };
    expect(itemText(margin)).toBe('営業利益 <利益率>：1,119 → 671 ／ △533 → △981 ／ 6,516 → 6,068（3か所）');
    expect(itemTextIn(margin, messages.ja, { room: true })).toMatch(/^売上高 営業利益 <利益率>：第4四半期 実績/);
    // A row and a column put in or taken out; the header. A row's cells, where
    // there is room, each after its column: which value is which.
    const added = item({
      target: 'table',
      kind: 'added',
      oldValue: null,
      newValue: 'Grapes | 3 | 4',
      parts: [
        { oldValue: null, newValue: 'Grapes', column: ['Item'], short: ['Item'] },
        { oldValue: null, newValue: '3', column: ['Price', 'Old'], short: ['Old'] },
        { oldValue: null, newValue: '4', column: ['Price', 'New'], short: ['New'] },
      ],
      table: { ...where, part: 'row', row: ['Grapes'], column: [] },
    });
    expect(itemText(added)).toBe('行追加：Grapes | 3 | 4');
    expect(itemTextIn(added, messages.zh)).toBe('新增行：Grapes | 3 | 4');
    expect(roomy(added)).toBe('行追加：Item Grapes ／ Old 3 ／ New 4');
    // A heading over several columns, and one over others: said once.
    const under = (newValue: string, column: string[]) => ({ oldValue: null, newValue, column });
    const symbols = item({
      ...added,
      parts: [under('空調', ['種別']), under('冷媒管', ['種別']), under('R', ['記号']), under('暖房', ['仕様', '用途']), under('15', ['仕様', '範囲'])],
    });
    expect(roomy(symbols)).toBe('行追加：種別 空調 ／ 冷媒管 ／ 記号 R ／ 仕様 用途 暖房 ／ 範囲 15');
    expect(itemWhole(added, messages.ja)).toMatchObject({
      old: null,
      new: null,
      places: [],
      cells: ['Item：Grapes', 'Price Old：3', 'Price New：4'],
      table: { caption: '数量表', row: 'Grapes', column: '' },
    });
    // A column's cells, read whole, each after its row; one over rows with no
    // name in common, as it is.
    const column = item({
      target: 'table',
      kind: 'removed',
      oldValue: '必需 | 可选 | 同上',
      newValue: null,
      parts: [
        { oldValue: '必需', newValue: null, row: ['底图数据'] },
        { oldValue: '可选', newValue: null, row: ['专题数据'] },
        { oldValue: '同上', newValue: null, row: [] },
      ],
      table: { ...where, part: 'column', row: [], column: ['必需/', '可选'] },
    });
    expect(itemText(column)).toBe('列削除：必需/ 可选');
    expect(itemWhole(column, messages.zh)).toMatchObject({
      old: null,
      new: null,
      places: [],
      cells: ['底图数据：必需', '专题数据：可选', '同上'],
      table: { caption: '数量表', row: '', column: '必需/ 可选' },
    });
    expect(searchText(column, messages.ja)).toContain('专题数据');
    const head = item({ target: 'table', oldValue: '序', newValue: '序号', table: { ...where, part: 'head', row: [], column: ['序号'] } });
    expect(itemText(head)).toBe('見出し：序 → 序号');
    // Searched for by the names of its table, row and column too.
    expect(searchText(row, messages.ja)).toContain('通期2014年度実績');
    expect(searchText(cell, messages.ja)).toContain('数量表');
    // Read whole: where in the table it is.
    expect(itemWhole(row, messages.ja)).toMatchObject({
      old: null,
      new: null,
      places: ['第4四半期 2014年度 実績 1,119 → 671', '第4四半期 2014年度 増減 △533 → △981', '通期 2014年度 実績 6,516 → 6,068'],
      table: { caption: null, row: '営業利益', column: '' },
    });
  });
  it('writes text in a table of a sheet, page by page, as a cell: where it is, then what was done to it', () => {
    const where = { caption: '数量表', part: 'cell' as const, row: ['71 B 1'], column: ['コンクリート量 V'], short: ['コンクリート量 V'] };
    const text = item({ oldValue: '0.36', newValue: '0.4', table: where });
    expect(itemText(text)).toBe('71 B 1・コンクリート量 V：0.36 → 0.4');
    expect(itemParts(text, messages.ja, { room: true })).toEqual({ body: '71 B 1・コンクリート量 V：', tail: '0.36 → 0.4' });
    expect(itemText({ ...text, kind: 'added', oldValue: null })).toBe('71 B 1・コンクリート量 V：「0.4」追加');
    expect(itemText({ ...text, kind: 'removed', newValue: null })).toBe('71 B 1・コンクリート量 V：「0.36」削除');
    expect(itemText({ ...text, kind: 'moved', oldValue: '0.4' })).toBe('71 B 1・コンクリート量 V：「0.4」移動');
    expect(itemText({ ...text, table: { ...where, part: 'head', row: [] } })).toBe('見出し：0.36 → 0.4');
    // Read whole: where in the table it is; and searched for by it.
    expect(itemWhole(text, messages.ja).table).toEqual({ caption: '数量表', row: '71 B 1', column: 'コンクリート量 V' });
    expect(searchText(text, messages.ja)).toContain('数量表');
  });
  it('writes several changes of a header each once: what a column is called now is not said before it as its name', () => {
    const head = item({
      target: 'table',
      oldValue: 'イ',
      newValue: 'ア、イ',
      count: 3,
      parts: [
        { oldValue: 'イ', newValue: 'ア、イ', column: ['(1)', 'ア、イ'], short: ['(1)', 'ア、イ'] },
        { oldValue: 'ロ', newValue: 'ウ', column: ['(1)', 'ウ'], short: ['(1)', 'ウ'] },
        { oldValue: '容量(L)', newValue: null, column: ['(2)', '容量', '(L)'], short: ['容量', '(L)'] },
      ],
      table: { caption: null, part: 'head', row: [], column: [] },
    });
    expect(itemTextIn(head, messages.ja, { room: true })).toBe('見出し：(1) イ → ア、イ ／ ロ → ウ ／ 「容量(L)」削除（3か所）');
    expect(itemWhole(head, messages.ja).places).toEqual(['(1) イ → ア、イ', '(1) ロ → ウ', '(2) 「容量(L)」削除']);
    // Nor what the one over it is called now, right after that was said to have changed.
    const group = item({
      target: 'table',
      count: 2,
      parts: [
        { oldValue: '信頼度', newValue: '信頼水準', column: ['信頼水準'], short: ['信頼水準'] },
        { oldValue: '片側', newValue: '両側', column: ['信頼水準', '両側'], short: ['信頼水準', '両側'] },
      ],
      table: { caption: null, part: 'head', row: [], column: [] },
    });
    expect(itemTextIn(group, messages.ja, { room: true })).toBe('見出し：信頼度 → 信頼水準 ／ 片側 → 両側（2か所）');
  });
  it('writes a whole table of a sheet by its title, or else by what its header says', () => {
    const text = '符号 | 断面 | 数量\nC1 | H-300 | 12\nC2 | H-250 | 8';
    const table = { caption: '部材リスト', part: 'table' as const, row: [], column: [] };
    const whole = item({ target: 'table', kind: 'added', oldValue: null, newValue: text, table });
    const said = (over: Partial<ChangeItem>, room = false) =>
      (['ja', 'en', 'zh'] as const).map((language) => itemTextIn({ ...whole, ...over }, messages[language], { room }).replace(/\u00a0/g, ' '));
    expect(said({})).toEqual(['表「部材リスト」追加', 'Table “部材リスト” added', '新增表格“部材リスト”']);
    const removed = { kind: 'removed' as const, oldValue: text, newValue: null };
    expect(said(removed)).toEqual(['表「部材リスト」削除', 'Table “部材リスト” removed', '删除表格“部材リスト”']);
    // Without a title, or with a note of the unit alone: what stands at its top.
    const untitled = { table: { ...table, caption: null } };
    expect(said(untitled)[0]).toBe('表「符号 | 断面 | 数量」追加');
    expect(said({ table: { ...table, caption: '単位:mm' } })[0]).toBe('表「符号 | 断面 | 数量」追加');
    // One that says what it said: gone elsewhere, laid out otherwise, or set in another type, so many cells of it.
    const same = { kind: 'moved' as const, oldValue: text };
    expect(said(same)).toEqual(['表「部材リスト」移動', 'Table “部材リスト” moved', '移动表格“部材リスト”']);
    expect(said(same, true)).toEqual([
      '表「部材リスト」移動（内容は同じ）',
      'Table “部材リスト” moved (same contents)',
      '移动表格“部材リスト”（内容未变）',
    ]);
    const relaid = { ...same, table: { ...table, relaid: true as const } };
    expect(said(relaid)).toEqual(['表「部材リスト」レイアウト変更', 'Table “部材リスト” layout changed', '表格“部材リスト”排版变动']);
    expect(said(relaid, true)[0]).toBe('表「部材リスト」レイアウト変更（内容は同じ）');
    // Moved, and cells of it changed as well: each is an item of its own. How its text is spaced is no change.
    const changed = { ...same, oldValue: text.replace('| 8', '| 6') };
    expect(said(changed)[0]).toBe('表「部材リスト」移動');
    expect(said(changed, true)).toEqual([
      '表「部材リスト」移動（内容の変更は別の項目）',
      'Table “部材リスト” moved (changes in it listed separately)',
      '移动表格“部材リスト”（内容的改动另行列出）',
    ]);
    expect(said({ ...same, oldValue: text.replace('H-300', 'H - 300') }, true)[0]).toBe('表「部材リスト」移動（内容は同じ）');
    const look = { kind: 'changed' as const, oldValue: text, count: 6, oldAttrs: { size: 8, angle: 0 }, newAttrs: { size: 7, angle: 0 } };
    expect(said(look)).toEqual([
      '表「部材リスト」文字サイズ縮小（6か所）',
      'Table “部材リスト” font smaller (6 places)',
      '表格“部材リスト” 的字号变小（6 处）',
    ]);
    expect(said(look, true)[0]).toBe('表「部材リスト」文字サイズ 8 → 7 pt（6か所）');
    // Its name may be cut short, what was done to it not.
    expect(itemParts({ ...whole, ...look }, messages.ja)).toEqual({ body: '表「部材リスト', tail: '」文字サイズ縮小（6か所）' });
    expect(itemParts(whole, messages.zh)).toEqual({ body: '新增表格“部材リスト', tail: '”' });
    // Read whole: its title, and all it says, a line for each row.
    expect(itemWhole(whole, messages.ja)).toMatchObject({ title: '部材リスト', old: null, new: text, places: [], cells: [], table: null });
    expect(itemWhole({ ...whole, ...untitled }, messages.ja)).toMatchObject({ title: null, table: null });
    expect(itemWhole({ ...whole, ...look }, messages.ja).places).toEqual(['文字サイズ 8\u00a0→\u00a07\u00a0pt']);
    // Several of them that say the same are written as the first, not as text.
    expect(changeText([{ ...whole, ...removed }, { ...whole, ...removed, id: 'p2-1' }], messages.ja)).toBe('表「部材リスト」削除');
  });
  it('writes them in the language it is given', () => {
    const removal = item({ kind: 'removed', oldValue: 'NOTE', newValue: null });
    expect(itemTextIn(removal, messages.en)).toBe('“NOTE” removed');
    // Chinese says what was done first: 删除“NOTE”, as 新增线段 4 条.
    expect(itemTextIn(removal, messages.zh)).toBe('删除“NOTE”');
    const lines = item({ kind: 'added', target: 'stroke', count: 4, oldValue: null, newValue: null });
    // Not "4 lines added": on a form or a slide that reads as four lines of text.
    expect(itemTextIn(lines, messages.en)).toBe('4 line segments added');
    expect(itemTextIn({ ...lines, kind: 'removed', count: 1 }, messages.en)).toBe('1 line segment removed');
    expect(itemTextIn(lines, messages.zh)).toBe('新增线段 4 条');
  });
});

describe('itemParts', () => {
  it('lists each change of a rewritten sentence where there is room: the two pictures show the sentences', () => {
    const rewritten = item({
      oldValue: '受注者は、監督職員の承諾を受けて、速やかに書面で報告しなければならない。',
      newValue: '受注者は、監督職員の承諾を受けて、原則として60日以内に報告しなければならない。',
      count: 3,
      sentence: true,
      parts: [
        { oldValue: '速やかに', newValue: '原則として' },
        { oldValue: null, newValue: '60日以内に' },
        { oldValue: '書面で', newValue: null },
      ],
    });
    expect(itemParts(rewritten, messages.ja, { room: true })).toEqual({
      body: '速やかに → 原則として ／ 「60日以内に」追加 ／ 「書面で」削除',
      tail: '',
    });
    // A line of the list has none.
    expect(itemParts(rewritten, messages.ja).tail).toBe('」を3か所変更');
  });

  const parts = (it: ChangeItem) => itemParts(it, messages.ja);
  it('keeps what was done to a value apart from the value, which may be cut short', () => {
    expect(parts(item({ kind: 'added', oldValue: null, newValue: '長い文。' }))).toEqual({ body: '「長い文。', tail: '」追加' });
    expect(parts(item({ kind: 'removed', oldValue: '長い文。', newValue: null }))).toEqual({ body: '「長い文。', tail: '」削除' });
    expect(itemParts(item({ kind: 'moved', oldValue: 'A.', newValue: 'A.' }), messages.en)).toEqual({
      body: '“A.',
      tail: '” moved',
    });
  });
  it('has nothing to keep apart where every change of a sentence is listed', () => {
    const two = item({ count: 2, parts: [{ oldValue: '30', newValue: '60' }, { oldValue: 'a', newValue: 'b' }] });
    expect(parts(two)).toEqual({ body: '30 → 60 ／ a → b', tail: '' });
  });
  it('keeps in sight how many places a rewritten sentence or a numbering has', () => {
    const rewritten = item({ oldValue: '旧'.repeat(40), newValue: '新しい文。', count: 3, sentence: true });
    expect(parts(rewritten)).toEqual({ body: '「新しい文。', tail: '」を3か所変更' });
    const run = item({ oldValue: '(4)–(10)', newValue: '(3)–(9)', count: 7, renumbered: true });
    expect(parts(run)).toEqual({ body: '番号 (4)–(10) → (3)–(9)', tail: '（7か所）' });
  });
  it('says of one number of a note or a clause that it is a number, not an amount', () => {
    const said = (oldValue: string, newValue: string, rest: string) => parts(item({ oldValue, newValue, context: `${newValue}${rest}` })).body;
    expect(said('8.1', '7.3', '本工程应进行沉降观测')).toBe('番号 8.1 → 7.3');
    expect(said('(ロ)', '(イ)', 'インサート金物は')).toBe('番号 (ロ) → (イ)');
    expect(said('③', '②', '二次圧力計を設ける。')).toBe('番号 ③ → ②');
    expect(said('注(イ)', '注(ア)', '桝には')).toBe('番号 注(イ) → 注(ア)');
    // An amount that a sentence begins with, a mark, a word.
    expect(said('2.5', '3.5', ' kg以下の')).toBe('2.5 → 3.5');
    expect(said('3', '4', ' units are required')).toBe('3 → 4');
    expect(said('・', '●', '配管は')).toBe('・ → ●');
    expect(said('点検口', '点検孔', 'は')).toBe('点検口 → 点検孔');
  });

  it('says of a cell whose list has other numbers and the same words that it has other numbers', () => {
    const cell = item({
      target: 'table',
      oldValue: '(イ) 末尾のSは1列とする。 (ロ) 表示は記号とする。',
      newValue: '(ア) 末尾のSは1列とする。 (イ) 表示は記号とする。',
      table: { caption: null, part: 'cell', row: ['線状吹出口'], column: ['記事'] },
    });
    expect(parts(cell).body).toBe('線状吹出口・記事：番号 (イ)–(ロ) → (ア)–(イ)');
    expect(itemWhole(cell, messages.ja)).toMatchObject({ old: cell.oldValue, new: cell.newValue });
  });
  it('keeps in sight what changed in text that moved, or how much where that is long', () => {
    const moved = (changes: [string, string][]) =>
      item({
        kind: 'moved',
        oldValue: 'A.',
        newValue: 'B.',
        parts: changes.map(([oldValue, newValue]) => ({ oldValue, newValue })),
      });
    expect(parts(moved([['three', 'six']]))).toEqual({ body: '「B.', tail: '」移動（three → six）' });
    const long = moved([
      ['the first of the two parties', 'either of the parties'],
      ['fourteen', 'twenty-eight'],
    ]);
    expect(parts(long)).toEqual({ body: '「B.', tail: '」移動（2か所変更）' });
    // Where there is room for all of it, as in the bar under the drawing.
    expect(itemParts(long, messages.ja, { room: true }).tail).toBe(
      '」移動（the first of the two parties → either of the parties ／ fourteen → twenty-eight）',
    );
  });
  it('cuts only the text short where a language says first what was done', () => {
    const removal = item({ kind: 'removed', oldValue: '甲'.repeat(60), newValue: null });
    expect(itemParts(removal, messages.zh)).toEqual({ body: `删除“${'甲'.repeat(60)}`, tail: '”' });
    const moved = item({ kind: 'moved', oldValue: 'A.', newValue: 'B.', parts: [{ oldValue: 'three', newValue: 'six' }] });
    expect(itemParts(moved, messages.zh)).toEqual({ body: '移动“B.', tail: '”（three → six）' });
  });
  it('has nothing to keep apart in a plain change or a count of lines', () => {
    expect(parts(item({}))).toEqual({ body: '910 → 1820', tail: '' });
    expect(parts(item({ kind: 'added', target: 'stroke', count: 4, oldValue: null, newValue: null }))).toEqual({
      body: '線分 4本 追加',
      tail: '',
    });
  });
  it('gives the same line as itemText, whatever the item', () => {
    const header = item({ target: 'header', kind: 'removed', oldValue: '社外秘', newValue: null });
    for (const it of [item({}), header, item({ oldValue: 'X1', newValue: 'X1' })]) {
      const { body, tail } = parts(it);
      expect(body + tail).toBe(itemText(it));
    }
  });
});

describe('itemWhole', () => {
  const t = messages.ja;
  it('gives each change of a sentence that changed in several places, and the sentence it is in', () => {
    const whole = itemWhole(
      item({
        count: 2,
        oldValue: '30日以内',
        newValue: '60日以内',
        parts: [
          { oldValue: '30日以内', newValue: '60日以内' },
          { oldValue: null, newValue: '書面で' },
        ],
        context: '受注者は、契約締結の日から60日以内に書面で提出する。',
      }),
      t,
    );
    expect(whole).toEqual({
      title: null,
      cells: [],
      old: null,
      new: null,
      places: ['30日以内 → 60日以内', '「書面で」追加'],
      context: '受注者は、契約締結の日から60日以内に書面で提出する。',
      table: null,
    });
  });

  it('gives the whole sentence as it was and as it is, where it changed in many places', () => {
    const whole = itemWhole(
      item({
        count: 3,
        sentence: true,
        oldValue: 'The buyer shall pay within 30 days of the invoice date.',
        newValue: 'The seller shall pay within 60 days of the statement date.',
        parts: [
          { oldValue: 'buyer', newValue: 'seller' },
          { oldValue: '30', newValue: '60' },
          { oldValue: 'invoice', newValue: 'statement' },
        ],
      }),
      t,
    );
    expect(whole.old).toBe('The buyer shall pay within 30 days of the invoice date.');
    expect(whole.new).toBe('The seller shall pay within 60 days of the statement date.');
    expect(whole.places).toEqual(['buyer → seller', '30 → 60', 'invoice → statement']);
  });

  it('gives all of a long text that was put in or taken out, which a line cuts short', () => {
    const text = 'A'.repeat(300);
    expect(itemWhole(item({ kind: 'added', oldValue: null, newValue: text }), t)).toEqual({
      title: null,
      cells: [],
      old: null,
      new: text,
      places: [],
      context: null,
      table: null,
    });
  });

  it('gives what text that moved was and is, and what changed in it on the way', () => {
    const whole = itemWhole(
      item({ kind: 'moved', oldValue: 'within three days', newValue: 'within six days', parts: [{ oldValue: 'three', newValue: 'six' }] }),
      t,
    );
    expect(whole).toEqual({ title: null, cells: [], old: 'within three days', new: 'within six days', places: ['three → six'], context: null, table: null });
  });

  it('has nothing more for lines on a drawing, which have no words', () => {
    expect(itemWhole(item({ target: 'stroke', kind: 'added', count: 4, oldValue: null, newValue: null }), t)).toEqual({
      title: null,
      cells: [],
      old: null,
      new: null,
      places: [],
      context: null,
      table: null,
    });
  });
});

describe('changeText', () => {
  const text = (items: ChangeItem[], t = messages.ja) => changeText(items, t);
  const twice = (over: Partial<ChangeItem>) => [item(over), item({ ...over, id: 'p2-1', page: 1 })];

  it('writes one item as the bar does, where it is and all', () => {
    const table = { caption: null, part: 'cell' as const, row: ['Rib'], column: ['Steel'] };
    expect(text([item({ oldValue: 'Q235B', newValue: 'Q355B', table })])).toBe('Rib・Steel：Q235B → Q355B');
  });

  it('writes several by what changed, not by where the first of them is', () => {
    const table = { caption: null, part: 'cell' as const, row: ['Rib'], column: ['Steel'] };
    expect(text(twice({ oldValue: 'Q235B', newValue: 'Q355B', table }))).toBe('Q235B → Q355B');
    expect(text(twice({ kind: 'added', oldValue: null, newValue: '最新', table }))).toBe('「最新」追加');
  });

  it('writes the changes of a sentence, each once', () => {
    const part = (oldValue: string | null, newValue: string | null) => ({ oldValue, newValue });
    const renamed = part('Supplier', 'Contractor');
    expect(text(twice({ oldValue: 'Supplier / Supplier', newValue: 'Contractor / Contractor', count: 2, parts: [renamed, renamed] }))).toBe(
      'Supplier → Contractor',
    );
    expect(text(twice({ oldValue: 'a', newValue: 'b', count: 2, parts: [part(null, '3要素'), part('第1項違反', null)] }))).toBe(
      '「3要素」追加 ／ 「第1項違反」削除',
    );
  });

  it('writes a change that one sentence has twice once, and in how many places', () => {
    const part = (oldValue: string | null, newValue: string | null) => ({ oldValue, newValue });
    const renamed = part('Supplier', 'Contractor');
    const one = (...parts: { oldValue: string | null; newValue: string | null }[]) => item({ ...renamed, count: parts.length, parts });
    expect(text([one(renamed, renamed)], messages.en)).toBe('Supplier → Contractor (2 places)');
    expect(text([one(renamed, part('30', '45'), renamed)])).toBe('Supplier → Contractor ／ 30 → 45（3か所）');
    // Where each is another one, that there are two is seen.
    expect(text([one(renamed, part('30', '45'))])).toBe('Supplier → Contractor ／ 30 → 45');
    // In a cell of a table: after where it is, as the bar has it.
    const table = { caption: null, part: 'cell' as const, row: ['Rib'], column: ['Steel'] };
    expect(text([{ ...one(renamed, renamed), table }])).toBe('Rib・Steel：Supplier → Contractor ／ Supplier → Contractor');
  });

  it('writes the cells of a row the same way, and a row put in as a row', () => {
    const row = { caption: null, part: 'cell' as const, row: ['D16'], column: [] };
    const cell = (oldValue: string, newValue: string) => ({ oldValue, newValue, column: ['A'], row: ['D16'] });
    expect(text(twice({ target: 'table', count: 2, parts: [cell('5.2', '5'), cell('4.2', '4')], table: row }))).toBe('5.2 → 5 ／ 4.2 → 4');
    expect(text(twice({ target: 'table', kind: 'added', oldValue: null, newValue: 'A / 1', table: { ...row, part: 'row' } }))).toBe('行追加：A / 1');
  });

  it('writes a change of the look from what to what, without the words of the first', () => {
    const smaller = { oldValue: '1,096', newValue: '1,096', oldAttrs: { size: 8.4, angle: 0 }, newAttrs: { size: 7.8, angle: 0 } };
    expect(text(twice(smaller))).toBe('文字サイズ 8.4\u00a0→\u00a07.8\u00a0pt');
    // It stands by itself: with a capital where the language has them.
    expect(text(twice(smaller), messages.en)).toBe('Font size 8.4\u00a0→\u00a07.8\u00a0pt');
    expect(text(twice({ oldValue: 'X1', newValue: 'X1' }))).toBe('書式変更');
  });

  it('counts no lines of a drawing beside the items: 「2 件　線分 76本 追加」 was not understood', () => {
    const lines = (count: number, kind: ChangeItem['kind'] = 'added') => item({ kind, target: 'stroke', oldValue: null, newValue: null, count });
    expect(text([lines(75), lines(1)])).toBe('線分 追加');
    expect(text([lines(75), lines(1)], messages.en)).toBe('Line segments added');
    expect(text([lines(75), lines(1)], messages.zh)).toBe('新增线段');
    expect(text([lines(3, 'removed'), lines(1, 'removed')])).toBe('線分 削除');
    // A single one as in the list.
    expect(text([lines(75)])).toBe('線分 75本 追加');
    expect(text(twice({ kind: 'unexplained', target: 'region', oldValue: null, newValue: null }))).toBe('未説明の差分');
  });
});

describe('changedPart', () => {
  it('leaves out what both begin and end with', () => {
    expect(changedPart('Supply Agreement — 2nd edition, Draft', 'Supply Agreement — 3rd edition, Draft')).toEqual([
      '2nd edition',
      '3rd edition',
    ]);
  });
  it('keeps the word after a part that says little, or else the one before', () => {
    expect(changedPart('Supply Agreement Draft 2', 'Supply Agreement Draft 3')).toEqual(['Draft 2', 'Draft 3']);
    expect(changedPart('A 仕様書 抜粋', 'B 仕様書 抜粋')).toEqual(['A 仕様書', 'B 仕様書']);
  });
  it('keeps the words a part stands right against, also where no spaces divide them', () => {
    expect(
      changedPart('公共建築工事標準仕様書(建築工事編)令和4年版', '公共建築工事標準仕様書(建築工事編)令和7年版'),
    ).toEqual(['令和4年版', '令和7年版']);
    expect(
      changedPart('公共建築工事標準仕様書(機械設備工事編)令和7年版', '公共建築工事標準仕様書(機械設備工事編)令和7年版(修補版)'),
    ).toEqual(['令和7年版', '令和7年版(修補版)']);
    expect(changedPart('第2版', '第3版')).toEqual(['第2版', '第3版']);
  });
  it('gives the whole of two lines that have nothing in common', () => {
    expect(changedPart('社外秘', 'Confidential')).toEqual(['社外秘', 'Confidential']);
  });
});

describe('text that reads the same and looks different', () => {
  const smaller = item({
    oldValue: 'この標準図は、国土交通省官庁営繕部の基準です。',
    newValue: 'この標準図は、国土交通省官庁営繕部の基準です。',
    oldAttrs: { size: 11.04, angle: 0 },
    newAttrs: { size: 10.32, angle: 0 },
  });

  it('says in the panel with the whole text what changed: the two texts are the same', () => {
    expect(itemWhole(smaller, messages.ja)).toMatchObject({ old: smaller.oldValue, new: smaller.newValue, places: ['文字サイズ 11\u00a0→\u00a010.3\u00a0pt'] });
    expect(itemWhole(item({ oldValue: 'X1', newValue: 'X1' }), messages.ja).places).toEqual([]);
  });
  it('is found by the line of the list, by the bar, and by its type in the CSV', () => {
    const key = searchText(smaller, messages.ja);
    for (const words of ['文字サイズ縮小', '文字サイズ 11', '書式変更']) expect(key).toContain(searchKey(words));
    expect(searchText(item({}), messages.ja)).not.toContain('書式変更');
  });
});

describe('searchText', () => {
  const find = (it: ChangeItem, words: string) => searchText(it, messages.ja).includes(words);

  it('holds what the list writes, and the words as they were and are', () => {
    expect(find(item({}), '910→1820')).toBe(true);
    expect(find(item({ kind: 'removed', oldValue: '筋かい', newValue: null }), '削除')).toBe(true);
    expect(find(item({ target: 'stroke', kind: 'added', count: 4, oldValue: null, newValue: null }), '線分')).toBe(true);
  });

  it('holds all of a sentence that is listed as it is now, as it was too', () => {
    const sentence = item({
      sentence: true,
      count: 3,
      oldValue: '受注者は、速やかに書面で監督員に報告する。',
      newValue: '受注者は、原則として監督員に報告する。',
      parts: [
        { oldValue: '速やかに', newValue: '原則として' },
        { oldValue: '書面で', newValue: null },
        { oldValue: '監督員', newValue: '監督職員' },
      ],
    });
    expect(find(sentence, '速やかに書面')).toBe(true);
  });

  it('holds where on its sheet it is, as the page writes that', () => {
    const wall = item({ target: 'stroke', oldValue: null, newValue: null, where: { figure: '1階平面図', axes: [['X2', 'X3'], ['Y0']], near: 'トイレ', part: { x: 1, y: 2 } } });
    expect(find(wall, '1階平面図')).toBe(true);
    expect(find(wall, searchKey('X2-X3・Y0通り'))).toBe(true);
    expect(find(wall, 'トイレ')).toBe(true);
    // Found by what is nowhere to be read, it would look like a mistake.
    expect(find({ ...wall, where: { ...wall.where!, axes: [['X2'], ['Y0']] } }, 'トイレ')).toBe(false);
    expect(find(item({ where: { block: true, part: {} } }), '表題欄')).toBe(true);
  });

  it('does not join the pieces it is made of', () => {
    expect(find(item({}), '9101820')).toBe(false);
  });

  it('with the note, as it is now: a reviewer finds again what they wrote', () => {
    const noted = item({ review: { status: 'rejected', note: '寸法が図面と違う' } });
    const key = withNote(searchText(noted, messages.ja), noted);
    expect(key.includes('寸法が図面と違う')).toBe(true);
    expect(key.includes('910→1820')).toBe(true);
    expect(withNote(searchText(item({}), messages.ja), item({}))).toBe(searchText(item({}), messages.ja));
    // What was written for the change history is searched too: 「柱」 finds the columns.
    const named = item({ history: { what: '柱を追加', before: 'なし', after: '柱 １０５角', by: 'ai' } });
    expect(withNote(searchText(named, messages.ja), named)).toContain(searchKey('柱 105角'));
  });
});
