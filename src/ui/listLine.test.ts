import { describe, expect, it } from 'vitest';
import type { ChangeItem, ChangePart } from '../core/report';
import { messages } from '../i18n';
import { itemText, widthOf } from './itemText';
import { changeLine, changeToFit, cutToFit, listLine, namesLeftOut, oldPart, placeToFit, type Fit } from './listLine';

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
const added = (newValue: string, over: Partial<ChangeItem> = {}) => item({ kind: 'added', oldValue: null, newValue, ...over });
const change = (oldValue: string, newValue: string, over: Partial<ChangeItem> = {}) => item({ oldValue, newValue, ...over });
const part = (oldValue: string | null, newValue: string | null): ChangePart => ({ oldValue, newValue });
const cell = (row: string, column: string, over: Partial<ChangeItem>) =>
  item({ table: { caption: null, part: 'cell', row: [row], column: [column] }, ...over });

/** The line, set where a line of the list has room for 15 Japanese letters. */
const line = (it: ChangeItem, { t = messages.ja, ...fit }: Partial<Fit> & { t?: typeof messages.ja } = {}) => {
  const { body, tail } = listLine(it, t, { room: 15, width: widthOf, ...fit });
  // The space before the dots for changes that are not listed does not break.
  return (body + tail).replace(/\u00a0…/g, ' …');
};

describe('cutToFit', () => {
  const upTo = (count: number) => (text: string) => text.length <= count;

  it('is all of a text that fits, whatever tells whether it does', () => {
    expect(cutToFit('the staff of the site', upTo(21))).toBe('the staff of the site');
  });

  it('is as much of its beginning as fits with the dots after it, and nothing that only leads on', () => {
    expect(cutToFit('the staff of the site', upTo(20))).toBe('the staff of the si…');
    expect(cutToFit('the staff of the site', upTo(14))).toBe('the staff of…');
  });

  it('does not end within a figure', () => {
    expect(cutToFit('a total of 6,789,996 yen', upTo(17))).toBe('a total of…');
  });

  // On several lines, a text that is shorter may take one more: a line ends elsewhere.
  it('fits also where less of it takes more room', () => {
    expect(cutToFit('a total of 6,789,996 yen', (text) => text.length <= 17 && text !== 'a total of…')).toBe('a total o…');
  });
});

describe('listLine', () => {
  it('keeps in sight what was done to a mark with a long name, and what tells two of them apart', () => {
    const [ALARM, SMOKE, HEAT] = ["Centrale d'alarme incendie SSI de type 4", '感知器（光電式スポット型2種 露出形）', '感知器（差動式スポット型2種 露出形）'];
    const mark = (kind: ChangeItem['kind'], old: string | null, now: string | null, more: ChangeItem['known'] = {}) => item({ kind, target: 'stroke', oldValue: null, newValue: null, known: { mark: { old: old === null ? null : [old], new: now === null ? null : [now] }, ...more } });
    expect(line(mark('removed', ALARM, null), { t: messages.en })).toBe('Symbol “Centrale…” removed');
    expect(line(mark('added', null, SMOKE))).toBe('記号「感知器（光電式ス…」追加');
    expect(line(mark('moved', SMOKE, SMOKE, { shift: [60, 0] }))).toBe('記号「感知器（光電式ス…」移動');
    expect(line(mark('changed', SMOKE, SMOKE, { turn: 90 }))).toBe('記号「感知器（光電式ス…」回転');
    expect(line(mark('changed', SMOKE, HEAT))).toBe('記号 …光電式… → …差動式…');
    // There is room for all of it.
    expect(line(mark('changed', '煙感知器', '熱感知器'))).toBe('記号 煙感知器 → 熱感知器');
  });

  it('writes all of a line there is room for, as it is written elsewhere', () => {
    const short = cell('売上高', '計画', { oldValue: '1,168', newValue: '720' });
    expect(line(short)).toBe('売上高・計画：1,168 → 720');
    expect(line(short)).toBe(itemText(short, messages.ja));
  });

  describe('in a table', () => {
    it('cuts where it is, not what changed', () => {
      expect(line(cell('売上総利益 (連結)', '2031年度 計画', { oldValue: '1,168', newValue: '720' }))).toBe('売上総利益 (連…：1,168 → 720');
      expect(line(cell('二階の会議室', '面積', { kind: 'removed', oldValue: '38.5', newValue: null }))).toBe('二階の会…・面積：「38.5」削除');
    });

    it('keeps a short name of the column whole, and cuts the one of the row', () => {
      // Several cells of a row, one line each: the column is what tells them apart.
      expect(line(cell('平型 コンクリート', 'A型', { oldValue: '0.43', newValue: '0.4' }))).toBe('平型 コン…・A型：0.43 → 0.4');
      expect(line(cell('水セメント比 (最大)', 'B', { kind: 'removed', oldValue: '60', newValue: null }))).toBe('水セメント比…・B：「60」削除');
    });

    it('…but not down to a letter: the code a row has for its name says which it is', () => {
      const price = cell('GV-1063', '単価(円)', { oldValue: '5,860', newValue: '6,150' });
      const room = widthOf(itemText(price, messages.ja));
      expect(line(price, { room })).toBe('GV-1063・単価(円)：5,860 → 6,150');
      expect(line(price, { room: room - 0.25 })).toBe('GV-1063・単価…：5,860 → 6,150');
      // No room for a word of the column: the name of the row alone, which is whole and needs no dots.
      expect(line(cell('C1', '部材の断面', { oldValue: 'H-300x300', newValue: 'H-250' }))).toBe('C1：H-300x300 → H-250');
    });

    it('says of a row what it is called, where the cut would leave the group it is in alone', () => {
      const table = { caption: null, part: 'cell' as const, row: ['資産の部', '【事業会社】', 'その他の資産'], rowShort: ['【事業会社】', 'その他の資産'], column: [] };
      const total = item({ target: 'table', table, oldValue: '441,880', newValue: '444,258' });
      expect(line(total, { room: 26 })).toBe('【事業会社】 その他の資産：441,880 → 444,258');
      expect(line(total, { room: 21 })).toBe('【事業会社】 その他…：441,880 → 444,258');
      expect(line(total, { room: 18 })).toBe('…その他の資産：441,880 → 444,258');
      expect(line(total)).toBe('その他…：441,880 → 444,258');
      // Several cells of it; and one of them, with its column.
      const parts = [part('441,880', '444,258'), part('1,012,256', '1,019,206')];
      expect(line({ ...total, count: 2, parts }, { room: 18 })).toBe('その他の資産：441,880 → 444,258 …');
      expect(line({ ...total, count: 2, parts }, { room: 17 })).toBe('その他の…：441,880 → 444,258 …');
      expect(line({ ...total, table: { ...table, column: ['増減'] } }, { room: 21 })).toBe('…その他の資産・増減：441,880 → 444,258');
      // In brackets it only says what of the one before it: every other row is called that.
      const margin = { ...table, row: ['営業利益', '<利益率>'], rowShort: undefined };
      expect(line({ ...total, table: margin, oldValue: '3.3%', newValue: '2.0%' }, { room: 12 })).toBe('営業利益…：3.3% → 2.0%');
    });

    it('keeps the name of a row that the cell beside it tells from others with that name, not that cell alone', () => {
      const table = { caption: null, part: 'cell' as const, row: ['剪力墙、框架柱', '-9.600~13.150'], beside: 1, column: ['强度等级'] };
      const wall = item({ target: 'table', table, oldValue: 'C50', newValue: 'C55' });
      expect(line(wall, { room: 40 })).toBe('剪力墙、框架柱 -9.600~13.150・强度等级：C50 → C55');
      expect(line(wall, { room: 18 })).toBe('剪力墙、框架…・强度等级：C50 → C55');
      // In a group: first that is left out.
      const inGroup = { ...table, row: ['主体结构', ...table.row] };
      expect(line({ ...wall, table: inGroup }, { room: 18 })).toBe('剪力墙、框架…・强度等级：C50 → C55');
    });

    it('says of a row put in or taken out what it is called, not what stands before that', () => {
      const row = item({
        target: 'table',
        kind: 'added',
        oldValue: null,
        newValue: '設備の一覧 | 13 | 屋外の受水槽 | 給水 | 2基',
        table: { caption: null, part: 'row', row: ['設備の一覧', '屋外の受水槽'], rowShort: ['屋外の受水槽'], number: '13', column: [] },
      });
      expect(line(row)).toBe('行追加：屋外の受水槽 | 給水…');
      expect(line(row, { room: 40 })).toBe('行追加：設備の一覧 | 13 | 屋外の受水槽 | 給水 | 2基');
      expect(line({ ...row, table: { ...row.table!, row: [], rowShort: undefined } })).toBe('行追加：設備の一覧 | 13…');
    });

    it('cuts the name of a whole table, not what was done to it', () => {
      const table = { caption: '(1) 設計用水平震度1.5G以下の場合', part: 'table' as const, row: [], column: [], relaid: true as const };
      const whole = item({ target: 'table', kind: 'moved', oldValue: '記号 | 容量', newValue: '記号 | 容量', table });
      expect(line(whole, { room: 20 })).toBe('表「(1) 設計用水平震度…」レイアウト変更');
      // Beside how many pages it is on there is less room yet: no name, rather than not what was done.
      expect(line(whole, { room: 11 })).toBe('表「…」レイアウト変更');
      // So many cells of it set in another type: how many is left out first.
      const look = { ...whole, kind: 'changed' as const, count: 142, oldAttrs: { size: 9.6, angle: 0 }, newAttrs: { size: 9, angle: 0 } };
      expect(line(look, { room: 24 })).toBe('表「(1) 設計用水平…」文字サイズ縮小（142か所）');
      expect(line(look)).toBe('表「(1) 設計…」文字サイズ縮小');
      expect(line(look, { room: 11 })).toBe('表「…」文字サイズ縮小');
    });

    it('leaves out where it is where next to nothing would be left of it', () => {
      const look = { oldValue: '1,234,567', newValue: '1,234,567', oldAttrs: { size: 9, angle: 0 }, newAttrs: { size: 8, angle: 0 } };
      expect(line(cell('四輪事業 計', '金額', look))).toBe('「1,234,567」文字サイズ縮小');
      expect(line(cell('資産の部 資産合計', '期末', { oldValue: '18,075,363', newValue: '18,088,839' }))).toBe('18,075,363 → 18,088,839');
      expect(line(cell('資産の部 資産合計', '期末', { oldValue: '18,075,363', newValue: '18,088,839' }), { room: 17 })).toBe('資産…：18,075,363 → 18,088,839');
    });

    it('cuts a text that is too long by itself as any other, without where it is', () => {
      const long = '敷地の境界から三メートル以上離して設置する';
      expect(line(cell('設置の場所', '条件', { kind: 'added', oldValue: null, newValue: long }))).toBe('「敷地の境界から三メー…」追加');
      expect(line(cell('項目の一覧', '名称', { oldValue: long, newValue: '境界の外' }))).toBe('敷地の境界から三… → 境界の外');
    });

    it('says of several changes of a header what changed, not only that it is the header', () => {
      const parts = [part('イ', 'ア、イ'), part('ロ', 'ウ'), part('ハ', 'エ、オ')];
      const head = item({ target: 'table', count: 3, parts, table: { caption: null, part: 'head', row: [], column: [] } });
      expect(line(head, { room: 16 })).toBe('見出し：イ → ア、イ …（3か所）');
      expect(line(head)).toBe('見出し：イ → ア、イ …');
      expect(line(head, { room: 9 })).toBe('イ → ア、イ …');
    });

    it('keeps no room for dots that stand there already, where it can say more of what changed', () => {
      const parts = [part('置信度(%):1-α/双尾', '置信水平(%):1-α/双尾'), part('置信度(%):1-α/单尾', '置信水平(%):1-α/单尾')];
      const head = item({ target: 'table', count: 2, parts, table: { caption: null, part: 'head', row: [], column: [] } });
      const said = '置信度… → 置信水平…（2 处）';
      expect(line(head, { t: messages.zh, room: widthOf(said) })).toBe(said);
      expect(line(head, { t: messages.zh, room: widthOf(said) - 0.5 })).toBe('…度… → …水平…（2 处）');
    });

    describe('several cells of one row', () => {
      const profit = item({
        target: 'table',
        count: 3,
        parts: [part('1,168', '720'), part('△578', '△1,026'), part('6,896', '6,448')],
        table: { caption: null, part: 'cell', row: ['税引前利益'], column: [] },
      });

      it('says which row it is, whole, and the first change of it; how many only where there is room', () => {
        expect(line(profit)).toBe('税引前利益：1,168 → 720 …');
        expect(line(profit, { room: 20 })).toBe('税引前利益：1,168 → 720 …（3か所）');
        expect(line(profit, { room: 28 })).toBe('税引前利益：1,168 → 720 ／ △578 → △1,026 …（3か所）');
        expect(line(profit, { room: 40 })).toBe(itemText(profit, messages.ja));
      });

      it('says all of the changes rather than how many they are', () => {
        const parts = [part('14', '13'), part('40', '39')];
        const door = item({ target: 'table', count: 2, parts, table: { caption: null, part: 'cell', row: ['普通门', 'M1021'], rowShort: ['M1021'], column: [] } });
        const all = 'M1021：14 → 13 ／ 40 → 39';
        expect(line(door, { t: messages.zh, room: widthOf(all) })).toBe(all);
        expect(line(door, { t: messages.zh, room: widthOf(all) - 0.5 })).toBe('M1021：14 → 13 …（2 处）');
        expect(line(door, { t: messages.zh, room: 20 })).toBe(itemText(door, messages.zh));
      });

      it('says in which column the change is, where it is the only one said', () => {
        // 「14 → 13」 alone was taken for the total, which is another column.
        const parts = [
          { ...part('14', '13'), column: ['数量', '二层'], short: ['二层'] },
          { ...part('40', '39'), column: ['数量', '合计'], short: ['合计'] },
          { ...part('PM-1021', 'PM-1021B'), column: ['选用图集'], short: ['选用图集'] },
        ];
        const door = item({ target: 'table', count: 3, parts, table: { caption: null, part: 'cell', row: ['M1021'], column: [] } });
        expect(line(door, { t: messages.zh, room: 17 })).toBe('M1021·二层：14 → 13 …（3 处）');
        expect(line(door, { t: messages.zh, room: 13 })).toBe('M1021·二层：14 → 13 …');
        expect(line(door, { t: messages.zh, room: 9 })).toBe('M1021：14 → 13 …');
      });

      it('takes them as they stand, though many other items say the first: the main figure of the row', () => {
        const often = ({ oldValue }: ChangePart) => (oldValue === '1,168' ? 12 : 1);
        expect(line(profit, { often })).toBe('税引前利益：1,168 → 720 …');
        // But a dash that is another one says little.
        const parts = [part('-', '－'), part('△578', '△1,026')];
        expect(line({ ...profit, count: 2, parts })).toBe('税引前利益：△578 → △1,026 …');
      });

      it('cuts the name where the first change has no room beside it, and leaves the changes out last', () => {
        const wide = (row: string) => ({
          ...profit,
          count: 2,
          parts: [part('18,075', '18,088'), part('1', '2')],
          table: { ...profit.table!, row: [row] },
        });
        expect(line(wide('当社株主に帰属する当期純利益'))).toBe('当社株…：18,075 → 18,088 …');
        const wider = { ...wide('当社株主に帰属する当期純利益'), parts: [part('18,075,363', '18,088,839'), part('1', '2')] };
        expect(line(wider)).toBe('当社株主に帰属する…（2か所）');
      });

      it('says of a text what differs in it, rather than only which row it is', () => {
        const rowOf = (row: string, parts: ChangePart[]) =>
          item({ target: 'table', count: parts.length, parts, table: { caption: null, part: 'cell', row: [row], column: [] } });
        const gauge = rowOf('圧力', [
          { ...part('制御又は警報用', '警報用'), column: ['機能又は適用'], short: ['適用'] },
          { ...part('電動弁、ダンパー等の制御用', '密閉式膨張タンクの監視用'), column: ['用途'], short: ['用途'] },
        ]);
        expect(line(gauge, { room: 21 })).toBe('圧力・適用：制御又は警報用 → 警報用 …');
        expect(line(gauge, { room: 16.5 })).toBe('圧力・適用：「制御又は」削除 …');
        expect(line(gauge)).toBe('圧力：「制御又は」削除 …');
        const plate = rowOf('连接板', [part('δ=12 200×300', 'δ=12 180×240'), part('Q235B', 'Q355B')]);
        expect(line(plate, { t: messages.zh, room: 17 })).toBe('连接板：…200×300 → …180×240 …');
        expect(line(plate, { t: messages.zh, room: 15 })).toBe('连接板：200×300 → 180×240 …');
        // More of it where there is room, and the same change made twice said once.
        const same = part('ステンレス鋼管の溶接部', '塗覆装鋼管の溶接部');
        expect(line(rowOf('排水管', [same, same]), { room: 25 })).toBe('排水管：ステンレス鋼管… → 塗覆装鋼管…（2か所）');
        // Beside a name that is cut as well: a unit takes the room of a word of the name.
        const share = rowOf('注4 1株当たり当期利益', [part('290.06 円', '273.54 円'), part('+ 1.24 円', '+ 17.76 円')]);
        expect(line(share, { room: 17 })).toBe('注4 1…：290.06 円 → 273.54 円 …');
        expect(line(share, { room: 14 })).toBe('注4 1…：290.06 → 273.54 …');
        // Cut for a name that is short, where nothing of it has room whole.
        const words = rowOf('台座', [part('さび止めペイント塗りの後に仕上げ', '亜鉛めっきのままとする'), part('1', '2')]);
        expect(line(words)).toBe('台座：さび止め… → 亜鉛めっ… …');
      });

      // A post of a calculation sheet: 「…1.6 → …0.6」 was all that was said of it, without the sign, though the result is in the next column.
      it('says a figure that changed rather than what differs in the sum it comes from', () => {
        const at = (column: string, change: ChangePart) => ({ ...change, column: [column], short: [column] });
        const post = item({
          target: 'table',
          count: 4,
          parts: [at('2階', part('-', '×')), at('1階', part('×', '-')), at('X方向', part('0.00×0.50×1.00-1.6', '0.00×0.50×1.00-0.6')), at('N', part('-1.60', '-0.60'))],
          table: { caption: null, part: 'cell', row: ['階1', 'X1', 'Y5'], column: [] },
        });
        expect(line(post, { room: 16 })).toBe('階1 X1 Y5・N：-1.60 → -0.60 …');
        expect(line(post, { room: 21 })).toBe('階1 X1 Y5・N：-1.60 → -0.60 …（4か所）');
        // The same in several columns: by the one whose name leaves room for it, or by none.
        const sums = { ...post, count: 5, parts: [...post.parts!.slice(0, 3), at('X方向', part('-1.60', '-0.60')), post.parts![3]!] };
        expect(line(sums, { room: 18 })).toBe('階1 X1 Y5・X方向：-1.60 → -0.60 …');
        expect(line(sums, { room: 16 })).toBe('階1 X1 Y5・N：-1.60 → -0.60 …');
        expect(line(sums, { room: 14.5 })).toBe('階1 X1 Y5：-1.60 → -0.60 …');
        // The sum itself where there is room for all of it.
        expect(line(post, { room: 33 })).toBe('階1 X1 Y5・X方向：0.00×0.50×1.00-1.6 → 0.00×0.50×1.00-0.6 …');
      });

      it('leaves out in how many cells the change is before it cuts the name of the row', () => {
        const both = part('H2(へ)', 'T(ぬ)');
        const joint = item({ target: 'table', count: 2, parts: [both, both], table: { caption: null, part: 'cell', row: ['階1', 'X2.8', 'Y0'], column: [] } });
        const all = '階1 X2.8 Y0：H2(へ) → T(ぬ)';
        expect(line(joint, { room: 25 })).toBe(`${all}（2か所）`);
        expect(line(joint, { room: widthOf(all) })).toBe(all);
      });

      it('names a heading by what stands over it, not by what it is called now', () => {
        const heading = (over: string[]) =>
          item({
            target: 'table',
            count: 2,
            parts: [{ ...part('記号', '号'), column: [...over, '号'], short: [...over, '号'] }, part('マンホールふた', '鋳鉄製マンホールふた')],
            table: { caption: null, part: 'head', row: [], column: [] },
          });
        expect(line(heading([]))).toBe('見出し：記号 → 号 …（2か所）');
        expect(line(heading(['仕様']))).toBe('見出し・仕様：記号 → 号 …');
      });
    });

    describe('a text in a cell', () => {
      const zh = (row: string, column: string, oldValue: string, newValue: string, room: number) =>
        line(cell(row, column, { oldValue, newValue }), { t: messages.zh, room });

      it('leaves out the words both have before it leaves out where the cell is', () => {
        expect(zh('FM乙1221', '备注', '楼梯间', '楼梯间常闭', 15)).toBe('FM乙1221·备注：新增“常闭”');
        expect(zh('卫生间', '楼地面', '防滑地砖 300×300', '防滑地砖 600×600', 20)).toBe('卫生间·楼地面：…300×300 → …600×600');
        expect(line(cell('納品', '条件', { oldValue: '納品は注文から30日以内とする', newValue: '納品は注文から14日以内とする' }))).toBe(
          '納品・条件：…30日… → …14日…',
        );
      });

      it('then the name of the column, then the dots', () => {
        expect(zh('卫生间', '楼地面', '防滑地砖 300×300', '防滑地砖 600×600', 15.5)).toBe('卫生间：…300×300 → …600×600');
        expect(zh('卫生间', '楼地面', '防滑地砖 300×300', '防滑地砖 600×600', 13.6)).toBe('卫生间：300×300 → 600×600');
        // The name of the row stands there whole: no dots after it.
        expect(zh('走廊', '顶棚', '乳胶漆顶棚', '矿棉板吊顶', 15)).toBe('走廊：乳胶漆顶棚 → 矿棉板吊顶');
      });

      it('keeps a short name of the row though what changed is cut for it, but no figure', () => {
        expect(zh('走廊', '顶棚', '乳胶漆顶棚', '矿棉板吊顶', 13)).toBe('走廊：乳胶漆… → 矿棉板吊…');
        expect(zh('合计', '期末', '18,075,363', '18,088,839', 14)).toBe('18,075,363 → 18,088,839');
      });
    });
  });

  describe('a change from one text to another', () => {
    it('writes the part that differs, with as much around it as there is room for', () => {
      const sales = change('売上高は1,234億円となった', '売上高は1,111億円となった');
      expect(line(sales, { room: 12 })).toBe('…1,234億… → …1,111億…');
      // No room for the word before 「は」: that alone would say nothing.
      expect(line(sales)).toBe('…1,234億円… → …1,111億円…');
      expect(line(sales, { room: 22 })).toBe('売上高は1,234億円… → 売上高は1,111億円…');
      expect(line(sales, { room: 28 })).toBe('売上高は1,234億円となった → 売上高は1,111億円となった');
      const days = change('Delivery within 30 days of the order', 'Delivery within 14 days of the order');
      expect(line(days)).toBe('…30 days… → …14 days…');
      expect(line(days, { room: 20 })).toBe('…within 30 days… → …within 14 days…');
    });

    it('keeps the sign of a figure with it', () => {
      expect(line(change('前年度にくらべて△13.1ポイントの減', '前年度にくらべて△19.4ポイントの減'), { room: 11.5 })).toBe('…△13.1… → …△19.4…');
      // What stands between two figures is no sign of the second.
      expect(line(change('2026-08-05', '2026-11-20'), { room: 12 })).toBe('…08-05 → …11-20');
      expect(line(change('長さ -5.5', '長さ -6.5'), { room: 8 })).toBe('…-5.5 → …-6.5');
    });

    it('does not cut a figure in two: what is left would be another one', () => {
      expect(line(change('木材 1,250,000 円', '鋼材 1,480,000 円'), { room: 11 })).toBe('木材… → 鋼材…');
      expect(line(change('18,075,363 6,964,203', '18,088,839 6,934,446'), { room: 16 })).toBe('18,075,363… → 18,088,839…');
      // …nor is its sign left without it.
      const signed = change('前期 △578 増減', '当期 △1,026 増減');
      expect(line(signed, { room: 10 })).toBe('前期… → 当期…');
      expect(line(signed, { room: 11 })).toBe('前期… → 当期 △1,026…');
      // Boxes to be filled in are no sign of anything after them.
      expect(line(change('202□-□□-□□', '2026-03-01'), { room: 12 })).toBe('202□-□□… → 2026-03-01');
      // Nothing else is there to show: the dots say that it goes on.
      expect(line(change('1234567890123456', '6543210987654321'), { room: 10 })).toBe('123456… → 654321…');
    });

    it('says of words put in or taken out just that', () => {
      expect(line(change('配管の鋼管製の継手は規格品とすること。', '配管の継手は規格品とすること。'))).toBe('「鋼管製の」削除');
      expect(line(change('The tenant shall repair the roof', 'The tenant shall promptly repair the roof'), { t: messages.en })).toBe('“promptly” added');
    });

    it('gives each of two long texts half of the line, and the longer what the shorter leaves', () => {
      expect(line(change('木製の建具はすべて取り替える', '外壁の塗装は二回塗りとする'))).toBe('木製の建具は… → 外壁の塗装は…');
      expect(line(change('木製の建具はすべて取り替える', '外壁'))).toBe('木製の建具はすべて取… → 外壁');
      expect(line(change('外壁', '木製の建具はすべて取り替える'))).toBe('外壁 → 木製の建具はすべて取…');
    });

    it('says first that it is in a header or a footer', () => {
      const header = change('管理規約 第1版 2031年4月1日 改定', '管理規約 第2版 2031年4月1日 改定', { target: 'header' });
      expect(line(header, { room: 13 })).toMatch(/^ヘッダー：.*1.* → .*2/);
      expect(widthOf(line(header, { room: 13 }))).toBeLessThanOrEqual(13);
    });
  });

  describe('a sentence that changed in several places', () => {
    const sentence = item({ count: 2, oldValue: '供給者', newValue: '受注者', parts: [part('供給者である会社', '受注者である会社'), part('100', '120')] });

    it('says how many where there is no room for all', () => {
      expect(line(sentence, { room: 30 })).toBe('供給者である会社 → 受注者である会社 ／ 100 → 120');
      expect(line(sentence, { room: 24 })).toBe('供給者である会社 → 受注者である会社 …（2か所）');
    });

    it('says the change first that is not in many other items', () => {
      const often = (one: ChangePart) => (one.oldValue === '100' ? 1 : 35);
      expect(line(sentence, { often })).toBe('100 → 120 …（2か所）');
      // Where there is room for all, they stand as in the sentence.
      expect(line(sentence, { often, room: 30 })).toBe('供給者である会社 → 受注者である会社 ／ 100 → 120');
      // Found twice, or both in many: as they come.
      expect(line(sentence, { often: (one) => (one.oldValue === '100' ? 1 : 2) })).toMatch(/^供給者/);
      expect(line(sentence, { often: () => 35 })).toMatch(/^供給者/);
    });

    it('says a change of words before one of dots or commas', () => {
      const contents = item({ count: 3, parts: [part('....', '.'), part('7 環境', '8 環境'), part('、', '，')] });
      expect(line(contents)).toBe('7 環境 → 8 環境 …（3か所）');
      expect(line(item({ count: 2, parts: [part('、', '，'), part(null, '。')] }), { room: 9.5 })).toBe('、 → ， …（2か所）');
    });

    it('cuts the first where not even that has room, and keeps what was done to it', () => {
      const words = item({ count: 2, parts: [part(null, '三つの条件をすべて満たすとき'), part('(法第9条に違反)', null)] });
      expect(line(words)).toBe('「三つの条…」追加 …（2か所）');
    });

    it('leaves out how many rather than cut a figure in two', () => {
      const total = item({ count: 2, parts: [part('6,789,996', '6,760,239'), part('6,726,450', '6,696,693')] });
      expect(line(total, { room: 17.5 })).toBe('6,789,996 → 6,760,239 …（2か所）');
      expect(line(total)).toBe('6,789,996 → 6,760,239 …');
      // …nor any word of what changed, where that leaves it whole.
      const names = item({ count: 2, parts: [part('供給者である', '受注者である'), part('100', '120')] });
      expect(line(names)).toBe('供給者である → 受注者である …');
    });

    it('says what changed in one that was rewritten, not how it begins', () => {
      const rewritten = item({
        sentence: true,
        count: 4,
        oldValue: '税引前利益は、営業利益の減少などにより、6,896億円と前年同期にくらべ、2,151億円、23.8%の減益となりました。',
        newValue: '税引前利益は、営業利益の減少などにより、6,448億円と前年同期にくらべ、2,599億円、28.7%の減益となりました。',
        parts: [part('6,896億円', '6,448億円'), part('2,151億円', '2,599億円'), part('23.8%', '28.7%')],
      });
      expect(itemText(rewritten, messages.ja)).toMatch(/^「税引前利益は、.*」を4か所変更$/);
      expect(line(rewritten, { room: 17 })).toBe('6,896億円 → 6,448億円 …（3か所）');
      expect(line({ ...rewritten, parts: [part('、', '，'), ...rewritten.parts!] }, { room: 17 })).toMatch(/^6,896億円 → /);
      // A record that has none of them, only how many: its words.
      expect(line({ ...rewritten, parts: undefined })).toBe('「税引前利益は…」を4か所変更');
    });

    it('says a change that tells something before one of a letter, and before the number of the clause', () => {
      const clause = (parts: ChangePart[], before = '6.8布点', now = '6.7布点') =>
        item({ sentence: true, count: parts.length, oldValue: `${before}${'的质量保证'.repeat(8)}`, newValue: `${now}${'质量保证'.repeat(9)}`, parts });
      const words = part('质量保证', '质量控制');
      expect(line(clause([part('的', null), part('c', 'b'), words]))).toBe('质量保证 → 质量控制 …');
      // Its number is one when it stands at the start, as in 「6.8 → 6.7」; the figure within is not.
      expect(line(clause([part('6.8', '6.7'), part('的', null), words]))).toBe('质量保证 → 质量控制 …');
      expect(line(clause([part('(2)', '(ア)'), words, part('的', null)], '(2)布点', '(ア)布点'))).toBe('质量保证 → 质量控制 …');
      expect(line(clause([part('0.8', '0.7'), part('的', null), words]))).toMatch(/^0\.8 → 0\.7/);
      // In English a word is longer, and an article is none.
      expect(line(clause([part('the', null), part('of', 'in'), part('may', 'shall')]))).toBe('may → shall …（3か所）');
      // By what differs, not by the words around it.
      expect(line(clause([part('，确保质量', '确保质量'), part('生产及使用', '生产和使用'), part('原料', '资料')]))).toBe('原料 → 资料 …（3か所）');
      // One letter can be all that matters: 「shall」 become 「should」, a 「not」 put in.
      expect(line(clause([part('的', null), part('指标应', '指标宜'), part('原料', '资料')]))).toMatch(/^指标应 → 指标宜/);
      expect(line(clause([part('的', null), part('得', '不得'), part('原料', '资料')]))).toMatch(/^得 → 不得/);
    });

    it('says how the sentence begins where none of its changes tells anything', () => {
      const letters = item({
        sentence: true,
        count: 3,
        oldValue: `c)社会生产资料，包括工农业的生产和排污、灌溉用水及化肥农药的施用情况等；`,
        newValue: `b)社会生产资料，包括工农业生产和排污、灌溉用水及化肥农药施用情况等;`,
        parts: [part('c', 'b'), part('的', null), part('；', ';')],
      });
      expect(line(letters)).toBe('「b)社会生产资…」を3か所変更');
      // A name replaced throughout does, though many items say it.
      const often = ({ oldValue }: ChangePart) => (oldValue === '原料' ? 35 : 1);
      expect(line({ ...letters, parts: [part('的', null), part('原料', '资料'), part('c', 'b')] }, { often })).toBe('原料 → 资料 …（3か所）');
    });

    it('writes a short sentence that changed in many places as it was and as it is, from where the two part', () => {
      const words = { sentence: true as const, count: 3, parts: [part(null, '各'), part('の', 'は'), part('。', ';')] };
      const both = change('区域の全体で共通の基準を定めること。', '区域の全体で各階は共通の基準を定める;', words);
      expect(line(both)).toBe('…共通の基準… → …各階は共通の…');
    });

    it('says the same change made twice once', () => {
      const twice = item({ count: 2, parts: [part('供給者である', '受注者である'), part('供給者である', '受注者である')] });
      expect(line(twice, { room: 19 })).toBe('供給者である → 受注者である（2か所）');
      expect(line(twice)).toBe('供給者… → 受注者…（2か所）');
    });

    it('…though there were room for both', () => {
      const dots = part('..', null);
      const twice = item({ oldValue: '..', newValue: null, count: 2, parts: [dots, dots] });
      expect(line(twice)).toBe('「..」削除（2か所）');
      expect(line({ ...twice, parts: [dots, part('a', 'b'), dots] })).toBe('「..」削除 ／ a → b（3か所）');
      // Two that differ are seen to be two.
      expect(line({ ...twice, parts: [dots, part('a', 'b')] })).toBe('「..」削除 ／ a → b');
      // In a table: after where it is; a row that was put in has the same value in two of its cells.
      const cell = { caption: null, part: 'cell' as const, row: ['Rib'], column: ['A'] };
      expect(line({ ...twice, table: cell })).toBe('Rib・A：「..」削除（2か所）');
      const steel = part('Q235B', 'Q355B');
      expect(line({ ...twice, target: 'table', table: cell, parts: [steel, steel] })).toBe('Rib：Q235B → Q355B（2か所）');
      const one = part(null, '1');
      const row = { caption: null, part: 'row' as const, row: ['Rib'], column: [] };
      expect(line(item({ kind: 'added', target: 'table', table: row, oldValue: null, newValue: 'Rib / 1 / 1', parts: [part(null, 'Rib'), one, one] }))).toBe(
        '行追加：Rib / 1 / 1',
      );
    });
  });

  it('says of a list numbered anew from which numbers to which; how many only where there is room for that', () => {
    const list = item({ oldValue: '(イ)–(ニ)', newValue: '(ア)–(エ)', count: 4, renumbered: true });
    expect(line(list, { room: 20 })).toBe('番号 (イ)–(ニ) → (ア)–(エ)（4か所）');
    expect(line(list)).toBe('番号 (イ)–(ニ) → (ア)–(エ)');
    expect(line(list, { t: messages.en })).toBe('Numbering (イ)–(ニ) → (ア)…');
    // The same of a list in a cell of a table: which row it is, first.
    const change = {
      target: 'table' as const,
      oldValue: '(イ) C2及びE2は、手動式コーン上下機構付きとする。 (ロ) CAはオートコーンとする。',
      newValue: '(ア) C2及びE2は、手動式コーン上下機構付きとする。 (イ) CAはオートコーンとする。',
    };
    expect(line(cell('線状吹出口', '記事', change), { room: 20 })).toBe('線状吹出口：番号 (イ)–(ロ) → (ア)–(イ)');
    expect(line(cell('シーリングディフューザー', '記事', change), { room: 20 })).toBe('シーリン…：番号 (イ)–(ロ) → (ア)–(イ)');
    expect(line(cell('シーリングディフューザー', '記事', change))).toBe('番号 (イ)–(ロ) → (ア)–(イ)');
    expect(changeToFit(cell('線状吹出口', '記事', change), messages.ja, () => true)).toBeNull();
  });

  it('says of text that moved that it did, and in how many places it changed where they do not fit', () => {
    const moved = item({ kind: 'moved', oldValue: '共用部分の清掃は毎日行う', newValue: '共用部分の清掃は毎週行う', parts: [part('毎日', '毎週')] });
    expect(line(moved, { room: 26 })).toBe('「共用部分の清掃は毎週行う」移動（毎日 → 毎週）');
    expect(line(moved)).toBe('「共用…」移動（毎日 → 毎週）');
    expect(line({ ...moved, parts: [part('毎日の午前', '毎週の午後')] })).toBe('「共用部…」移動（1か所変更）');
  });

  describe('for several items that say the same change', () => {
    const lineOf = (items: ChangeItem[], room = 15) => {
      const { body, tail } = changeLine(items, messages.ja, { room, width: widthOf });
      return (body + tail).replace(/\u00a0…/g, ' …');
    };

    it('writes what changed, in the room there is, not where the first of them is', () => {
      const days = { oldValue: '納品は注文から30日以内とする', newValue: '納品は注文から14日以内とする' };
      const [one, other] = [cell('納品', '条件', days), cell('検収', '条件', days)];
      expect(lineOf([one, other], 40)).toBe('納品は注文から30日以内とする → 納品は注文から14日以内とする');
      expect(lineOf([one, other])).toBe('…30日以内… → …14日以内…');
      expect(lineOf([one], 40)).toBe('納品・条件：納品は注文から30日以内とする → 納品は注文から14日以内とする');
      expect(lineOf([one])).toBe('納品・条件：…30日… → …14日…');
    });

    it('says what changed in a rewritten sentence', () => {
      const rewritten = item({
        sentence: true,
        count: 3,
        oldValue: '営業利益は、費用の減少などにより、208億円と前年同期にくらべ71.5%の減益となりました。',
        newValue: '営業損失は、費用の増加などにより、239億円と前年同期にくらべ969億円の減益となりました。',
        parts: [part('営業利益', '営業損失'), part('減少', '増加'), part('71.5%', '969億円')],
      });
      expect(lineOf([rewritten], 18)).toBe('営業利益 → 営業損失 …（3か所）');
      expect(lineOf([rewritten], 24)).toBe('営業利益 → 営業損失 ／ 減少 → 増加 …（3か所）');
    });

    it('says what was done to the lines of a drawing, and how the look changed', () => {
      const lines = (count: number) => added('', { target: 'stroke', newValue: null, count });
      expect(lineOf([lines(75), lines(1)])).toBe('線分 追加');
      const smaller = change('1,096', '1,096', { oldAttrs: { size: 8.4, angle: 0 }, newAttrs: { size: 7.8, angle: 0 } });
      expect(lineOf([smaller, { ...smaller, oldValue: '98', newValue: '98' }])).toBe('文字サイズ 8.4\u00a0→\u00a07.8\u00a0pt');
    });
  });

  it('is never wider than the room there is', () => {
    const texts = ['A', '1,234', '売上高', 'Delivery within 30 days of the order', '敷地の境界から三メートル以上離して設置する', 'x'.repeat(80), '一'.repeat(60)];
    const items: ChangeItem[] = [];
    for (const a of texts) {
      items.push(added(a), cell('四輪事業 計', '金額の合計', { kind: 'removed', oldValue: a, newValue: null }));
      for (const b of texts) {
        if (a === b) continue;
        items.push(change(a, b), cell(a, b, { oldValue: a, newValue: b }), change(a, b, { target: 'footer' }));
        items.push(item({ count: 2, parts: [part(a, b), part(null, a)] }));
        items.push(item({ target: 'table', count: 2, parts: [part(a, b), part(b, a)], table: { caption: null, part: 'cell', row: [b], column: [] } }));
        items.push(item({ kind: 'moved', oldValue: a, newValue: b, parts: [part(a, b)] }));
        items.push(item({ sentence: true, count: 4, oldValue: a + b, newValue: b + a }));
      }
    }
    for (const t of [messages.ja, messages.en, messages.zh]) {
      for (const room of [12, 15, 17]) {
        for (const it of items) {
          const text = line(it, { t, room });
          expect(widthOf(text), `${room}: ${text}`).toBeLessThanOrEqual(room + 1e-9);
        }
      }
    }
  });
});

describe('namesLeftOut', () => {
  const leftOut = (it: ChangeItem, t = messages.ja) => namesLeftOut(it, listLine(it, t, { room: 15, width: widthOf }), t);

  it('are the names of the row and the column of a cell its line cuts short, or leaves out', () => {
    expect(leftOut(cell('AW-1', '数量', { oldValue: '3', newValue: '4' }))).toBe('');
    const door = cell('WD1', '寸法', { oldValue: '780x2000', newValue: '780x2100' });
    expect([line(door), leftOut(door)]).toEqual(['WD1：780x2000 → 780x2100', '寸法']);
    const wall = cell('剪力墙、框架柱 -9.600～13.150', '强度等级', { oldValue: 'C50', newValue: 'C55' });
    expect([line(wall, { t: messages.zh }), leftOut(wall, messages.zh)]).toEqual(['剪力墙…·强度等级：C50 → C55', '剪力墙、框架柱 -9.600～13.150']);
    const pump = cell('冷却水ポンプ（高架水槽用）', '定格電流', { oldValue: '112.5 A', newValue: '150.0 A' });
    expect([line(pump), leftOut(pump)]).toEqual(['冷却水ポン…：112.5… → 150.0…', '冷却水ポンプ（高架水槽用）・定格電流']);
  });

  it('are the columns of several cells of a row, which its line has no room for; each once', () => {
    const at = (column: string, oldValue: string, newValue: string): ChangePart => ({ oldValue, newValue, column: ['数量', column], short: [column] });
    const row = (name: string, parts: ChangePart[]) => item({
      target: 'table',
      count: parts.length,
      parts,
      table: { caption: null, part: 'cell', row: [name], column: [] },
    });
    const door = row('M1021', [at('一层', '14', '13'), at('合计', '40', '39')]);
    expect([line(door, { t: messages.zh }), leftOut(door, messages.zh)]).toEqual(['M1021：14 → 13 ／ 40 → 39', '一层 ／ 合计']);
    expect(leftOut(row('M1021', [at('一层', '14', '13'), at('一层', '40', '39')]), messages.zh)).toBe('一层');
    expect(leftOut(row('冷却水ポンプ（高架水槽用）', [at('電流', '112.5 A', '150.0 A'), at('出力', '40', '39')]))).toBe('冷却水ポンプ（高架水槽用）・電流 ／ 出力');
  });

  it('are none of what is no cell', () => {
    expect(leftOut(change('冷却水ポンプ（高架水槽用）は二台とする。', '冷却水ポンプ（高架水槽用）は三台とする。'))).toBe('');
    const row = { target: 'table' as const, table: { caption: null, part: 'row' as const, row: ['冷却水ポンプ（高架水槽用）'], column: [] } };
    expect(leftOut(added('冷却水ポンプ（高架水槽用） 12.5 二台', row))).toBe('');
  });
});

describe('changeToFit', () => {
  /** The line in a bar with room for so many Japanese letters. */
  const bar = (it: ChangeItem, room: number, t = messages.ja) => {
    const said = changeToFit(it, t, ({ body, tail }) => widthOf(body + tail) <= room);
    return said && said.body + said.tail;
  };
  const [before, now] = [
    '必要に応じ、1号消火栓の場合は1を、2号消火栓の場合は2を、補助散水栓の場合は補を記入する。',
    '必要に応じ、易操作性1号消火栓の場合は易1を、2号消火栓の場合は2を、補助散水栓の場合は補を記入する。',
  ];

  it('keeps what was done to a mark, however much the sheet says of it', () => {
    const cells = ["Centrale d'alarme incendie SSI de type 4 ou report d'alarme", 'Cooper'];
    const gone = item({ kind: 'removed', target: 'stroke', oldValue: null, newValue: null, known: { mark: { old: cells, new: null } } });
    expect(bar(gone, 30, messages.en)).toMatch(/^Symbol “Centrale d'alarme incendie S.*…” removed$/);
    expect(bar(gone, 60, messages.en)).toBe(`Symbol “${cells.join(' / ')}” removed`);
  });

  it('says of a long text what changed in it, and where it is', () => {
    const cellOf = (row: string[]) =>
      item({
        target: 'table',
        oldValue: before,
        newValue: now,
        table: { caption: null, part: 'cell', row, rowShort: row.slice(-1), column: ['備考'] },
      });
    const said = bar(cellOf(['衛生', '消火', '屋内消火栓']), 40)!;
    expect(said).toMatch(/^屋内消火栓・備考：…1号消火栓.*… → …易操作性1号消火栓.*…$/);
    expect(widthOf(said)).toBeLessThanOrEqual(40);
    expect(bar(cellOf(['消火', '屋内消火栓']), 60)).toMatch(/^消火 屋内消火栓・備考：.*1号消火栓.*… → .*易操作性1号消火栓.*…$/);
    // The same of text that is in no table.
    expect(bar(change(before, now), 30)).toMatch(/^…1号消火栓.*… → …易操作性1号消火栓.*…$/);
  });

  it('cuts where it is short, however long that is, so that what changed is said', () => {
    const said = bar(cell(before, '備考', { target: 'table', oldValue: 'ビニル管、鋳鉄管', newValue: 'ポリエチレン管' }), 30)!;
    expect(said).toMatch(/^必要に応じ.*…・備考：ビニル管、鋳鉄管 → ポリエチレン管$/);
  });

  it('says what was only put in or taken out', () => {
    const more = cell('返り', '備考', { target: 'table', oldValue: before, newValue: `${before}破線としてもよい。` });
    expect(bar(more, 30)).toBe('返り・備考：「破線としてもよい。」追加');
    // With all the room there is, also where the change itself is short.
    const [row, names] = ['床置形パッケージ形空気調和機', ['共通', '床置形パッケージ形空気調和機']];
    const table = { caption: null, part: 'cell' as const, row: names, rowShort: [row], column: ['備考'] };
    const less = item({ target: 'table', oldValue: '屋外機ホース格納箱付き', newValue: '屋外機箱付き', table });
    expect(bar(less, 34)).toBe('床置形パッケージ形空…・備考：屋外機ホース格納箱付き → 屋外機箱付き');
  });

  it('leaves to others what is not one change of a text', () => {
    expect(bar(added(before), 20)).toBeNull();
    expect(bar(change(before, before, { oldAttrs: { size: 8, angle: 0 }, newAttrs: { size: 7, angle: 0 } }), 20)).toBeNull();
    expect(bar(change(before, now, { sentence: true }), 20)).toBeNull();
    expect(bar(change('1', '2', { target: 'header' }), 20)).toBeNull();
    expect(bar(cell('屋内消火栓', '', { target: 'table', count: 2, parts: [part('1', '2'), part('3', '4')] }), 20)).toBeNull();
  });
});

describe('oldPart', () => {
  it('is what of a text is not in the one that took its place, with dots for the rest', () => {
    expect(oldPart('6,516億円と前年度にくらべ', '6,068億円と前年度にくらべ')).toBe('6,516…');
    expect(oldPart('防滑地砖 300×300', '防滑地砖 600×600')).toBe('…300×300');
    expect(oldPart('Delivery within 30 days of the order', 'Delivery within 14 days of the order')).toBe('…30…');
  });

  it('is none where all of it differs, or it only has words more now', () => {
    expect(oldPart('910', '1820')).toBeNull();
    expect(oldPart('楼梯间', '楼梯间常闭')).toBeNull();
  });
});

describe('placeToFit', () => {
  const place = (where: ChangeItem['where'], letters: number, t = messages.ja) =>
    placeToFit(added('A', { where, newBox: { x: 0, y: 0, width: 1, height: 1 } }), t, (text) => widthOf(text) <= letters);
  const figure = '(a) 大便器、床置形小便器及び掃除流し用床排水トラップとビニル管接続要領';

  it('cuts what a figure is called, not where in it something is: that is all that one line differs in from the next', () => {
    expect(place({ figure, near: 'ビニル管', part: {} }, 20)).toBe('(a) 大便器、床置形小… 「ビニル管」付近');
    expect(place({ figure, part: { x: 2, y: 0 } }, 20)).toBe('(a) 大便器、床置形小便器及び掃除… 右上');
    expect(place({ figure: '1階平面図', axes: [['X2', 'X3'], ['Y0']], part: {} }, 20)).toBe('1階平面図 X2–X3・Y0通り');
  });

  it('…and the heading of a note, not the number of the clause; or which of the notes it is', () => {
    expect(place({ section: 'GENERAL STRUCTURAL STEEL AND WELDING NOTES', clause: '12', part: {} }, 15, messages.en)).toBe('GENERAL STRUCTUR…, item 12');
    expect(place({ figure, section: '注', clause: '(イ)', ofSeveral: true, part: {} }, 18)).toBe('(a) 大便器、床置形小便器… 注 (イ)');
    expect(place({ near: 'コンクリート基礎の高さとアンカーボルトの適用例', part: {} }, 18)).toBe('「コンクリート基礎の高さとア…」付近');
  });

  it('keeps the first letters of the name where there is no room for both, and says the rest as it is', () => {
    const many = { figure: '(c) 6本立て以上', near: '圧力検知式漏洩検知装置を設ける場合', part: {} };
    expect(place(many, 18)).toBe('(c) 6本… 「圧力検知式漏洩検知装置を設ける場合」付近');
    expect(place({ block: true, near: 'DATE', part: {} }, 3)).toBe('表題欄「DATE」');
    // A short one stays whole: its first letters and the dots would be as long.
    expect(place({ section: 'NOTES', clause: '5', part: {} }, 4, messages.en)).toBe('NOTES, item 5');
    expect(place(undefined, 3)).toBe('');
  });
});
