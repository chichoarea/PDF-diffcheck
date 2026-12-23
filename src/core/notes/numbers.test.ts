import { describe, expect, it } from 'vitest';
import type { NoteText } from './match';
import { isOneChange, listNumbers, numberedAnew } from './numbers';

/** Two texts of notes whose words are nothing but their numbers, each the note of the other in the same place; `|` parts the notes. */
function renumbered(older: string, newer: string): string[] {
  const text = (all: string): NoteText => {
    const numbers: NoteText['numbers'] = new Map();
    const blocks: number[] = [];
    all.split('|').forEach((block, n) => {
      for (const lead of block.trim().split(/\s+/u)) {
        const head = /^[^\d(・●a-z]*/u.exec(lead)![0];
        numbers.set(blocks.length, { lead, head, number: lead.slice(head.length) });
        blocks.push(n);
      }
    });
    return { numbers, blocks: Int32Array.from(blocks) } as unknown as NoteText;
  };
  const [a, b] = [text(older), text(newer)];
  return numberedAnew(a, b, Int32Array.from(b.blocks, (_, n) => n)).map((run) =>
    isOneChange(run) ? `${run[0]!.was} → ${run[0]!.is} x${run.length}` : `${run[0]!.was}–${run.at(-1)!.was} → ${run[0]!.is}–${run.at(-1)!.is}`,
  );
}

describe('notes numbered anew', () => {
  it('are one list as far as it goes', () => {
    expect(renumbered('注(イ) (ロ) (ハ) (ニ)', '注(ア) (イ) (ウ) (エ)')).toEqual(['(イ)–(ニ) → (ア)–(エ)']);
    expect(renumbered('(1) (2) (3)', '(1) (3) (4)')).toEqual(['(2)–(3) → (3)–(4)']);
    // 「いろは」 all along, one item put in.
    expect(renumbered('(ロ) (ハ) (ニ)', '(ハ) (ニ) (ホ)')).toEqual(['(ロ)–(ニ) → (ハ)–(ホ)']);
    expect(renumbered('(一) (二) (三)', '(二) (三) (四)')).toEqual(['(一)–(三) → (二)–(四)']);
  });

  it('are two lists where the numbers begin anew, or in another note', () => {
    expect(renumbered('(1) (2) (3) (4)', 'a) b) a) b)')).toEqual(['(1)–(2) → a)–b)', '(3)–(4) → a)–b)']);
    expect(renumbered('(イ) (ロ) (ハ) (ニ)', '(ウ) (エ) (ア) (イ)')).toEqual(['(イ)–(ロ) → (ウ)–(エ)', '(ハ)–(ニ) → (ア)–(イ)']);
    expect(renumbered('(1) (2) | (3) (4)', '(2) (3) | (4) (5)')).toEqual(['(1)–(2) → (2)–(3)', '(3)–(4) → (4)–(5)']);
  });

  it('have the list within a list apart', () => {
    expect(renumbered('(1) (イ) (ロ) (2) (イ) (ロ) (3)', '(2) (ア) (イ) (3) (ア) (イ) (4)')).toEqual([
      '(1)–(3) → (2)–(4)',
      '(イ)–(ロ) → (ア)–(イ)',
      '(イ)–(ロ) → (ア)–(イ)',
    ]);
  });

  it('say a mark once, and the word for a note only where that is another', () => {
    expect(renumbered('・ ・ ・', '● ● ●')).toEqual(['・ → ● x3']);
    expect(renumbered('注1 注2', '備考1 備考2')).toEqual(['注1–注2 → 備考1–備考2']);
    expect(renumbered('注1 注2', '注1 注2')).toEqual([]);
  });
});

describe('a text whose lists have other numbers, and nothing else', () => {
  it('is told by the first of them and the last', () => {
    expect(listNumbers('(イ) C2及びE2は、手動式とする。 (ロ) CAは自動式とする。', '(ア) C2及びE2は、手動式とする。 (イ) CAは自動式とする。')).toEqual(['(イ)–(ロ)', '(ア)–(イ)']);
    // Broken into lines otherwise, one more of them the same as it was.
    expect(listNumbers('1. 撤去 2. 新設 3. 試験', '1. 撤去\n3. 新設\n4. 試験')).toEqual(['2.–3.', '3.–4.']);
    expect(listNumbers('・撤去 ・新設', '●撤去 ●新設')).toEqual(['・', '●']);
  });

  it.each([
    ['another word', '(イ) 撤去 (ロ) 新設', '(ア) 撤去 (イ) 更新'],
    ['one number only', '(イ) 撤去', '(ア) 撤去'],
    ['an item more', '(イ) 撤去 (ロ) 新設', '(ア) 撤去 (イ) 新設 (ウ)'],
    ['an item in another place', '(イ) 撤去 新設 (ロ) 試験', '(ア) 撤去 (イ) 新設 試験'],
    ['two lists', '(1) 撤去 (2) 新設 (1) 試験 (2) 確認', '(2) 撤去 (3) 新設 (5) 試験 (6) 確認'],
    ['nothing but numbers', '(1) (2)', '(2) (3)'],
    ['the same', '(1) 撤去 (2) 新設', '(1) 撤去 (2) 新設'],
    ['figures', '100 200', '110 210'],
  ])('is not one with %s', (_, older, newer) => expect(listNumbers(older, newer)).toBeNull());
});
