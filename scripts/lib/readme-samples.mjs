// What the pictures of the READMEs show, in Japanese, English and Chinese: the
// plan of a small house, a part of a machine, the lights and sockets of an
// office, the members of a steel frame, and the contract for building the
// house, each as it was and revised. All of it is made up.
import { A3, Content, buildPdf } from './pdf-writer.mjs';
import { A4 } from './doc-writer.mjs';
import { housePlan } from './house-samples.mjs';
import { electricPair } from './electric-samples.mjs';
import { partPair } from './part-samples.mjs';
import { SCHEDULE_WORDS, schedulePair } from './sheet-samples.mjs';

/** How wide Helvetica sets a letter, of its size; only as exact as a sample needs. */
const wide = (letter) => (/[mMwW%]/.test(letter) ? 0.85 : /[A-Z]/.test(letter) ? 0.68 : /[iljt.,:;'()fr ]/.test(letter) ? 0.3 : 0.55);
const widthOf = (string) => [...string].reduce((sum, letter) => sum + (letter > '~' ? 1 : wide(letter)), 0);
/** A line of both kinds of letters, each run of them in its own font. */
function write(c, x, y, size, string) {
  for (const run of string.match(/[ -~]+|[^ -~]+/g) ?? []) {
    c.text(x, y, size, run);
    x += size * widthOf(run);
  }
}

// --- The plan: a sheet with a schedule of windows and doors, notes and a title block. ---

const PLANS = {
  ja: {
    words: undefined,
    figure: ['1階平面図', 'S=1:50'],
    schedule: ['建具表', ['符号', '寸法', '数量'], ['AW1', 'AW2', 'AD1', 'WD1']],
    notes: ['特記', (n) => [
      '寸法は特記なき限り mm とする',
      `外壁の断熱材は厚さ ${n ? 120 : 105}mm`,
      '浴室の床下は基礎断熱とする',
      ...(n ? ['納戸の壁は合板 9mm を張る'] : []),
    ]],
    block: (n) => [['工事名称', '丘の上の家 新築工事'], ['図面名称', '1階平面図'], ['図面番号', 'A-04'], ['日付', n ? '2026.12.18' : '2026.10.02']],
  },
  en: {
    words: {
      living: 'LIVING', hall: 'HALL', kitchen: 'KITCHEN', washroom: 'LAUNDRY', bath: 'BATH', entrance: 'ENTRY', store: 'STORE',
      across: (n) => `${n + 1}`, up: (n) => 'ABCDE'[n], length: String,
    },
    figure: ['GROUND FLOOR PLAN', 'SCALE 1:50'],
    schedule: ['WINDOWS AND DOORS', ['MARK', 'SIZE', 'QTY'], ['W1', 'W2', 'D1', 'D2']],
    notes: ['NOTES', (n) => [
      'All dimensions in mm',
      `Outer wall insulation: ${n ? 120 : 100} mm`,
      'Bathroom floor to fall 1:80',
      ...(n ? ['Line the store with 9 mm plywood'] : []),
    ]],
    block: (n) => [['PROJECT', 'House on the hill'], ['TITLE', 'Ground floor plan'], ['DRAWING', 'A-104'], ['REV', n ? 'B' : 'A']],
  },
  zh: {
    words: {
      living: '客厅', hall: '过厅', kitchen: '厨房', washroom: '洗衣间', bath: '卫生间', entrance: '门厅', store: '储藏',
      across: (n) => `${n + 1}`, up: (n) => 'ABCDE'[n], length: String,
    },
    figure: ['一层平面图', '1:50'],
    schedule: ['门窗表', ['编号', '洞口尺寸', '数量'], ['C1', 'C2', 'M1', 'M2']],
    notes: ['说明', (n) => [
      '图中尺寸以 mm 计',
      `外墙保温层厚 ${n ? 100 : 80}mm`,
      '卫生间地面低于室内 20mm',
      ...(n ? ['储藏间墙面贴 9mm 胶合板'] : []),
    ]],
    block: (n) => [['工程名称', '山上小住宅'], ['图名', '一层平面图'], ['图号', '建施-04'], ['版本', n ? 'B' : 'A']],
  },
};
/** Openings of the plan: their sizes, and how many of each there are before and after. */
const OPENINGS = [['1650 x 1100', 2, 2], ['780 x 900', 5, 6], ['920 x 2100', 1, 1], ['780 x 2000', 4, 4]];
const REVISED = ['windowNew', 'wallMoved', 'doorOtherHand', 'roomRenamed'];

/** @param {'ja' | 'en' | 'zh'} language @param {boolean} revised */
function plan(language, revised) {
  const { words, figure, schedule, notes, block } = PLANS[language];
  const { width: W, height: H } = A3;
  const c = new Content().lineWidth(1.2).rect(26, 26, W - 52, H - 52);
  // The letters larger than on a real sheet: the picture is shown at a third of its size.
  c.raw('q 1 0 0 1 -72 62 cm').raw(housePlan(revised ? REVISED : [], { words, letters: 1.6 }).content.toString()).raw('Q');
  // The figure's name in the middle under it, a line under that, and the scale.
  const [half, small] = figure.map((text, i) => (widthOf(text) * [22, 15][i]) / 2);
  write(c, 428 - half, 118, 22, figure[0]);
  c.lineWidth(0.8).line(418 - half, 109, 438 + half, 109);
  write(c, 428 - small, 88, 15, figure[1]);

  const left = 846;
  const columns = [0, 84, 226, 318 - 22].map((x) => left + x);
  const row = 34;
  const [name, heads, marks] = schedule;
  let y = 766;
  write(c, left, y, 19, name);
  y -= 14;
  const rows = [heads, ...OPENINGS.map(([size, before, after], i) => [marks[i], size, String(revised ? after : before)])];
  c.lineWidth(0.6);
  for (let i = 0; i <= rows.length; i++) c.line(left, y - i * row, columns[3], y - i * row);
  for (const x of columns) c.line(x, y, x, y - rows.length * row);
  rows.forEach((cells, i) => cells.forEach((cell, j) => write(c, columns[j] + 10, y - i * row - 23, 17, cell)));

  y -= rows.length * row + 54;
  write(c, left, y, 19, notes[0]);
  notes[1](revised).forEach((line, i) => {
    c.text(left, y - 34 - i * 31, 16, `${i + 1}.`);
    write(c, left + 22, y - 34 - i * 31, 16, line);
  });

  const cells = block(revised);
  cells.forEach(([label, value], i) => {
    const at = 26 + (cells.length - 1 - i) * 36;
    c.lineWidth(0.8).rect(left - 6, at, 96, 36).rect(left + 90, at, W - 26 - left - 90, 36);
    write(c, left + 4, at + 13, 13, label);
    write(c, left + 102, at + 12, 17, value);
  });
  return { width: W, height: H, content: c };
}

// --- The contract: articles, one of them a sentence longer, so that what follows moves down. ---

const CONTRACTS = {
  ja: (n) => ({
    header: ['丘の上の家 新築工事', n ? '案2' : '案1'],
    title: '工事請負契約書',
    articles: [
      ['第1条（工事の内容）', '受注者は、別紙の設計図書に従って工事を完成させ、発注者に引き渡す。設計図書に示されていない事項は、双方の協議によって定める。'],
      ['第2条（工期）', '工事は2027年4月5日に着手し、2027年11月30日までに完成させる。天候など受注者の責めによらない理由で工期を延ばす必要が生じたときは、受注者は速やかに書面で申し出る。'],
      ['第3条（請負代金）', '請負代金は28,600,000円とし、消費税を含む。'],
      ['第4条（設計の変更）', `発注者は、必要があるときは工事の内容を変更できる。請負代金と工期への影響は、双方が書面で定める。${n ? '書面によらない変更の費用は、受注者の負担とする。' : ''}`],
      ['第5条（支払い）', `発注者は、請求書を受け取った日から${n ? 60 : 30}日以内に、請求された額を受注者の口座に振り込む。${n ? '' : '支払いが遅れたときは、遅れた日数に応じて年3パーセントの利息を付ける。'}`],
      ['第6条（検査と引渡し）', '受注者は、工事が完成したことを発注者に通知する。発注者は通知を受けた日から14日以内に検査を行い、合格したものの引渡しを受ける。'],
      ['第7条（補修）', `引渡しの日から${n ? 1 : 2}年以内に見つかった不具合は、受注者が自らの費用で補修する。`],
      ['第8条（保険）', '受注者は、工事の目的物と材料に火災保険を付け、証券の写しを発注者に渡す。'],
      ['第9条（解除）', '相手方がこの契約に違反し、相当の期間を定めて求めても改めないときは、この契約を解除できる。'],
      ['第10条（協議）', 'この契約に定めのない事項は、双方が誠意をもって協議する。'],
    ],
  }),
  en: (n) => ({
    header: ['House on the hill', n ? 'Draft 2' : 'Draft 1'],
    title: 'Building contract',
    articles: [
      ['1. The works', 'The Contractor builds the house shown on the drawings in Annex A and hands it over complete. Anything the drawings leave open is agreed between the parties.'],
      ['2. Time', "Work starts on 5 April 2027 and is complete by 30 November 2027. If weather or another cause outside the Contractor's control delays the works, the Contractor says so in writing without delay."],
      ['3. Price', 'The contract price is $286,000 including tax.'],
      ['4. Variations', `The Client may change the works. The effect on price and time is agreed in writing. ${n ? "Variations that were not agreed in writing are at the Contractor's cost." : ''}`],
      ['5. Payment', `The Client pays each invoice within ${n ? 60 : 30} days of receiving it. ${n ? '' : 'Overdue amounts bear interest at 3% a year.'}`],
      ['6. Inspection and handover', 'The Contractor tells the Client when the works are complete. The Client inspects them within 14 days and takes over what has passed.'],
      ['7. Defects', `The Contractor makes good, at its own cost, any defect found within ${n ? 'one year' : 'two years'} of handover.`],
      ['8. Insurance', 'The Contractor insures the works and the materials on site against fire and gives the Client a copy of the policy.'],
      ['9. Termination', 'Either party may end this contract if the other is in breach and does not put it right within a reasonable time after being asked to.'],
      ['10. Other matters', 'Whatever this contract does not cover is settled between the parties in good faith.'],
    ],
  }),
  zh: (n) => ({
    header: ['山上小住宅', n ? '第二稿' : '第一稿'],
    title: '施工合同',
    articles: [
      ['第一条 工程内容', '承包人按照附件中的施工图完成工程，验收合格后交付发包人。图纸没有写明的，由双方协商确定。'],
      ['第二条 工期', '2027 年 4 月 5 日开工，2027 年 11 月 30 日前完工。因天气等不能归责于承包人的原因需要延长工期的，承包人应当及时书面提出。'],
      ['第三条 合同价款', '合同总价为人民币 1,860,000 元，含税。'],
      ['第四条 工程变更', `发包人可以根据需要变更工程内容，对价款和工期的影响由双方书面约定。${n ? '没有书面约定的变更，费用由承包人承担。' : ''}`],
      ['第五条 付款', `发包人收到请款单后 ${n ? 60 : 30} 天内，将款项汇入承包人的账户。${n ? '' : '逾期付款的，按年利率 3% 支付利息。'}`],
      ['第六条 验收', '工程完工后，承包人书面通知发包人。发包人在收到通知后 14 天内验收，验收合格的部分办理交接。'],
      ['第七条 保修', `自交付之日起${n ? '一' : '两'}年内发现的质量问题，由承包人自费维修。`],
      ['第八条 保险', '承包人为工程和进场材料投保火灾险，并将保单复印件交给发包人。'],
      ['第九条 解除', '一方违反本合同，经催告后在合理期限内仍不改正的，另一方可以解除合同。'],
      ['第十条 其他', '本合同没有约定的事项，由双方协商解决。'],
    ],
  }),
};

/** @param {'ja' | 'en' | 'zh'} language @param {boolean} revised */
function contract(language, revised) {
  const { header, title, articles } = CONTRACTS[language](revised);
  const { width: W, height: H } = A4;
  const [left, right, size, pitch] = [76, W - 76, 13, 24];
  /** Lines no wider than the page; Japanese and Chinese break between any two letters, but not before a stop. */
  const wrap = (text) => {
    const lines = [''];
    for (const piece of text.match(/[!-~]+ ?|[^!-~][、。，）]?/g) ?? []) {
      if ((widthOf(lines.at(-1)) + widthOf(piece.trimEnd())) * size > right - left) lines.push('');
      lines[lines.length - 1] += piece;
    }
    return lines;
  };
  const pages = [];
  let y = 0;
  const line = (height) => {
    if (y - height < 80) {
      const c = new Content();
      write(c, left, H - 50, 11, header[0]);
      write(c, right - widthOf(header[1]) * 11, H - 50, 11, header[1]);
      pages.push({ ...A4, content: c });
      y = H - 84;
    }
    y -= height;
    return pages.at(-1).content;
  };
  write(line(20), (W - widthOf(title) * 19) / 2, y, 19, title);
  for (const [name, text] of articles) {
    y -= 12;
    write(line(pitch), left, y, size, name);
    for (const row of wrap(text)) write(line(pitch), left, y, size, row.trimEnd());
  }
  return pages;
}

/** The samples before and after, as files by name. @param {'ja' | 'en' | 'zh'} language */
export function readmeSamples(language) {
  const file = (pages) => buildPdf(pages, { chinese: language === 'zh' });
  const part = partPair(language);
  const electric = electricPair(language);
  const members = schedulePair(SCHEDULE_WORDS[language]);
  return {
    'plan-old': file([plan(language, false)]),
    'plan-new': file([plan(language, true)]),
    'part-old': file(part.old),
    'part-new': file(part.new),
    'electric-old': file(electric.old),
    'electric-new': file(electric.new),
    'members-old': file(members.old),
    'members-new': file(members.new),
    'contract-old': file(contract(language, false)),
    'contract-new': file(contract(language, true)),
  };
}
