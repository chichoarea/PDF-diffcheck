import { describe, expect, it } from 'vitest';
import { DEFAULT_PARAMS } from '../params';
import { flowChanges } from './changes';
import { matchTokens } from './diff';
import { isCjk, partOf } from './runs';
import type { Stream } from './stream';
import { tokenize } from './tokens';
import { unitsOf, type FlowSide } from './units';

const params = DEFAULT_PARAMS.flow;
const never = { now: () => 0, deadline: Infinity };

/**
 * A text set as one line per `\n`, 6 pt a character, lines 14 pt apart; `¶`
 * marks a hard break. The lines are joined as a stream joins them: with a
 * space, or with nothing next to Japanese.
 */
function side(source: string): FlowSide {
  const stream: Stream = { text: '', runs: [], starts: [], lengths: [], breaks: [], joins: [], lineStarts: [] };
  source.split('\n').forEach((line, n) => {
    let text = line;
    const hard = text.startsWith('¶');
    if (hard) text = text.slice(1);
    if (stream.text !== '') {
      if (/\p{L}-$/u.test(stream.text) && /^\p{Ll}/u.test(text)) {
        // 「exam-」 / 「ple」: one word, the hyphen taken out.
        stream.text = stream.text.slice(0, -1);
        stream.lengths[stream.lengths.length - 1]!--;
        stream.joins.push(stream.text.length);
      } else if (!isCjk(stream.text.at(-1)) && !isCjk(text[0])) stream.text += ' ';
      stream.lineStarts.push(stream.text.length);
    }
    if (hard) stream.breaks.push(stream.text.length);
    stream.starts.push(stream.text.length);
    stream.lengths.push(text.length);
    stream.runs.push({
      page: Math.floor(n / 40),
      text,
      spaceBefore: false,
      spaceAfter: false,
      bbox: { x: 50, y: 100 + (n % 40) * 14, width: text.length * 6, height: 10 },
      angle: 0,
      size: 10,
    });
    stream.text += text;
  });
  const tokens = tokenize(stream, 'en');
  return { stream, tokens, units: unitsOf(stream, tokens) };
}

function changes(oldText: string, newText: string) {
  const older = side(oldText);
  const newer = side(newText);
  const { match } = matchTokens(older.tokens, newer.tokens, params.diff, never);
  return flowChanges(older, newer, match, params);
}
const brief = (oldText: string, newText: string) =>
  changes(oldText, newText).map(({ kind, oldValue, newValue, count }) => ({ kind, oldValue, newValue, count }));

describe('flowChanges', () => {
  it('reports nothing for two equal texts', () => {
    expect(changes('One. Two.', 'One. Two.')).toEqual([]);
  });

  it('reports a word that was replaced: what it was, and what it is', () => {
    expect(brief('Submit it within a week. Thanks.', 'Submit it within a month. Thanks.')).toEqual([
      { kind: 'changed', oldValue: 'week', newValue: 'month', count: 1 },
    ]);
  });

  it('shows a little of what follows a change in text without spaces', () => {
    expect(brief('契約締結の日から30日以内に提出する。', '契約締結の日から60日以内に提出する。')).toEqual([
      { kind: 'changed', oldValue: '30日以内', newValue: '60日以内', count: 1 },
    ]);
  });

  it('and not the first half of a word the dictionary does not know: 「浇筑」, 「钢筋」', () => {
    expect(brief('在两侧混凝土浇筑60天后浇筑。', '在两侧混凝土浇筑45天后浇筑。')).toEqual([
      { kind: 'changed', oldValue: '60天后', newValue: '45天后', count: 1 },
    ]);
    expect(brief('设置间距200附加钢筋,长度1000mm。', '设置间距150附加钢筋,长度1000mm。')).toEqual([
      { kind: 'changed', oldValue: '200附加', newValue: '150附加', count: 1 },
    ]);
    // One that it knows is taken whole; and so is an ending of one character.
    expect(brief('本工程为3级框架结构。', '本工程为2级框架结构。')).toEqual([{ kind: 'changed', oldValue: '3级框架', newValue: '2级框架', count: 1 }]);
    expect(brief('始めに(3)構造体強度補正値を求める。', '始めに(4)構造体強度補正値を求める。')).toEqual([
      { kind: 'changed', oldValue: '(3)構造体', newValue: '(4)構造体', count: 1 },
    ]);
  });

  // 「6 → 7」 in a list says nothing: it was the air in the concrete.
  it('shows the word a number counts, or the one it is the number of, in text with spaces too', () => {
    expect(brief('Provide 6 percent entrained air. End.', 'Provide 7 percent entrained air. End.')).toEqual([
      { kind: 'changed', oldValue: '6 percent', newValue: '7 percent', count: 1 },
    ]);
    expect(changes('ROOF DECK: 2 INCH DEEP, 20 GAGE, GALVANIZED.', 'ROOF DECK: 3 INCH DEEP, 18 GAGE, GALVANIZED.')[0]!.parts).toEqual([
      { oldValue: '2 INCH', newValue: '3 INCH' },
      { oldValue: '20 GAGE', newValue: '18 GAGE' },
    ]);
    expect(brief('SLAB 5 1/4 INCHES THICK.', 'SLAB 6 1/4 INCHES THICK.')).toMatchObject([{ oldValue: '5 1/4 INCHES', newValue: '6 1/4 INCHES' }]);
    expect(brief('limited to 150 per cent of the fees.', 'limited to 100 per cent of the fees.')).toMatchObject([
      { oldValue: '150 per cent', newValue: '100 per cent' },
    ]);
    expect(brief('As Table 8 shows, it is so.', 'As Table 7 shows, it is so.')).toMatchObject([{ oldValue: 'Table 8', newValue: 'Table 7' }]);
    expect(brief('It is shown in Fig. 3 and there.', 'It is shown in Fig. 4 and there.')).toMatchObject([{ oldValue: 'Fig. 3', newValue: 'Fig. 4' }]);
    expect(brief('Test it to JIS A 1115 first.', 'Test it to JIS A 5308 first.')).toMatchObject([{ oldValue: 'JIS A 1115', newValue: 'JIS A 5308' }]);
    // What comes after says nothing of it.
    expect(brief('It was in 2021 and later.', 'It was in 2024 and later.')).toMatchObject([{ oldValue: '2021', newValue: '2024' }]);
    expect(brief('4.5 The Supplier shall pay.', '4.4 The Supplier shall pay.')).toMatchObject([{ oldValue: '4.5', newValue: '4.4' }]);
  });

  it('writes a size, or bars and their spacing, as the one thing they are', () => {
    expect(brief('另加φ8@200附加钢筋,长度1600mm。', '另加φ10@150附加钢筋,长度1600mm。')).toEqual([
      { kind: 'changed', oldValue: 'φ8@200', newValue: 'φ10@150', count: 1 },
    ]);
    expect(brief('梁はH-300×150×6.5×9とする。', '梁はH-300×150×8×9とする。')).toEqual([
      { kind: 'changed', oldValue: 'H-300×150×6.5×9', newValue: 'H-300×150×8×9', count: 1 },
    ]);
    expect(brief('前年度にくらべ13.1%の減益となりました。', '前年度にくらべ19.1%の減益となりました。')).toEqual([
      { kind: 'changed', oldValue: '13.1%の減益', newValue: '19.1%の減益', count: 1 },
    ]);
    // With a space or without: the same size.
    expect(brief('板は100×50とする。', '板は100 × 50とする。')).toEqual([]);
  });

  it('shows the brackets around a number that changed', () => {
    expect(brief('See (4) above. End.', 'See (3) above. End.')).toEqual([
      { kind: 'changed', oldValue: '(4)', newValue: '(3)', count: 1 },
    ]);
  });

  it('makes one item of several changes in one sentence: the first, and how many', () => {
    expect(
      brief('The buyer shall pay within 30 days of the invoice. End.', 'The seller shall pay within 60 days of the invoice. End.'),
    ).toEqual([{ kind: 'changed', oldValue: 'buyer', newValue: 'seller', count: 2 }]);
  });

  it('lists every change of such a sentence, in the order of the text', () => {
    const [item] = changes(
      'The buyer shall pay within 30 days of the invoice. End.',
      'The seller shall pay within 60 days of the invoice. End.',
    );
    expect(item!.parts).toEqual([
      { oldValue: 'buyer', newValue: 'seller' },
      { oldValue: '30 days', newValue: '60 days' },
    ]);
    // Words that were only put in are shown with the word they stand before.
    const [gained] = changes('Submit the report in 30 days. End.', 'Submit the final report in 60 days. End.');
    expect(gained!.parts).toEqual([
      { oldValue: 'report', newValue: 'final report' },
      { oldValue: '30 days', newValue: '60 days' },
    ]);
    // Text without spaces: each with a little of what follows.
    const [japanese] = changes(
      '受注者は、契約締結の日から30日以内に計画書を2部提出する。',
      '受注者は、契約締結の日から60日以内に計画書を3部提出する。',
    );
    expect(japanese!.parts).toEqual([
      { oldValue: '30日以内', newValue: '60日以内' },
      { oldValue: '2部提出', newValue: '3部提出' },
    ]);
  });

  // 「パワー → 3要素に該当した場合はパワー ／ (…違反)と → と」 had to be worked out.
  it('writes what was put in or taken out on its own where it says enough by itself', () => {
    const [item] = changes(
      'パワーハラスメント(労働施策総合推進法第30条の2第1項違反)となる可能性も。',
      '3要素に該当した場合はパワーハラスメントとなる可能性も。',
    );
    expect(item!.parts).toEqual([
      { oldValue: null, newValue: '3要素に該当した場合は' },
      { oldValue: '(労働施策総合推進法第30条の2第1項違反)', newValue: null },
    ]);
  });

  it('takes a word in katakana along whole, where it takes the word after what was put in', () => {
    const [item] = changes('上司の行為はパワーハラスメントとなる可能性がある。', '上司の行為は重大なパワーハラスメントとなる恐れがある。');
    expect(item!.parts![0]).toEqual({ oldValue: 'パワーハラスメント', newValue: '重大なパワーハラスメント' });
  });

  it('lists nothing more for a sentence that changed in one place', () => {
    const [item] = changes('Submit it within 30 days. Thanks.', 'Submit it within 60 days. Thanks.');
    expect(item).not.toHaveProperty('parts');
  });

  it('makes two items of changes in two sentences', () => {
    expect(brief('Pay in 30 days. Ship in 5 days.', 'Pay in 60 days. Ship in 7 days.')).toEqual([
      { kind: 'changed', oldValue: '30 days', newValue: '60 days', count: 1 },
      { kind: 'changed', oldValue: '5 days', newValue: '7 days', count: 1 },
    ]);
  });

  it('reports words put into a sentence as added, and words taken out as removed', () => {
    expect(brief('Submit the report. End.', 'Submit the final report. End.')).toEqual([
      { kind: 'added', oldValue: null, newValue: 'final', count: 1 },
    ]);
    expect(brief('Submit the final report. End.', 'Submit the report. End.')).toEqual([
      { kind: 'removed', oldValue: 'final', newValue: null, count: 1 },
    ]);
  });

  it('gives both sides something to show when a sentence gained here and changed there', () => {
    expect(brief('Submit the report in 30 days. End.', 'Submit the final report in 60 days. End.')).toEqual([
      { kind: 'changed', oldValue: 'report', newValue: 'final report', count: 2 },
    ]);
  });

  describe('a change of a character or two', () => {
    // 「り」削除 says nothing; 「つや有り → つや有」 does.
    it('is shown with the words it stands right after', () => {
      expect(brief('塗装は、つや有り合成樹脂とする。', '塗装は、つや有合成樹脂とする。')).toEqual([
        { kind: 'changed', oldValue: 'つや有り', newValue: 'つや有', count: 1 },
      ]);
      expect(brief('材料は、特記による。', '材料等は、特記による。')).toEqual([
        { kind: 'changed', oldValue: '材料', newValue: '材料等', count: 1 },
      ]);
    });

    it('…or, at the start of its sentence, with those right after it', () => {
      expect(brief('一般事項\n¶塗膜防水層の保護\n¶終わり', '一般事項\n¶防水層の保護\n¶終わり')).toEqual([
        { kind: 'changed', oldValue: '塗膜防水層の', newValue: '防水層の', count: 1 },
      ]);
    });

    it('stands alone where nothing is written right against it', () => {
      expect(brief('This is a test. End.', 'This is test. End.')).toEqual([
        { kind: 'removed', oldValue: 'a', newValue: null, count: 1 },
      ]);
    });

    it('…and so is a word of one or two characters that became another', () => {
      expect(brief('一般事項\n¶混和材の種類\n¶終わり', '一般事項\n¶混和剤の種類\n¶終わり')).toEqual([
        { kind: 'changed', oldValue: '混和材', newValue: '混和剤', count: 1 },
      ]);
      // …without the particle before that word.
      expect(brief('所定の掘削深度になったときは、確認する。', '所定の掘削深さになったときは、確認する。')).toEqual([
        { kind: 'changed', oldValue: '掘削深度', newValue: '掘削深さ', count: 1 },
      ]);
    });

    it('…and so is the number of an item that lost it, or got one', () => {
      expect(brief('一般事項\n¶(1)防水層の下地は、乾燥させる。\n¶終わり', '一般事項\n¶防水層の下地は、乾燥させる。\n¶終わり')).toEqual([
        { kind: 'changed', oldValue: '(1)防水層の', newValue: '防水層の', count: 1 },
      ]);
      expect(brief('一般事項\n¶防水層の下地は、乾燥させる。\n¶終わり', '一般事項\n¶(1)防水層の下地は、乾燥させる。\n¶終わり')).toEqual([
        { kind: 'changed', oldValue: '防水層の', newValue: '(1)防水層の', count: 1 },
      ]);
    });

    it('…with the whole of a word in katakana, not the part a dictionary knows', () => {
      const [item] = brief('一般事項\n¶(1)ピグメントステインを塗る。\n¶終わり', '一般事項\n¶ピグメントステインを塗る。\n¶終わり');
      expect(item!.newValue).toMatch(/^ピグメントステイン/u);
    });

    // The dictionary has 「ブ」 and 「リーディング」.
    it('…also where that word comes before the change', () => {
      expect(brief('試験は、ブリーディング率及び膨張率とする。', '試験は、ブリーディング率および膨張率とする。')).toEqual([
        { kind: 'changed', oldValue: 'ブリーディング率及び', newValue: 'ブリーディング率および', count: 1 },
      ]);
    });

    it('…and with how many, where what is counted stands before the change', () => {
      expect(brief('判定は、3回の試験で行い、合否を決める。', '判定は、3回の試験により行い、合否を決める。')).toEqual([
        { kind: 'changed', oldValue: '3回の試験で', newValue: '3回の試験により', count: 1 },
      ]);
    });

    it('…and with the word before a word of one character, which says nothing either', () => {
      expect(brief('一般事項\n¶アスファルト系塗膜防水とする。\n¶終わり', '一般事項\n¶アスファルト系防水とする。\n¶終わり')).toEqual([
        { kind: 'changed', oldValue: 'アスファルト系塗膜', newValue: 'アスファルト系', count: 1 },
      ]);
    });

    // 「以下 → 以下、」 does not say than what.
    it('…and with the number before the word for a limit it stands against, however long', () => {
      expect(brief('段違いは、板厚の1/4以下かつ10mm以下とする。', '段違いは、板厚の1/4以下、かつ10mm以下とする。')).toEqual([
        { kind: 'changed', oldValue: '1/4以下', newValue: '1/4以下、', count: 1 },
      ]);
      expect(brief('長さは、1,200以上かつ2,400以下とする。', '長さは、1,200以上、かつ2,400以下とする。')).toEqual([
        { kind: 'changed', oldValue: '1,200以上', newValue: '1,200以上、', count: 1 },
      ]);
      expect(brief('重ねは、1節半以上かつ300mmとする。', '重ねは、1節半以上、かつ300mmとする。')).toEqual([
        { kind: 'changed', oldValue: '1節半以上', newValue: '1節半以上、', count: 1 },
      ]);
      // Any other number may be that of the clause, or of a standard.
      expect(brief('JIS A 5308附属書Aによる。', 'JIS A 5308附属書JAによる。')).toEqual([
        { kind: 'changed', oldValue: '附属書A', newValue: '附属書JA', count: 1 },
      ]);
    });

    it('…but not with the word before it where another thing begins there', () => {
      expect(brief('区分及び乾燥気体の種類は、特記による。', '区分及び封入気体の種類は、特記による。')).toEqual([
        { kind: 'changed', oldValue: '乾燥気体の', newValue: '封入気体の', count: 1 },
      ]);
    });

    it('…a number with what it counts, or else with what it is the number of', () => {
      expect(brief('試験は2回行う。', '試験は4回行う。')).toEqual([
        { kind: 'changed', oldValue: '2回行う', newValue: '4回行う', count: 1 },
      ]);
      expect(brief('数量は表2による。', '数量は表4による。')).toEqual([
        { kind: 'changed', oldValue: '数量は表2', newValue: '数量は表4', count: 1 },

      ]);
    });

    // A number at the end of a row of a table, and the name of the next row on
    // the line below: the name is not what the number counts.
    it('…what it counts on its own line only', () => {
      expect(brief('法人税等合計\n250,247\n非支配持分損益', '法人税等合計\n235,204\n非支配持分損益')).toEqual([
        { kind: 'changed', oldValue: '250,247', newValue: '235,204', count: 1 },
      ]);
      expect(brief('営業利益率\n- 1.1pt\n税引前利益', '営業利益率\n- 1.5pt\n税引前利益')).toEqual([
        { kind: 'changed', oldValue: '1.1pt', newValue: '1.5pt', count: 1 },
      ]);
      expect(brief('令和6年4月\n横浜市下水道河川局', '令和6年1月\n横浜市下水道河川局')).toEqual([
        { kind: 'changed', oldValue: '4月', newValue: '1月', count: 1 },
      ]);
    });

    it('is left as it is from three characters on', () => {
      expect(brief('受注者は、直ちに監督職員に報告する。', '受注者は、監督職員に報告する。')).toEqual([
        { kind: 'removed', oldValue: '直ちに', newValue: null, count: 1 },
      ]);
    });

    // 「の場合」追加 does not say of what; 「カーペット → カーペットの場合」 does.
    it('…unless it is an ending put on a word, which is shown with the word', () => {
      expect(brief('床はカーペット、特記による。', '床はカーペットの場合、特記による。')).toEqual([
        { kind: 'changed', oldValue: 'カーペット', newValue: 'カーペットの場合', count: 1 },
      ]);
      // At the start of a clause it is not an ending of anything.
      expect(brief('材料は、特記による。', '材料は、または特記による。')).toEqual([
        { kind: 'added', oldValue: null, newValue: 'または', count: 1 },
      ]);
    });
  });

  // 「カラー亜鉛 → 塗装亜鉛」 and 「鉄板 → 系めっき鋼板」 were taken for two things, neither of which made sense.
  it('writes a name of which only a word in the middle stayed as one that became another', () => {
    expect(brief('外装は、カラー亜鉛鉄板とする。', '外装は、塗装亜鉛系めっき鋼板とする。')).toEqual([
      { kind: 'changed', oldValue: 'カラー亜鉛鉄板', newValue: '塗装亜鉛系めっき鋼板', count: 1 },
    ]);
    expect(brief('本标准自202□年□□月□□日起实施。', '本标准自2026年2月9日起实施。')).toEqual([
      { kind: 'changed', oldValue: '202□年□□月□□日起', newValue: '2026年2月9日起', count: 1 },
    ]);
  });

  it('…but not two phrases, nor what is longer than a name', () => {
    // From 「の」 on it is another thing.
    expect(changes('季節商品等の自爆営業を止める。', '季節商品の買取を止める。')[0]!.parts).toEqual([
      { oldValue: '季節商品等', newValue: '季節商品' },
      { oldValue: '自爆営業を', newValue: '買取を' },
    ]);
    expect(changes('适用于土壤环境监测机构包括区域土壤环境和饮用水源地周边的监测。', '适用于区域的监测。')[0]!.count).toBe(2);
  });

  it('does not stop what follows a change in the middle of an ending', () => {
    expect(brief('掘削深さ30cmになったときは、確認する。', '掘削深さ60cmになったときは、確認する。')).toEqual([
      { kind: 'changed', oldValue: '30cmになったとき', newValue: '60cmになったとき', count: 1 },
    ]);
  });

  it('gives the sentence a change is in, as it reads in the file that has its words', () => {
    const [changed] = changes('Submit it within 30 days. Thanks.', 'Submit it within 60 days. Thanks.');
    expect(changed!.context).toBe('Submit it within 60 days.');
    const [removed] = changes('Submit it within 30 working days. Thanks.', 'Submit it within 30 days. Thanks.');
    expect(removed).toMatchObject({ kind: 'removed', oldValue: 'working', context: 'Submit it within 30 working days.' });
  });

  it('cuts a long sentence short around the change', () => {
    const words = (from: number, to: number) => Array.from({ length: to - from }, (_, n) => `w${from + n}`).join(' ');
    const [change] = changes(`${words(0, 60)} old ${words(60, 120)}. End.`, `${words(0, 60)} new ${words(60, 120)}. End.`);
    expect(change!.context).toMatch(/^…w\d+ .* new w60 .* w\d+…$/);
    expect([...change!.context!].length).toBeLessThan(160);
  });

  it('gives no sentence for an item of a list rewritten whole: the number it has says nothing more', () => {
    const [item] = changes(
      'Start here.\n¶(g) which fall within the scope of the old rules;\n¶(h) others.',
      'Start here.\n¶(g) on packages as defined in the new law;\n¶(h) others.',
    );
    expect(item).toMatchObject({ kind: 'changed', count: 1 });
    expect(item!.context).toBeUndefined();
    // Nor where the stop at its end is all that stayed.
    const [ended] = changes(
      'Start here.\n¶(g) Buyers may return goods freely.\n¶(h) others.',
      'Start here.\n¶(g) Sellers must refund every payment.\n¶(h) others.',
    );
    expect(ended).toMatchObject({ kind: 'changed', count: 1 });
    expect(ended!.context).toBeUndefined();
    // A change within the item still has it, number and all.
    const [within] = changes('Start here.\n¶(g) Submit it within 30 days.\n¶(h) others.', 'Start here.\n¶(g) Submit it within 60 days.\n¶(h) others.');
    expect(within!.context).toBe('(g) Submit it within 60 days.');
  });

  it('gives no sentence for what is a whole sentence, nor for text that moved', () => {
    expect(changes('One. Two.', 'One. Three is new. Two.')[0]!.context).toBeUndefined();
    const moved = changes(
      'Alpha beta gamma delta epsilon zeta. One. Two. Three.',
      'One. Two. Three. Alpha beta gamma delta epsilon zeta.',
    );
    expect(moved.find((item) => item.kind === 'moved')?.context).toBeUndefined();
  });

  it('reports nothing where only the spaces within the words differ', () => {
    // Letters set wide apart come out of a PDF with spaces between them.
    expect(changes('塗装は、JASS18による。 Si含有量は100角とする。', '塗装は、JASS 18による。 S i含有量は1 0 0角とする。')).toEqual([]);
  });

  it('…also in a word broken at the end of a line, read with its hyphen or without', () => {
    // 「non-」 / 「prefabricated」 in one; in the other 「non-prefab」 / 「ricated」,
    // the hyphen at the break not in the text.
    expect(changes('It means non-\nprefabricated goods. End.', 'It means non-prefab\nricated goods. End.')).toEqual([]);
  });

  describe('items of a list that were numbered anew', () => {
    const list = (...items: string[]) => ['Start here.', ...items].join('\n¶');
    const one = 'Alpha comes first.';
    const two = 'Bravo walks on the second path.';
    const three = 'Charlie sings a quiet song.';
    const four = 'Delta runs along the river.';
    const five = 'Echo flies over mountains.';
    const older = list(`(1)${one}`, `(2)${two}`, `(3)${three}`, `(4)${four}`, `(5)${five}`);

    it('are one item: from which number to which, and how many', () => {
      const items = changes(older, list(`(1)${one}`, `(2)${three}`, `(3)${four}`, `(4)${five}`));
      const numbered = items.filter((item) => item.renumbered);
      expect(numbered).toHaveLength(1);
      expect(numbered[0]).toMatchObject({
        kind: 'changed',
        oldValue: '(3)–(5)',
        newValue: '(2)–(4)',
        count: 3,
        parts: [
          { oldValue: '(3)', newValue: '(2)' },
          { oldValue: '(4)', newValue: '(3)' },
          { oldValue: '(5)', newValue: '(4)' },
        ],
      });
      // Every number is marked, on both sides.
      expect(numbered[0]!.oldSpans).toHaveLength(3);
      expect(numbered[0]!.newSpans).toHaveLength(3);
      // What is left is the item that was taken out, with its own number.
      expect(items.filter((item) => !item.renumbered).map(({ kind, oldValue }) => ({ kind, oldValue }))).toEqual([
        { kind: 'removed', oldValue: `(2)${two}` },
      ]);
    });

    it('…also where an item was put in', () => {
      const items = changes(list(`(1)${one}`, `(2)${three}`, `(3)${four}`), list(`(1)${one}`, `(2)${two}`, `(3)${three}`, `(4)${four}`));
      expect(items.map(({ kind, oldValue, newValue, renumbered }) => ({ kind, oldValue, newValue, renumbered }))).toEqual([
        { kind: 'added', oldValue: null, newValue: `(2)${two}`, renumbered: undefined },
        { kind: 'changed', oldValue: '(2)–(3)', newValue: '(3)–(4)', renumbered: true },
      ]);
    });

    it('leave what else changed in such an item to be reported on its own', () => {
      const items = changes(older, list(`(1)${one}`, `(2)${three}`, `(3)${four.replace('runs', 'ran')}`, `(4)${five}`));
      expect(items.filter((item) => item.renumbered)).toHaveLength(1);
      expect(items.filter((item) => !item.renumbered).map(({ kind, oldValue, newValue }) => ({ kind, oldValue, newValue }))).toContainEqual({
        kind: 'changed',
        oldValue: 'runs',
        newValue: 'ran',
      });
    });

    it('are told apart by the kind of number', () => {
      const kana = changes(
        list(`(ア)${one}`, `(イ)${two}`, `(ウ)${three}`, `(エ)${four}`),
        list(`(ア)${one}`, `(イ)${three}`, `(ウ)${four}`),
      );
      expect(kana.find((item) => item.renumbered)).toMatchObject({ oldValue: '(ウ)–(エ)', newValue: '(イ)–(ウ)', count: 2 });
      const dotted = changes(list(`1.${one}`, `2.${two}`, `3.${three}`, `4.${four}`), list(`1.${one}`, `2.${three}`, `3.${four}`));
      expect(dotted.find((item) => item.renumbered)).toMatchObject({ oldValue: '3.–4.', newValue: '2.–3.', count: 2 });
      const circled = changes(list(`①${one}`, `②${two}`, `③${three}`, `④${four}`), list(`①${one}`, `②${three}`, `③${four}`));
      expect(circled.find((item) => item.renumbered)).toMatchObject({ oldValue: '③–④', newValue: '②–③', count: 2 });
    });

    describe('the clauses of a contract: 「9.4」', () => {
      const clauses = (...items: string[]) => ['Start here.', ...items].join('\n¶');
      const before = clauses(`9.1 ${one}`, `9.2 ${two}`, `9.3 ${three}`, `9.4 ${four}`, `9.5 ${five}`);

      it('are numbered anew in the same way, where one was taken out', () => {
        const items = changes(before, clauses(`9.1 ${one}`, `9.2 ${three}`, `9.3 ${four}`, `9.4 ${five}`));
        expect(items.map(({ kind, oldValue, newValue, renumbered, count }) => ({ kind, oldValue, newValue, renumbered, count }))).toEqual([
          { kind: 'removed', oldValue: `9.2 ${two}`, newValue: null, renumbered: undefined, count: 1 },
          { kind: 'changed', oldValue: '9.3–9.5', newValue: '9.2–9.4', renumbered: true, count: 3 },
        ]);
      });

      it('…and where one was put in, with what else changed in them on its own', () => {
        const old = clauses('4.3 The Supplier is liable for its staff.', '4.4 The Supplier gives the Customer a list of the staff every quarter.', '4.5 The Supplier leaves the site clean.');
        const now = clauses(
          '4.3 The Contractor is liable for its staff.',
          '4.4 The Contractor checks each member of the staff before the first visit.',
          '4.5 The Contractor gives the Customer a list of the staff every quarter.',
          '4.6 The Contractor leaves the site clean.',
        );
        expect(changes(old, now).map(({ kind, oldValue, newValue }) => ({ kind, oldValue, newValue }))).toEqual([
          { kind: 'changed', oldValue: 'Supplier', newValue: 'Contractor' },
          { kind: 'added', oldValue: null, newValue: '4.4 The Contractor checks each member of the staff before the first visit.' },
          { kind: 'changed', oldValue: '4.4–4.5', newValue: '4.5–4.6' },
          { kind: 'changed', oldValue: 'Supplier', newValue: 'Contractor' },
          { kind: 'changed', oldValue: 'Supplier', newValue: 'Contractor' },
        ]);
      });

      it('…also those of a chapter that has another number now', () => {
        const items = changes(
          clauses(`5.1 ${one}`, `5.2 ${two}`, `6.1 ${three}`),
          clauses('5.1 Foxtrot is new here.', `6.1 ${one}`, `6.2 ${two}`, `7.1 ${three}`),
        );
        expect(items.map(({ kind, oldValue, newValue }) => ({ kind, oldValue, newValue }))).toEqual([
          { kind: 'added', oldValue: null, newValue: '5.1 Foxtrot is new here.' },
          { kind: 'changed', oldValue: '5.1–6.1', newValue: '6.1–7.1' },
        ]);
      });

      it('…but the range is not told over one that became another, or was taken out', () => {
        // 5.2 is now 6.3 and there is no 5.3 any more: 「5.1–5.4 → 6.1–6.4」 would say otherwise.
        const items = changes(
          clauses(`5.1 ${one}`, `5.2 ${two}`, `5.3 ${three}`, `5.4 ${four}`),
          clauses(`6.1 ${one}`, '6.2 Foxtrot is new here.', `6.3 ${two}`, `6.4 ${four}`),
        );
        expect(items.map(({ kind, oldValue, newValue }) => ({ kind, oldValue, newValue }))).toEqual([
          { kind: 'changed', oldValue: '5.1', newValue: '6.1' },
          { kind: 'added', oldValue: null, newValue: '6.2 Foxtrot is new here.' },
          { kind: 'changed', oldValue: '5.2', newValue: '6.3' },
          { kind: 'removed', oldValue: `5.3 ${three}`, newValue: null },
          { kind: 'changed', oldValue: '5.4', newValue: '6.4' },
        ]);
      });

      it('…and goes on over one where more than the number changed', () => {
        const items = changes(
          clauses(`5.1 ${one}`, '5.2 The Supplier leaves the site clean.', `5.3 ${three}`),
          clauses(`6.1 ${one}`, '6.2 The Contractor leaves the site clean.', `6.3 ${three}`),
        );
        expect(items.map(({ kind, oldValue, newValue }) => ({ kind, oldValue, newValue }))).toEqual([
          { kind: 'changed', oldValue: '5.1–5.3', newValue: '6.1–6.3' },
          { kind: 'changed', oldValue: 'Supplier', newValue: 'Contractor' },
        ]);
      });

      it('…but not those of two chapters that each lost one', () => {
        const items = changes(
          clauses(`1.1 ${one}`, `1.2 ${two}`, `1.3 ${three}`, `2.1 ${four}`, `2.2 ${five}`),
          clauses(`1.1 ${two}`, `1.2 ${three}`, `2.1 ${five}`),
        );
        const numbered = items.filter((item) => item.renumbered);
        expect(numbered.map(({ oldValue, newValue }) => [oldValue, newValue])).toEqual([['1.2–1.3', '1.1–1.2']]);
        expect(items.find(({ oldValue }) => oldValue === '2.2')).toMatchObject({ kind: 'changed', newValue: '2.1' });
      });

      it('are told apart from amounts: a change of one of those is told by itself', () => {
        const items = changes('It weighs\n¶2.5 kg in all.\n¶3.5 m long.', 'It weighs\n¶2.6 kg in all.\n¶3.6 m long.');
        expect(items.map(({ oldValue, newValue, renumbered }) => ({ oldValue, newValue, renumbered }))).toEqual([
          { oldValue: '2.5 kg', newValue: '2.6 kg', renumbered: undefined },
          { oldValue: '3.5 m', newValue: '3.6 m', renumbered: undefined },
        ]);
      });
    });

    it('are not made of one number that changed, nor of numbers within the text', () => {
      const single = changes(list(`(1)${one}`, `(2)${two}`, `(3)${three}`), list(`(1)${one}`, `(2)${three}`));
      expect(single.some((item) => item.renumbered)).toBe(false);
      const refs = changes('See (4) and (5) above. End.', 'See (3) and (4) above. End.');
      expect(refs.some((item) => item.renumbered)).toBe(false);
    });
  });

  it('gives the whole sentence where it changed in three places or more', () => {
    const [item, ...rest] = changes(
      'Start. The buyer shall pay within 30 days of the invoice date. End.',
      'Start. The seller shall pay within 60 days of the statement date. End.',
    );
    expect(rest).toEqual([]);
    expect(item).toMatchObject({
      kind: 'changed',
      sentence: true,
      oldValue: 'The buyer shall pay within 30 days of the invoice date.',
      newValue: 'The seller shall pay within 60 days of the statement date.',
      count: 3,
      parts: [
        { oldValue: 'buyer', newValue: 'seller' },
        { oldValue: '30 days', newValue: '60 days' },
        { oldValue: 'invoice', newValue: 'statement' },
      ],
    });
    // The marks stay on the words that changed.
    expect(item!.oldSpans).toHaveLength(3);
  });

  it('reports a whole sentence that was put in, as a whole', () => {
    expect(brief('First one here. Third one here.', 'First one here. Second one here. Third one here.')).toEqual([
      { kind: 'added', oldValue: null, newValue: 'Second one here.', count: 1 },
    ]);
  });

  it('…also where the sentences around it end the same way', () => {
    // A diff by words alone would report "here. Second one" as put in.
    expect(brief('It is here. It was there.', 'It is here. It will be here. It was there.')).toEqual([
      { kind: 'added', oldValue: null, newValue: 'It will be here.', count: 1 },
    ]);
  });

  describe('a whole sentence next to one that changed', () => {
    const list = 'shall give the Customer a list of the staff every quarter.';
    const check = 'The Contractor shall check each member of the staff before the first visit to a site.';

    // By words alone, 「The」 is the first word of the sentence put in, and
    // 「Supplier」 became 「Contractor shall check … site. The Contractor」.
    it('is put in, though it begins the same way', () => {
      expect(brief(`Start here. The Supplier ${list} End.`, `Start here. ${check} The Contractor ${list} End.`)).toEqual([
        { kind: 'added', oldValue: null, newValue: check, count: 1 },
        { kind: 'changed', oldValue: 'Supplier', newValue: 'Contractor', count: 1 },
      ]);
    });

    it('…or is taken out', () => {
      expect(brief(`Start here. ${check} The Contractor ${list} End.`, `Start here. The Supplier ${list} End.`)).toEqual([
        { kind: 'removed', oldValue: check, newValue: null, count: 1 },
        { kind: 'changed', oldValue: 'Contractor', newValue: 'Supplier', count: 1 },
      ]);
    });

    it('…also after it, where the two end the same way', () => {
      expect(
        brief(
          'Start here. The Supplier keeps a list of the staff on the site. End.',
          'Start here. The Contractor keeps a list of the staff on the site. The Contractor checks every one of them before the first visit to the site. End.',
        ),
      ).toEqual([
        { kind: 'changed', oldValue: 'Supplier', newValue: 'Contractor', count: 1 },
        { kind: 'added', oldValue: null, newValue: 'The Contractor checks every one of them before the first visit to the site.', count: 1 },
      ]);
    });

    it('is not of one piece with a change at the beginning of the next, nor at the end of the one before', () => {
      expect(
        brief(
          'Start here. Suppliers shall give a list of the staff. End.',
          'Start here. Nobody else may go in without a pass. Contractors shall give a list of the staff. End.',
        ),
      ).toEqual([
        { kind: 'added', oldValue: null, newValue: 'Nobody else may go in without a pass.', count: 1 },
        { kind: 'changed', oldValue: 'Suppliers', newValue: 'Contractors', count: 1 },
      ]);
      // Headings and cells have no full stop to keep them apart.
      expect(brief('Pump type A\n¶Two pieces', 'Pump type B\n¶Spare parts on stock\n¶Three pieces')).toEqual([
        { kind: 'changed', oldValue: 'A', newValue: 'B', count: 1 },
        { kind: 'added', oldValue: null, newValue: 'Spare parts on stock', count: 1 },
        { kind: 'changed', oldValue: 'Two', newValue: 'Three', count: 1 },
      ]);
    });

    it('is told apart from a sentence that was made two of, which is one item', () => {
      const items = changes(
        'Start here. The seller packs the goods in wooden boxes and the buyer pays for the transport to the port. End.',
        'Start here. The seller packs the goods in wooden boxes. The buyer pays for the transport to the port. End.',
      );
      expect(items).toHaveLength(1);
      expect(items[0]).toMatchObject({ kind: 'changed', oldValue: 'and the', newValue: '. The' });
    });

    it('is found in Japanese as well', () => {
      expect(
        brief(
          '¶受注者は、毎月、作業員の名簿を発注者に提出する。\n¶以上',
          '¶請負者は、現場に入る前に、作業員の資格を確認する。\n¶請負者は、毎月、作業員の名簿を発注者に提出する。\n¶以上',
        ),
      ).toEqual([
        { kind: 'added', oldValue: null, newValue: '請負者は、現場に入る前に、作業員の資格を確認する。', count: 1 },
        { kind: 'changed', oldValue: '受注者は', newValue: '請負者は', count: 1 },
      ]);
    });
  });

  it('reports sentences put in one after another as one item', () => {
    expect(brief('Start. End.', 'Start. A new one. And another one. End.')).toEqual([
      { kind: 'added', oldValue: null, newValue: 'A new one. And another one.', count: 1 },
    ]);
  });

  it('reports a sentence written anew in its place as changed', () => {
    expect(brief('Start. Cats sleep often. End.', 'Start. Dogs bark loudly. End.')).toEqual([
      { kind: 'changed', oldValue: 'Cats sleep often', newValue: 'Dogs bark loudly', count: 1 },
    ]);
  });

  // Two sentences that share a few small words only (「the」「of」) are not one
  // sentence changed in a dozen places: the one was put in place of the other.
  it('reports a sentence put in place of an unrelated one as one change, not as changed in many places', () => {
    expect(
      brief(
        'Start. The seller shall deliver the goods to the port of the buyer within ten days. End.',
        'Start. Payment of the invoice is due at the end of each month by bank transfer. End.',
      ),
    ).toEqual([
      {
        kind: 'changed',
        oldValue: 'The seller shall deliver the goods to the port of the buyer within ten days.',
        newValue: 'Payment of the invoice is due at the end of each month by bank transfer.',
        count: 1,
      },
    ]);
  });

  it('…and finds such a sentence where it went, when it was moved and another put in its place', () => {
    const moving = 'The seller shall deliver the goods to the port of the buyer within ten days.';
    const stays = 'Other terms stay as agreed by both parties. Disputes go to the court of the seat. Notices are made in writing.';
    expect(
      brief(
        `Start. ${moving} ${stays} End.`,
        `Start. Payment of the invoice is due at the end of each month by bank transfer. ${stays} ${moving} End.`,
      ),
    ).toEqual([
      {
        kind: 'added',
        oldValue: null,
        newValue: 'Payment of the invoice is due at the end of each month by bank transfer.',
        count: 1,
      },
      { kind: 'moved', oldValue: moving, newValue: moving, count: 1 },
    ]);
  });

  it('keeps headings and cells apart although they have no full stop', () => {
    expect(brief('Name\n¶Bolt M8\n¶Nut M8\n¶End', 'Name\n¶Bolt M10\n¶Nut M10\n¶End')).toEqual([
      { kind: 'changed', oldValue: 'M8', newValue: 'M10', count: 1 },
      { kind: 'changed', oldValue: 'M8', newValue: 'M10', count: 1 },
    ]);
  });

  describe('text that moved', () => {
    // Of two stretches that changed places, the shorter is the one that moved.
    const moving = 'This paragraph is the one that moves away from where it was before.';
    const staying = 'A much longer part in the middle stays where it is in both versions of the text.';
    const older = `Start here. ${moving} ${staying} The end is near.`;
    const newer = `Start here. ${staying} ${moving} The end is near.`;

    it('is one item, with where it was and where it is', () => {
      const [item, ...rest] = changes(older, newer);
      expect(rest).toEqual([]);
      expect(item).toMatchObject({ kind: 'moved', oldValue: moving, newValue: moving, count: 1 });
      const at = (text: string) => partOf(side(text).stream.runs[0]!, text.indexOf(moving), text.indexOf(moving) + moving.length);
      expect(item!.oldSpans).toEqual([{ page: 0, box: at(older) }]);
      expect(item!.newSpans).toEqual([{ page: 0, box: at(newer) }]);
    });

    it('is still one item if a little of it changed on the way, with what changed', () => {
      const changed = moving.replace('moves away', 'moved away');
      const [item, ...rest] = changes(older, newer.replace(moving, changed));
      expect(rest).toEqual([]);
      expect(item).toMatchObject({
        kind: 'moved',
        oldValue: moving,
        newValue: changed,
        count: 1,
        parts: [{ oldValue: 'moves', newValue: 'moved' }],
      });
    });

    describe('says where each of the changes in it is, on both sides', () => {
      const at = (text: string, words: string, from = 0) => {
        const start = text.indexOf(words, from);
        return partOf(side(text).stream.runs[0]!, start, start + words.length);
      };
      const partOfMove = (was: string, is: string) => {
        const now = newer.replace(moving, moving.replace(was, is));
        const moved = changes(older, now).filter((item) => item.kind === 'moved');
        expect(moved).toHaveLength(1);
        expect(moved[0]!.parts).toHaveLength(1);
        return { part: moved[0]!.parts![0]!, now };
      };

      it('words for others', () => {
        const { part, now } = partOfMove('moves away', 'moved away');
        expect(part.oldSpans).toEqual([{ page: 0, box: at(older, 'moves') }]);
        expect(part.newSpans).toEqual([{ page: 0, box: at(now, 'moved') }]);
      });

      it('words put in: on the old side, the place after the word before it', () => {
        const { part, now } = partOfMove('moves away', 'moves (as tested) away');
        expect(part).toMatchObject({ oldValue: null, newValue: '(as tested)' });
        expect(part.newSpans).toEqual([{ page: 0, box: at(now, '(as tested)') }]);
        const before = at(older, 'moves');
        expect(part.oldSpans).toHaveLength(1);
        expect(part.oldSpans![0]!.box.width).toBe(0);
        expect(part.oldSpans![0]!.box.x).toBeCloseTo(before.x + before.width);
      });

      it('words taken out: on the new side, the place after the word before it', () => {
        const had = older.replace(moving, moving.replace('moves away', 'moves (as tested) away'));
        const [moved] = changes(had, newer).filter((item) => item.kind === 'moved');
        const [part, ...others] = moved!.parts!;
        expect(others).toEqual([]);
        expect(part).toMatchObject({ oldValue: '(as tested)', newValue: null });
        expect(part!.oldSpans).toEqual([{ page: 0, box: at(had, '(as tested)') }]);
        const before = at(newer, 'moves');
        expect(part!.newSpans).toHaveLength(1);
        expect(part!.newSpans![0]!.box.width).toBe(0);
        expect(part!.newSpans![0]!.box.x).toBeCloseTo(before.x + before.width);
      });

      it('…but before its first word where they were the first, not after the text it stands behind now', () => {
        const longer = `(as tested) ${moving}`;
        const start = (text: string) => ({ page: 0, box: { ...at(text, moving), width: 0 } });
        const partsOf = (was: string, is: string) => changes(was, is).find((item) => item.kind === 'moved')!.parts!;
        const [gone, ...rest] = partsOf(older.replace(moving, longer), newer);
        expect(rest).toEqual([]);
        expect(gone).toMatchObject({ oldValue: '(as tested)', newValue: null, newSpans: [start(newer)] });
        const [come] = partsOf(older, newer.replace(moving, longer));
        expect(come).toMatchObject({ oldValue: null, newValue: '(as tested)', oldSpans: [start(older)] });
      });
    });

    // A footnote set on another page in the other edition: short, but its
    // words stand nowhere else in either file.
    describe('that is short', () => {
      const note = 'OJ L 133, 22.5.2008, p. 66.';
      const first = 'The first article says what it says about the goods and the trader.';
      const second = 'The second article carries on about the rights of the consumer there.';

      it('is a move where its words stand only there in each file', () => {
        const items = brief([first, `¶(1) ${note}`, `¶${second}`].join('\n'), [first, `¶${second}`, `¶(1) ${note}`].join('\n'));
        expect(items).toEqual([{ kind: 'moved', oldValue: `(1) ${note}`, newValue: `(1) ${note}`, count: 1 }]);
      });

      it('…its number in the list not counted, which may be another now', () => {
        const items = brief([first, `¶(2) ${note}`, `¶${second}`].join('\n'), [first, `¶${second}`, `¶(1) ${note}`].join('\n'));
        expect(items).toMatchObject([{ kind: 'moved', newValue: `(1) ${note}` }]);
      });

      it('is taken out and put in where the same words stand elsewhere too: they may be alike by chance', () => {
        const items = brief(
          [first, `¶(1) ${note}`, `¶${second}`, `¶(4) ${note}`].join('\n'),
          [first, `¶${second}`, `¶(4) ${note}`, `¶(1) ${note}`].join('\n'),
        );
        expect(items.map((item) => item.kind)).not.toContain('moved');
      });
    });

    // An item of a list that moves gets another number: it is the same item still.
    describe('that is an item of a list', () => {
      const list = (...items: string[]) => ['Start here.', ...items].join('\n¶');
      const alpha = 'Alpha comes first of all of them.';
      const bravo = 'Bravo walks on the second path there.';
      const panel = 'The panel carries five times its own weight on every runner.';
      const delta = 'Delta runs along the river bank.';

      it('is a move though its number is another now, and the number is not what changed', () => {
        const items = changes(
          list(`(ア)${alpha}`, `(イ)${panel}`, `(ウ)${bravo}`, `(エ)${delta}`),
          list(`(ア)${alpha}`, `(イ)${bravo}`, `(ウ)${delta}`, `(エ)${panel}`),
        );
        const moved = items.filter((item) => item.kind === 'moved');
        expect(moved).toHaveLength(1);
        expect(moved[0]).toMatchObject({ oldValue: `(イ)${panel}`, newValue: `(エ)${panel}` });
        expect(moved[0]!.parts).toBeUndefined();
        // Nothing of it is reported as taken out or put in.
        expect(items.filter((item) => item.kind === 'added' || item.kind === 'removed')).toEqual([]);
      });

      it('…also where a little of it changed on the way', () => {
        const longer = panel.replace('on every runner', '(as tested) on every runner');
        const items = changes(
          list(`(ア)${alpha}`, `(イ)${panel}`, `(ウ)${bravo}`, `(エ)${delta}`),
          list(`(ア)${alpha}`, `(イ)${bravo}`, `(ウ)${delta}`, `(エ)${longer}`),
        );
        const moved = items.filter((item) => item.kind === 'moved');
        expect(moved).toHaveLength(1);
        // What was put in is written as in any sentence: on its own, as it says enough…
        expect(moved[0]!.parts).toMatchObject([{ oldValue: null, newValue: '(as tested)' }]);
        // …or with the word it stands before, if it is a word or two.
        const tested = changes(
          list(`(ア)${alpha}`, `(イ)${panel}`, `(ウ)${bravo}`, `(エ)${delta}`),
          list(`(ア)${alpha}`, `(イ)${bravo}`, `(ウ)${delta}`, `(エ)${panel.replace('on every runner', 'tested on every runner')}`),
        ).filter((item) => item.kind === 'moved');
        expect(tested[0]!.parts).toMatchObject([{ oldValue: 'on', newValue: 'tested on' }]);
      });
    });

    it('goes together with the sentence after it that moved along unchanged', () => {
      const two = `${moving} And this one moves along.`;
      const items = changes(`Start here. ${two} ${staying} End.`, `Start here. ${staying} ${two.replace('moves away', 'moved away')} End.`);
      expect(items).toHaveLength(1);
      expect(items).toMatchObject([
        { kind: 'moved', parts: [{ oldValue: 'moves', newValue: 'moved' }] },
      ]);
    });

    it('is taken out and put in if much of it changed', () => {
      const other = 'This sentence is another one that came in.';
      const kinds = brief(older, newer.replace(moving, other)).map((item) => item.kind);
      expect(kinds).not.toContain('moved');
    });

    it('…also where much is the same, but only the dots of a list of contents', () => {
      const line = (title: string, page: string) => `¶${title}${'.'.repeat(80)}${page}`;
      const stays = [line('1 Scope of the rules', '1'), line('2 Words that are used here', '2')];
      const items = brief(['Contents', ...stays, line('9 Results and what is asked of them', '11')].join('\n'), ['Contents', line('3 Gathering of data and maps', '2'), ...stays].join('\n'));
      expect(items.map((item) => item.kind)).toEqual(['added', 'removed']);
    });

    it('is taken out and put in if it changed and is only a few words', () => {
      const few = 'It moves away now.';
      const kinds = brief(`Start here. ${few} ${staying} End.`, `Start here. ${staying} It moved away now. End.`).map((item) => item.kind);
      expect(kinds).not.toContain('moved');
    });

    it('is taken out and put in if it is only a few words', () => {
      expect(brief(`Start here. Yes. ${staying} End.`, `Start here. ${staying} Yes. End.`)).toEqual([
        { kind: 'removed', oldValue: 'Yes.', newValue: null, count: 1 },
        { kind: 'added', oldValue: null, newValue: 'Yes.', count: 1 },
      ]);
    });

    it('is taken out and put in if it is short, however many words it has', () => {
      // A cell of a table, a caption: such text turns up twice by chance.
      const cell = 'フライアッシュセメントA種';
      const kinds = brief(`Start here. ${cell}\n¶${staying} End.`, `Start here. ${staying}\n¶${cell}\n¶End.`).map((item) => item.kind);
      expect(kinds).toEqual(['removed', 'added']);
    });

    it('moves several sentences as one', () => {
      const two = 'This is the first one that moves. And this one moves along.';
      const items = brief(`Start here. ${two} ${staying} End.`, `Start here. ${staying} ${two} End.`);
      expect(items).toEqual([{ kind: 'moved', oldValue: two, newValue: two, count: 1 }]);
    });

    // A sentence cut by a figure, its first half set on the other side of the
    // figure in the other edition: part of a sentence, the same letter for letter.
    describe('that is part of a sentence', () => {
      const piece = 'We begin with ROBERTA and apply DAPT then';
      const figure = '¶Figure 2: The results of the second run of all.';
      const rest = '¶train it on the task at hand. The end is near.';
      /** Lines that stay where they are, to fill pages with: 40 lines a page. */
      const filler = (count: number, from = 0) =>
        Array.from({ length: count }, (_, n) => `¶Line ${from + n} of the text stays where it is.`);

      it('is a move, from the page before to the page after', () => {
        // The piece ends the first page in the old file, and begins the second in the new.
        const older = [...filler(39), piece, figure, rest].join('\n');
        const newer = [...filler(39), figure, piece, rest.slice(1)].join('\n');
        const items = changes(older, newer);
        expect(items.map(({ kind, oldValue, newValue, count }) => ({ kind, oldValue, newValue, count }))).toEqual([
          { kind: 'moved', oldValue: piece, newValue: piece, count: 1 },
        ]);
        expect(items[0]!.oldSpans.map((span) => span.page)).toEqual([0]);
        expect(items[0]!.newSpans.map((span) => span.page)).toEqual([1]);
      });

      // The words it goes on with stand in it as well, and one or two of it in
      // a line that was put in between.
      it('…and what is left of the sentence stays where it is', () => {
        const start = 'We read the question and the document in one go, first as they are, then with the';
        const between = [figure, ...filler(6, 100)];
        const older = [...filler(30), ...between, `¶${start}`, 'question first. The end is near.'].join('\n');
        const newer = [...filler(30), `¶${start}`, ...between, '¶Stories (Trinh and Le, 2018)', '¶question first. The end is near.'].join('\n');
        expect(brief(older, newer)).toEqual([
          { kind: 'moved', oldValue: start, newValue: start, count: 1 },
          { kind: 'added', oldValue: null, newValue: 'Stories (Trinh and Le, 2018)', count: 1 },
        ]);
      });

      it('is taken out and put in where it is pages away', () => {
        // Part of a sentence in the new file, three pages on from where it was.
        const older = [piece, figure, rest, ...filler(130), '¶The last line stays.'].join('\n');
        const newer = [figure, rest, ...filler(130), `¶${piece}`, 'The last line stays.'].join('\n');
        const kinds = brief(older, newer).map((item) => item.kind);
        expect(kinds).not.toContain('moved');
        expect(kinds).toContain('removed');
        expect(kinds).toContain('added');
      });

      it('is taken out and put in if it is short', () => {
        const short = 'We begin with it then';
        const kinds = brief([short, figure, rest].join('\n'), [figure, short, rest.slice(1)].join('\n')).map((item) => item.kind);
        expect(kinds).not.toContain('moved');
      });

      it('is taken out and put in if it is not the same letter for letter', () => {
        const other = piece.replace('then', 'and then');
        const kinds = brief([piece, figure, rest].join('\n'), [figure, other, rest.slice(1)].join('\n')).map((item) => item.kind);
        expect(kinds).not.toContain('moved');
      });
    });
  });

  describe('where an item is', () => {
    it('marks the words that changed, on each side', () => {
      const text = 'Submit it within 30 days.';
      const [item] = changes(text, 'Submit it within 60 days.');
      // As it is written in the list: 「30 days → 60 days」.
      expect(item!.oldSpans).toEqual([{ page: 0, box: partOf(side(text).stream.runs[0]!, 17, 24) }]);
      expect(item!.newSpans).toEqual(item!.oldSpans);
    });

    it('marks the words an item is written with, where that is more than what changed', () => {
      // 「防虫処理 → 防虫処理等」 is what the list says: that is what is marked on each side,
      // not 「等」 alone with nothing against it.
      const older = '一般事項\n¶木材の防虫処理は、特記による。\n¶終わり';
      const newer = '一般事項\n¶木材の防虫処理等は、特記による。\n¶終わり';
      const [item] = changes(older, newer);
      expect(item).toMatchObject({ oldValue: '防虫処理', newValue: '防虫処理等' });
      const line = (text: string) => side(text).stream.runs[1]!;
      expect(item!.oldSpans).toEqual([{ page: 0, box: partOf(line(older), 3, 7) }]);
      expect(item!.newSpans).toEqual([{ page: 0, box: partOf(line(newer), 3, 8) }]);
    });

    it('marks every line a change runs over', () => {
      const [item] = changes('Start.\nEnd.', 'Start.\nA new sentence that\nruns over two lines.\nEnd.');
      expect(item!.newSpans.map((span) => span.box.y)).toEqual([114, 128]);
    });

    it('gives the side that has nothing of it the place where it would stand', () => {
      const text = 'First one here. Third one here.';
      const [item] = changes(text, 'First one here. Second one here. Third one here.');
      // After "First one here.": 15 characters.
      const before = partOf(side(text).stream.runs[0]!, 14, 15);
      expect(item!.oldSpans).toHaveLength(1);
      expect(item!.oldSpans[0]).toMatchObject({ page: 0, box: { y: 100, width: 0, height: 10 } });
      expect(item!.oldSpans[0]!.box.x).toBeCloseTo(before.x + before.width, 6);
    });

    it('lists the items in the order of the new text, with what was removed where it was', () => {
      const items = brief('One. Removed one. Two is 2. Three.', 'One. Two is 3. Three. Added one.');
      expect(items.map((item) => item.kind)).toEqual(['removed', 'changed', 'added']);
    });
  });

  it('takes equal sentences in a stretch that was given up on as unchanged', () => {
    const older = side('Start. Same one here. Old one here. End.');
    const newer = side('Start. Same one here. New one there. End.');
    // As matchTokens leaves it when it gives up: only the ends are matched.
    const match = new Int32Array(older.tokens.length).fill(-1);
    match[0] = 0;
    match[1] = 1;
    match[match.length - 2] = newer.tokens.length - 2;
    match[match.length - 1] = newer.tokens.length - 1;
    const items = flowChanges(older, newer, match, params);
    expect(items.map(({ kind, oldValue, newValue }) => ({ kind, oldValue, newValue }))).toEqual([
      { kind: 'changed', oldValue: 'Old one here.', newValue: 'New one there.' },
    ]);
  });
});
