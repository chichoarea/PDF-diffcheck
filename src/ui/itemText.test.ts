import { describe, expect, it } from 'vitest';
import type { ChangeItem } from '../core/report';
import { messages } from '../i18n';
import { changedPart, itemParts, itemText as itemTextIn, itemWhole, searchText, withNote } from './itemText';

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
  it('does not show "X → X" when only the lettering changed', () => {
    expect(itemText(item({ oldValue: 'X1', newValue: 'X1' }))).toBe('「X1」書式変更');
  });
  it('writes stroke changes as a count, as the spec does', () => {
    const strokes = (kind: ChangeItem['kind'], count: number) =>
      itemText(item({ kind, target: 'stroke', count, oldValue: null, newValue: null }));
    expect(strokes('added', 4)).toBe('線分 4本 追加');
    expect(strokes('removed', 2)).toBe('線分 2本 削除');
    expect(strokes('changed', 1)).toBe('線分 1本 変更');
    expect(strokes('moved', 12)).toBe('線分 12本 移動');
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
    // Cut short, the names give way: what changed stays in sight.
    expect(itemParts(short, messages.ja)).toEqual({ body: '71 A 1・V(m3/m)：', tail: '0.39 → 0.4' });
    expect(itemParts(short, messages.en)).toEqual({ body: '71 A 1, V(m3/m):', tail: '\u00a00.39 → 0.4' });
    // …where it is short: a long value is cut at its end, after the names.
    const long = { ...short, kind: 'added' as const, oldValue: null, newValue: '鉄筋はすべて SD345 とし、かぶりは 70mm 以上とする' };
    expect(itemParts(long, messages.ja)).toEqual({
      body: '71 A 1・V(m3/m)：「鉄筋はすべて SD345 とし、かぶりは 70mm 以上とする',
      tail: '」追加',
    });
    // A row known by as few of its names as tell it apart: so in a line of the
    // list, whole where there is room. Figures that would leave the row no
    // room are cut instead: which row it is stays in sight.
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
    expect(itemWhole(added, messages.ja)).toMatchObject({
      old: null,
      new: null,
      places: [],
      cells: ['Item：Grapes', 'Price Old：3', 'Price New：4'],
      table: { caption: '数量表', row: 'Grapes', column: '' },
    });
    const column = item({ target: 'table', kind: 'removed', oldValue: '必需 | 可选', newValue: null, table: { ...where, part: 'column', row: [], column: ['必需/', '可选'] } });
    expect(itemText(column)).toBe('列削除：必需/ 可选');
    const head = item({ target: 'table', oldValue: '序', newValue: '序号', table: { ...where, part: 'head', row: [], column: ['序号'] } });
    expect(itemText(head)).toBe('見出し：序 → 序号');
    expect(itemParts(head, messages.ja)).toEqual({ body: '見出し：', tail: '序 → 序号' });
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
    expect(itemParts(text, messages.ja)).toEqual({ body: '71 B 1・コンクリート量 V：', tail: '0.36 → 0.4' });
    expect(itemText({ ...text, kind: 'added', oldValue: null })).toBe('71 B 1・コンクリート量 V：「0.4」追加');
    expect(itemText({ ...text, kind: 'removed', newValue: null })).toBe('71 B 1・コンクリート量 V：「0.36」削除');
    expect(itemText({ ...text, kind: 'moved', oldValue: '0.4' })).toBe('71 B 1・コンクリート量 V：「0.4」移動');
    expect(itemText({ ...text, table: { ...where, part: 'head', row: [] } })).toBe('見出し：0.36 → 0.4');
    // Read whole: where in the table it is; and searched for by it.
    expect(itemWhole(text, messages.ja).table).toEqual({ caption: '数量表', row: '71 B 1', column: 'コンクリート量 V' });
    expect(searchText(text, messages.ja)).toContain('数量表');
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
    expect(whole).toEqual({ cells: [], old: 'within three days', new: 'within six days', places: ['three → six'], context: null, table: null });
  });

  it('has nothing more for lines on a drawing, which have no words', () => {
    expect(itemWhole(item({ target: 'stroke', kind: 'added', count: 4, oldValue: null, newValue: null }), t)).toEqual({
      cells: [],
      old: null,
      new: null,
      places: [],
      context: null,
      table: null,
    });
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

  it('does not join the pieces it is made of', () => {
    expect(find(item({}), '9101820')).toBe(false);
  });

  it('with the note, as it is now: a reviewer finds again what they wrote', () => {
    const noted = item({ review: { status: 'rejected', note: '寸法が図面と違う' } });
    const key = withNote(searchText(noted, messages.ja), noted);
    expect(key.includes('寸法が図面と違う')).toBe(true);
    expect(key.includes('910→1820')).toBe(true);
    expect(withNote(searchText(item({}), messages.ja), item({}))).toBe(searchText(item({}), messages.ja));
  });
});
