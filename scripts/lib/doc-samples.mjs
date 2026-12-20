// Three pairs of synthetic documents for the flowing-text comparison: an English
// agreement, a Japanese specification and a Japanese list of quantities in
// tables ruled into cells, each as an old and a new version.
// Every sentence is made up here; no real document is involved.
//
// The new versions are set to another width, so that no line of them ends
// where it did, and they differ from the old ones in the ways listed with
// each pair. Used by scripts/gen-docs.mjs and by the tests.

import { MM } from './pdf-writer.mjs';
import { typesetDocument } from './doc-writer.mjs';

const PARTS = ['fasteners', 'brackets', 'gaskets', 'bearings', 'couplings', 'housings', 'spindles', 'manifolds'];
const PLACES = ['the northern warehouse', 'the assembly hall', 'the receiving dock', 'the test laboratory'];

/** A paragraph of made-up contract prose that no other paragraph repeats. */
function clause(n) {
  const part = PARTS[n % PARTS.length];
  const place = PLACES[n % PLACES.length];
  return (
    `The supplier shall deliver the ${part} of lot ${n * 3 + 11} to ${place} in undamaged packaging. ` +
    `Each consignment is accompanied by an inspection certificate that identifies the production batch, ` +
    `and the purchaser acknowledges receipt in writing within ${n + 2} working days. ` +
    `Deviations from the agreed specification are documented separately for lot ${n * 3 + 11}.`
  );
}

/**
 * An English supply agreement.
 *
 * The new version, against the old one:
 * - a paragraph is put in near the start, which pushes all that follows on to later pages;
 * - "30 days" becomes "60 days" in one sentence, and "invoice" becomes "statement" in the same sentence;
 * - a sentence is taken out;
 * - the paragraph MOVED goes from section 2 to section 4 as it is;
 * - the paragraph REWORKED goes from section 3 to section 5 with one word changed;
 * - a heading and a cell of the table change (text without a full stop);
 * - the header says "3rd edition" for "2nd edition";
 * - the lines are shorter and long words are hyphenated at the ends of lines;
 * - the page numbers are written another way.
 */
export function agreementPair() {
  const MOVED =
    'Tooling that the purchaser provides remains the property of the purchaser at all times. ' +
    'The supplier stores it separately, marks it visibly and returns it on request without delay.';
  const REWORKED =
    'Either party may terminate this agreement with a notice period of three months to the end of a calendar quarter. ' +
    'Termination does not affect orders that were confirmed before the notice was received.';
  const INSERTED =
    'This agreement replaces every earlier arrangement between the parties on the same subject. ' +
    'Amendments are valid only if both parties have confirmed them in writing, and a waiver of this requirement needs the same form.';
  const PAYMENT =
    'Payment is due within 30 days of the date of the invoice. Interest is charged on overdue amounts at the statutory rate. ' +
    'Objections to an invoice are raised within two weeks.';

  const table = (bolt) => ({
    columns: [0, 150, 300],
    table: [
      ['Item', 'Size', 'Quantity'],
      ['Anchor bolt', bolt, '240'],
      ['Washer', 'M8', '480'],
      ['Hexagon nut', 'M8', '240'],
    ],
  });
  const sections = ({ revised }) => [
    { heading: '1 General' },
    { p: clause(1) },
    ...(revised ? [{ p: INSERTED }] : []),
    { p: clause(2) },
    { p: clause(3) },
    { heading: '2 Delivery' },
    { p: clause(4) },
    ...(revised ? [] : [{ p: MOVED }]),
    { p: clause(5) },
    { items: ['(a) packing list', '(b) inspection certificate', '(c) customs declaration'] },
    { p: clause(6) },
    { heading: revised ? '3 Prices and payment terms' : '3 Prices' },
    {
      p: revised
        ? PAYMENT.replace('30 days', '60 days').replace('date of the invoice', 'date of the statement')
        : PAYMENT,
    },
    ...(revised ? [] : [{ p: REWORKED }]),
    { p: clause(7) },
    table(revised ? 'M10' : 'M8'),
    { p: clause(8) },
    { heading: '4 Tooling' },
    { p: clause(9) },
    ...(revised ? [{ p: MOVED }] : []),
    {
      p: revised
        ? clause(10).replace(' Deviations from the agreed specification are documented separately for lot 41.', '')
        : clause(10),
    },
    { p: clause(11) },
    { heading: '5 Term' },
    { p: clause(12) },
    ...(revised ? [{ p: REWORKED.replace('three months', 'six months') }] : []),
    { p: clause(13) },
    { p: clause(14) },
  ];
  const options = ({ revised }) => ({
    header: { left: 'Supply agreement', right: revised ? '3rd edition' : '2nd edition' },
    footer: 'Example Works Ltd.',
    ...(revised
      ? {
          margin: { left: 32 * MM, right: 34 * MM, top: 30 * MM, bottom: 28 * MM },
          hyphenate: true,
          pageNumber: (page, pages) => `${page} / ${pages}`,
        }
      : {}),
  });
  return {
    old: typesetDocument(sections({ revised: false }), options({ revised: false })),
    new: typesetDocument(sections({ revised: true }), options({ revised: true })),
    MOVED,
    REWORKED,
    INSERTED,
  };
}

/**
 * A Japanese specification: text without spaces, broken wherever the line is full.
 *
 * The new version, against the old one:
 * - 「30日以内」 becomes 「60日以内」;
 * - a sentence is put in, a list item is taken out;
 * - the header says 令和7年版 for 令和4年版;
 * - the lines are shorter.
 */
export function specificationPair() {
  const body = (n) =>
    `受注者は、第${n}節に定める工事の施工に先立ち、施工計画書を作成し、監督職員に提出する。` +
    `施工計画書には、工程、品質管理の方法及び安全管理の体制を記載する。` +
    `なお、記載内容に変更が生じた場合は、その都度、変更の内容を書面で報告する。`;
  const sections = ({ revised }) => [
    { heading: '第1章 総則' },
    { p: body(1) },
    {
      p:
        `受注者は、契約締結の日から${revised ? '60' : '30'}日以内に、工程表を監督職員に提出する。` +
        (revised ? `工程表は、週単位で作成する。` : '') +
        `工程表を変更する場合も同様とする。`,
    },
    { p: body(2) },
    { heading: '第2章 材料' },
    { p: body(3) },
    {
      items: revised
        ? ['(1) 鋼材の規格証明書', '(3) 塗料の成分表']
        : ['(1) 鋼材の規格証明書', '(2) コンクリートの配合報告書', '(3) 塗料の成分表'],
    },
    { p: body(4) },
    { p: body(5) },
    { heading: '第3章 施工' },
    { p: body(6) },
    { p: body(7) },
    { p: body(8) },
    { p: body(9) },
    { p: body(10) },
    { p: body(11) },
    { p: body(12) },
  ];
  const options = ({ revised }) => ({
    size: 10.5,
    leading: 1.7,
    header: { left: '機械設備工事 標準仕様書', right: revised ? '令和7年版' : '令和4年版' },
    pageNumber: (page) => `${page}`,
    ...(revised ? { margin: { left: 30 * MM, right: 38 * MM, top: 30 * MM, bottom: 28 * MM } } : {}),
  });
  return {
    old: typesetDocument(sections({ revised: false }), options({ revised: false })),
    new: typesetDocument(sections({ revised: true }), options({ revised: true })),
  };
}

const MEMBERS = ['主桁', '横桁', '縦桁', '対傾構', '横構', '支承', '伸縮装置', '高欄'];

/**
 * A Japanese list of quantities: two tables ruled into cells between
 * paragraphs, the second so long that it goes on on the next page.
 *
 * The new version, against the old one:
 * - in table 1, two cells of the row B型 change, and a row F型 is put in at the end;
 * - in table 2, a row 補剛材1 is put in after No. 12, which numbers all that
 *   follow it anew, and the quantity of 横構5 (on the second page) changes;
 * - 「2週間前」 becomes 「1週間前」 in the paragraph after the tables.
 */
export function tablePair() {
  const blocks = ({ revised }) => {
    const blocks1 = [
      ['型式', 'コンクリート', '型枠', '鉄筋'],
      ['A型', '0.43', '2.15', '5.2'],
      ['B型', revised ? '0.41' : '0.42', '2.10', revised ? '4.5' : '4.2'],
      ['C型', '0.42', '2.05', '3.1'],
      ['D型', '0.45', '2.20', '4.2'],
      ['E型', '0.45', '2.25', '3.1'],
      ...(revised ? [['F型', '0.50', '2.40', '5.6']] : []),
    ];
    const members = Array.from({ length: 40 }, (_, n) => [
      `${MEMBERS[n % MEMBERS.length]}${Math.floor(n / MEMBERS.length) + 1}`,
      `SM${400 + (n % 3) * 90}`,
      `${revised && n === 36 ? 6 : (n % 5) + 2}`,
    ]);
    if (revised) members.splice(12, 0, ['補剛材1', 'SM400', '8']);
    return [
      { heading: '第1章 ブロック工' },
      { p: '護岸に用いるコンクリートブロックの材料は、表1による。材料の数量は、ブロック1個当りの値とする。' },
      {
        table: blocks1,
        columns: [0, 70, 160, 250],
        ruled: { width: 330, caption: '表1 ブロック1個当り材料表 (単位:m3、m2、kg)' },
      },
      { p: '型枠は、コンクリートの打込みに先立ち、監督職員の確認を受ける。' },
      { heading: '第2章 鋼製部材' },
      { p: '鋼製部材の規格及び数量は、表2による。' },
      {
        table: [['No.', '部材', '規格', '数量'], ...members.map((member, n) => [`${n + 1}`, ...member])],
        columns: [0, 50, 170, 270],
        ruled: { width: 340, caption: '表2 鋼製部材一覧' },
      },
      { p: `受注者は、部材の製作に着手する${revised ? '1週間前' : '2週間前'}までに、製作要領書を監督職員に提出する。` },
    ];
  };
  const options = { size: 10.5, leading: 1.7, header: { left: '鋼橋上部工 数量表' }, pageNumber: (page) => `${page}` };
  return {
    old: typesetDocument(blocks({ revised: false }), options),
    new: typesetDocument(blocks({ revised: true }), options),
  };
}
