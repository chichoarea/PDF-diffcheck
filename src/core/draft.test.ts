import { describe, expect, it } from 'vitest';
import { messages } from '../i18n';
import { draftOf, wayText } from './draft';
import { IDENTITY } from './geometry';
import { uniform } from './registration';
import type { ChangeItem, PageReport } from './report';

const page = { registration: uniform(IDENTITY), sheet: { new: { number: 'A-03', title: '2階平面図' } } } as unknown as PageReport;
const at = (x: number, y = 100) => ({ x, y, width: 20, height: 8 });
const item = (patch: Partial<ChangeItem>): ChangeItem => ({
  id: 'p1-1',
  page: 0,
  kind: 'changed',
  target: 'text',
  oldValue: null,
  newValue: null,
  oldBox: at(100),
  newBox: at(100),
  oldAttrs: null,
  newAttrs: null,
  count: 1,
  review: { status: 'unreviewed', note: '' },
  ...patch,
});
const told = (patch: Partial<ChangeItem>, language: 'ja' | 'en' | 'zh' = 'ja') => {
  const draft = draftOf(item(patch), page, messages[language].draft);
  return draft && [draft.what, draft.before, draft.after];
};
const lines = (known: ChangeItem['known'], kind: ChangeItem['kind'] = 'changed') => told({ target: 'stroke', kind, known, count: 3 });

describe('draftOf', () => {
  it('writes text as it was and as it is', () => {
    expect(told({ oldValue: '2,275', newValue: '2,730' })).toEqual(['数値を変更', '2,275', '2,730']);
    expect(told({ oldValue: '玄関', newValue: '納戸' })).toEqual(['文字を変更', '玄関', '納戸']);
    expect(told({ oldValue: '2本', newValue: '5本', context: '火打5本以上必要' })).toEqual(['数値を変更', '2本', '5本']);
    expect(told({ kind: 'added', oldBox: null, newValue: '床下点検口' })).toEqual(['「床下点検口」を追加', 'なし', '床下点検口']);
    expect(told({ kind: 'removed', newBox: null, oldValue: 'SD-12' }, 'zh')).toEqual(['删除“SD-12”', 'SD-12', '无']);
    expect(told({ oldValue: '2,275', newValue: '2,730' }, 'en')).toEqual(['Value changed', '2,275', '2,730']);
  });

  it('names a long text by nothing, and cuts one that is longer than a cell should be', () => {
    const note = '金物は図示のないかぎり全てZマーク表示金物または同等品とする';
    expect(told({ kind: 'added', newValue: note })).toEqual(['注記を追加', 'なし', note]);
    expect(told({ kind: 'added', newValue: note.repeat(20) })![2]).toHaveLength(301);
    // The row of dots of a table of contents is no more than one.
    expect(told({ oldValue: '第3章 ················ 14', newValue: '第3章 ················ 15' })![2]!.length).toBeLessThan(12);
  });

  it('lists the changes of one sentence, and of a row each by its column', () => {
    const parts = [{ oldValue: '2本', newValue: '5本' }, { oldValue: null, newValue: '梁せい105以上' }];
    expect(told({ oldValue: '2本', newValue: '5本', count: 2, parts })).toEqual(['注記を変更', '2本 ／ なし', '5本 ／ 梁せい105以上']);
    const table = { caption: '金物表', part: 'cell' as const, row: ['接合A'], column: [] };
    expect(told({ target: 'table', oldValue: '1', newValue: '2', count: 2, table, parts: [{ oldValue: '1', newValue: '2', column: ['本数'] }, { oldValue: 'A', newValue: 'B', column: ['記号'] }] })).toEqual([
      '表の「接合A」を変更',
      '本数：1 ／ 記号：A',
      '本数：2 ／ 記号：B',
    ]);
    expect(told({ oldValue: '1', newValue: '2', table: { ...table, column: ['本数'] } })).toEqual(['表の「接合A・本数」を変更', '1', '2']);
    expect(told({ target: 'table', kind: 'added', newValue: '接合D', table: { ...table, part: 'row', row: ['接合D'] }, parts: [{ oldValue: null, newValue: '3', column: ['本数'] }] })).toEqual(['表の行「接合D」を追加', 'なし', '本数：3']);
  });

  it('says how far something went, on the paper', () => {
    expect(told({ kind: 'moved', oldValue: '玄関', newValue: '玄関', newBox: at(100 + 72 / 25.4 * 2.7) })).toEqual(['「玄関」の位置を変更', '元の位置', '元の位置から右へ 2.7 mm（紙面上）']);
    expect(lines({ shift: [-72, 36] })).toEqual(['図形の位置を変更', '元の位置', '元の位置から左へ 25 mm、下へ 13 mm（紙面上）']);
    expect(wayText([-3, 0.1], ['right', 'left', 'down', 'up'], ', ', true)).toBe('3 mm left');
    // Too little to say anything of.
    expect(told({ kind: 'moved', oldValue: '玄関', newValue: '玄関' })).toBeNull();
  });

  it('writes marks by what the sheet says they are', () => {
    const [slim, base] = [['引寄せ金物S', '接合A'], ['柱脚金物', '接合C']];
    expect(lines({ mark: { old: slim, new: base } })).toEqual(['記号を変更', '引寄せ金物S／接合A', '柱脚金物／接合C']);
    expect(lines({ mark: { old: slim, new: base }, rest: true })![0]).toBe('記号を変更（記号の中の線も変更）');
    // Of one name in the legend, and drawn another way: it does not say what that means.
    expect(lines({ mark: { old: base, new: base } })).toBeNull();
    expect(lines({ mark: { old: null, new: base } }, 'added')).toEqual(['記号を追加', 'なし', '柱脚金物／接合C']);
    expect(lines({ mark: { old: base, new: null } }, 'removed')).toEqual(['記号を削除', '柱脚金物／接合C', 'なし']);
    expect(lines({ mark: { old: ['柱脚金物'], new: ['柱脚金物'] }, shift: [0, -28.35] })).toEqual(['「柱脚金物」の記号の位置を変更', '元の位置', '元の位置から上へ 10 mm（紙面上）']);
    // Turned where it is; turned over; and turned on its way.
    const lamp = { old: ['スイッチ', '1P'], new: ['スイッチ', '1P'] };
    expect(lines({ mark: lamp, turn: 90 })).toEqual(['「スイッチ／1P」の記号の向きを変更', '元の向き', '右に 90° 回転']);
    expect(lines({ mark: lamp, turn: 0, flipped: true })).toEqual(['「スイッチ／1P」の記号の向きを変更', '元の向き', '左右反転']);
    expect(lines({ mark: lamp, turn: -90, flipped: true })![2]).toBe('左右反転 ／ 左に 90° 回転');
    expect(lines({ mark: lamp, turn: 90, shift: [28.35, 0] })).toEqual(['「スイッチ／1P」の記号の位置を変更', '元の位置', '元の位置から右へ 10 mm（紙面上） ／ 右に 90° 回転']);
    // Only the letter in it is another: that makes it another mark, and that is what is told.
    expect(told({ oldValue: 'S', newValue: 'H', known: { mark: { old: ['煙感知器'], new: ['熱感知器'] } } })).toEqual(['記号を変更', '煙感知器', '熱感知器']);
  });

  it('writes what went with a note, and lines drawn with another pen', () => {
    expect(lines({ leader: { note: '火打2本以上', kind: 'moved' } })![0]).toBe('注記「火打2本以上」の引出線を変更');
    expect(lines({ leader: { note: '火打2本以上', kind: 'added' } }, 'added')).toEqual(['注記「火打2本以上」の引出線を追加', 'なし', 'あり']);
    expect(lines({ pen: { dashed: true } })).toEqual(['線種を変更', '実線', '破線']);
    expect(lines({ pen: { width: [0.72, 1.44] } })).toEqual(['線の太さを変更', '0.25 mm', '0.51 mm']);
  });

  it('writes sheets and figures', () => {
    expect(told({ target: 'page', kind: 'added', oldBox: null })).toEqual(['図面「A-03 2階平面図」を追加', 'なし', 'あり']);
    expect(told({ target: 'stroke', kind: 'moved', newBox: at(200), figure: { scale: 1, texts: 3 } })![0]).toBe('図の配置を変更');
    expect(told({ target: 'stroke', kind: 'moved', newBox: at(200), figure: { scale: 1.2, texts: 3 } })).toEqual(['図の大きさを変更', '100%', '120%']);
  });

  it('measures a figure that went elsewhere on the sheet, and what is in it within the figure', () => {
    // The figure was compared where it is now: 10 mm to the right of where it was.
    const went = { ...page, apart: [{ registration: { ...uniform(IDENTITY), dx: 28.35 }, old: [{ x: 0, y: 0, width: 500, height: 500 }], new: [] }] } as unknown as PageReport;
    const draft = (patch: Partial<ChangeItem>) => draftOf(item({ kind: 'moved', newBox: at(128.35), ...patch }), went, messages.ja.draft);
    expect(draft({ target: 'stroke', figure: { scale: 1, texts: 3 } })).toMatchObject({ what: '図の配置を変更', after: '元の位置から右へ 10 mm（紙面上）' });
    expect(draft({ oldValue: '玄関', newValue: '玄関', newBox: at(156.7) })).toMatchObject({ after: '元の位置から右へ 10 mm（紙面上）' });
  });

  it('writes nothing of what it does not know', () => {
    expect(told({ target: 'stroke', count: 7 })).toBeNull();
    expect(told({ target: 'region', kind: 'unexplained' })).toBeNull();
    expect(lines({ pen: { colour: true } })).toBeNull();
    expect(lines({ leader: { note: '火打2本以上', kind: 'changed' } })).toBeNull();
    expect(draftOf(item({ oldValue: 'a', newValue: 'b' }), undefined, messages.ja.draft)).toBeNull();
  });
});
