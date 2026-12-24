// The words a title block has beside what is filled in, by what they say is
// filled in there: the number of the sheet, its title, or something else.
// A drawing office writes them as it likes, in its own language, so there are
// many; and some say less than they seem to: TITLE is the title of the sheet
// on one drawing and the name of the building on the next.

/** What a word of a title block says of the text beside it or under it. */
export type LabelKind =
  /** The number of the sheet, and nothing else: 図面番号, 图号, DWG NO. */
  | 'number'
  /** A number, often that of the sheet: No., SHEET. */
  | 'weakNumber'
  /** The title of the sheet: 図面名称, 图名, SHEET TITLE. */
  | 'title'
  /** A title or a name, often that of the sheet: TITLE, 名称. */
  | 'weakTitle'
  /** Something else: the scale, a date, who drew it, what is built. */
  | 'other';

const anyOf = (words: readonly string[]) => new RegExp(`^(?:${words.join('|')})$`, 'iu');

const NUMBER = anyOf([
  '図面番号|図番|図面\\s?(?:No\\.?|NO\\.?|№|ナンバー)|図\\s?No\\.?',
  '图号|圖號|图纸编号|圖紙編號|图纸号|圖紙號',
  '(?:DWG\\.?|DRAWING|DRG\\.?|DWG\\.? SHEET) ?(?:NO\\.?|NUMBER|NUM\\.?|#|ID)',
  '(?:SHEET|SHT\\.?) ?(?:NO\\.?|NUMBER|NUM\\.?|#|ID)',
  'DOC(?:UMENT)?\\.? ?(?:NO\\.?|NUMBER|#)',
  'Zeichnungs-?\\s?(?:nummer|Nr\\.?)|Zeichn\\.?-?\\s?Nr\\.?|Plan-?\\s?(?:nummer|Nr\\.?)|Blatt-?\\s?(?:nummer|Nr\\.?)',
  '(?:N[°ºo]\\.?|Num[ée]ro) ?(?:de |du |d\'|de la )?(?:plan|dessin|planche|pi[èe]ce)|(?:Plan|Planche|Dessin) n[°ºo]\\.?',
  '(?:N[°ºo]\\.?|N[úu]mero) ?(?:de |del |de la )?(?:plano|l[áa]mina)|(?:Plano|L[áa]mina) ?n[°ºo]\\.?',
  '(?:N[°ºo.]\\.?|Numero) ?(?:della |di )?tavola|Tavola ?n[°ºo.]?|Tav\\.? ?n[°ºo.]?',
  '(?:N[°ºo]\\.?|N[úu]mero) ?(?:do |de )?desenho|Desenho ?n[°ºo]\\.?',
  'Tekening-?\\s?(?:nummer|nr\\.?)|Tek\\.? ?nr\\.?|Bladnr\\.?|Bladnummer',
  '(?:Ritnings?|Tegnings?)-?\\s?(?:nummer|nr\\.?)|(?:Ritn|Tegn)\\.? ?nr\\.?',
  '(?:Nr|Numer) rysunku|Rys\\.? ?nr\\.?|Nr rys\\.?',
  '도면\\s?번호|도번',
  '(?:Номер|№) (?:чертежа|листа)',
  '(?:Pafta|Çizim) No\\.?',
  '[ČC][íi]slo v[ýy]kresu|[ČC]\\. ?v[ýy]kresu',
]);

const WEAK_NUMBER = anyOf(['No\\.?|NO|№|番号|编号|編號|页码|頁碼|页次|NUMBER|SHEET|SHT\\.?|PAGE(?: NO\\.?| #)?|DRAWING|DWG\\.?|DRG\\.?|Blatt|Tavola|Tav\\.?|L[áa]mina|Лист']);

const TITLE = anyOf([
  '図面名称?|図名|図面タイトル',
  '图名|圖名|图纸名称|圖紙名稱|图纸标题',
  '(?:SHEET|DRAWING|DWG\\.?|DRG\\.?) ?(?:TITLE|NAME)|TITLE OF (?:DRAWING|SHEET)|PART NAME',
  'Benennung|Planinhalt|Plan(?:bezeichnung|titel)|Zeichnungs(?:titel|benennung|inhalt)|Blattinhalt',
  '(?:Titre|Intitul[ée]) (?:du |de la |de )?(?:plan|dessin|planche)',
  'T[íi]tulo (?:del |de )?(?:plano|l[áa]mina)',
  'Titolo (?:della |di )?tavola|Titolo elaborato',
  'T[íi]tulo (?:do |de )?desenho',
  'Tekeningtitel|Tekeningnaam',
  'Ritnings(?:titel|ben[äa]mning)|Tegnings(?:tittel|titel|navn)',
  '(?:Tytu[łl]|Nazwa|Tre[śs][ćc]) rysunku',
  '도면\\s?명칭?|도명',
  'Наименование (?:чертежа|листа)',
  '(?:Pafta|Çizim) Ad[ıi]',
  'N[áa]zev v[ýy]kresu',
]);

const WEAK_TITLE = anyOf([
  'TITLE|NAME|ITEMS?|CONTENTS?|DESCRIPTION|名称|名稱|品名|図面|内容',
  'Bezeichnung|Inhalt|Titel|Darstellung|Titre|Intitul[ée]|D[ée]signation|T[íi]tulo|Denominaci[óo]n|Contenido|Titolo|Oggetto|Descrizione',
  'Designa[çc][ãa]o|Omschrijving|Onderwerp|Benaming|Ben[äa]mning|Betegnelse|Tittel|Наименование',
]);

/** What else is filled in: none of it is the number or the title of the sheet. */
const OTHER = anyOf([
  // the scale, the size of the sheet
  '縮尺|尺度|比例尺?|SCALES?|Ma[ßs]+stab|M\\.?|[ÉE]chelle|Escala|Scala|Schaal|Skala|축척|Масштаб',
  '図面サイズ|用紙|图幅|圖幅|SIZE|FORMAT|Format|Blattgr[öo][ßs]+e',
  // dates
  '日付|年月日|作成(?:年月)?日|設計年月日|日期|出图日期|DATE(?: ISSUED| DRAWN| PLOTTED)?|ISSUED?(?: DATE| BY| FOR)?|PLOT(?:TED)?(?: DATE)?|Datum|Fecha|Data|날짜|일자|Дата',
  // who
  '設計(?:者(?:氏名)?)?|製図(?:者)?|作図|検図|照査|承認|審査|調査者氏名|(?:\\p{Script=Han}{2})?担当(?:者)?|管理(?:番号|コード)',
  '设计|設計|校对|校對|审核|審核|审定|審定|制图|製圖|绘图|批准|专业负责(?:人)?|项目负责(?:人)?|工程负责(?:人)?|设计总负责人|负责人',
  'DRAWN(?: BY)?|DESIGN(?:ED)?(?: BY)?|CHECKED(?: BY)?|CHK\'?D(?: BY)?|REVIEWED(?: BY)?|APPROVED(?: BY)?|APPV?\'?D(?: BY)?|ENGINEER|DESIGNER|DRAFTER|DRAFTSMAN|CHECKER|APPROVAL|AUTHOR|BY',
  'Gezeichnet|Gez\\.?|Gepr[üu]ft|Gepr\\.?|Bearbeitet|Bearb\\.?|Bearbeiter|Freigegeben|Ersteller|Name',
  'Dessin[ée](?: par)?|V[ée]rifi[ée](?: par)?|Approuv[ée](?: par)?|Auteur|Dibujado|Dibuj[óo]|Revisado|Revis[óo]|Aprobado|Aprob[óo]|Proyectista',
  'Disegnato|Disegnatore|Controllato|Verificato|Approvato|Progettista|Desenhou|Desenhado|Verificou|Aprovou|Getekend|Gecontroleerd',
  '설계|제도|작도|검토|심사|승인|확인|담당|책임기술자',
  // what is built, and for whom
  '工事名称?|工事件名|件名|物件名|工事番号|工事場所|建築主|施主|発注者|工程名称|项目名称|項目名稱|子项(?:名称)?|建设单位|建設單位|设计单位|設計單位|设计号|工程编号|项目编号|合同号',
  'PROJECT(?: NO\\.?| NAME| NUMBER| TITLE| #)?|JOB(?: NO\\.?| NUMBER| NAME| #)?|CLIENT|OWNER|CONTRACT(?: NO\\.?)?|LOCATION|ADDRESS|FACILITY',
  '공사명|사업명|과업명|용역명|발주처|시행청',
  // the sheets of a set counted, the pages of a book: which of them it is, not what it is called
  '張號|张号|張次|张次|일련\\s?번호|통번',
  'Projekt(?:-?\\s?Nr\\.?|nummer)?|Bauvorhaben|Bauherr|Auftraggeber|Auftrag(?:s-?\\s?Nr\\.?)?|Objekt|Projet|Affaire|Ma[îi]tre d\'ouvrage|Ma[îi]tre d\'[œo]euvre',
  'Proyecto|Obra|Promotor|Cliente|Progetto|Committente|Projeto|Dono de obra|Opdrachtgever|Projekti?|Best[äa]llare|Byggherre|Inwestor|Obiekt',
  // the state of it
  '訂正|改訂|変更|版次|版本|修改|REV(?:ISIONS?|\\.)?|REV\\.? ?NO\\.?|ISSUE|STATUS|PHASE|STAGE|Index|[ÄA]nderung(?:en)?|Indice|Revisi[óo]n|Revisione|Revis[ãa]o|Wijziging',
  '阶段|階段|设计阶段|專業|专业|图别|圖別|DISCIPLINE|Gewerk|Leistungsphase|Phase|Fase',
]);

/** …and what is as well the head of a column of any list, or stands over a note: no word of a title block more than of these. */
const ELSEWHERE = anyOf([
  // the file it is drawn in, and the rest of a part drawing
  'FILE(?: ?NAME)?|CAD ?FILE|Datei(?:name)?|Fichier|Archivo|ファイル名?|文件名',
  '材質|材料|仕上げ?|質量|质量|重量|数量|投影法|MATERIAL|FINISH|WEIGHT|MASS|QTY|QUANTITY|UNITS?|TOLERANCES?|Werkstoff|Gewicht|Mati[èe]re|Masse',
  'SEAL|STAMP|NOTES?|REMARKS?|備考|摘要|备注|備註|会签|會簽|注册章|出图章',
  // the columns of a list
  '序号|序號|項目|项目|種別|区分|記号|符号|ITEM NO\\.?|SERIAL NO\\.?|S/N|Pos\\.?|Lfd\\.? ?Nr\\.?',
]);

/** A few words and a colon, no figure among them: a word of some block that is none of those above. */
const ASKS = /^\p{L}[\p{L}\s.'’&/-]{1,28}\s?[:：]$/u;

/** A word that says what the text beside it is, with what may stand after it: 「图名:」, „DWG. NO.", 「図面名称（TITLE）」. */
const bare = (text: string) =>
  text
    .normalize('NFKC')
    .replace(/[\s:：.．,、]+$/u, '')
    .replace(/^[\s:：]+/u, '')
    // 「比 例」, 「図 面 名 称」: set apart to fill the cell.
    .replace(/(?<=[\p{Script=Han}\p{Script=Katakana}\p{Script=Hiragana}\p{Script=Hangul}])\s+(?=[\p{Script=Han}\p{Script=Katakana}\p{Script=Hiragana}\p{Script=Hangul}])/gu, '')
    .trim();

/** No such word is longer than this, or has no letter. */
const LONGEST = 40;
const mayBeWord = (text: string) => text.length <= LONGEST + 4 && /\p{L}|№/u.test(text);

const kindOfOne = (text: string, byColon = true): LabelKind | null => {
  if (!mayBeWord(text)) return null;
  const word = bare(text);
  if (word === '' || word.length > LONGEST) return null;
  if (NUMBER.test(word)) return 'number';
  if (TITLE.test(word)) return 'title';
  if (OTHER.test(word) || ELSEWHERE.test(word)) return 'other';
  if (WEAK_NUMBER.test(word)) return 'weakNumber';
  if (WEAK_TITLE.test(word)) return 'weakTitle';
  // „AMENDMENT NUMBER:", „Dessiné par :": whatever ends in a colon says what comes after it, and is not it.
  return byColon && ASKS.test(text.normalize('NFKC').trim()) ? 'other' : null;
};

/** Whether a text is a word that title blocks have, and little else on a sheet: the block is found by these. */
export const isBlockWord = (text: string): boolean => {
  // 「圖號：A06」, „SCALE: 1:100": the word and what is filled in, as one text.
  const filled = /^(.{1,30}?)\s*[:：]\s*\S/u.exec(text);
  if (filled && filled[1]!.length < text.length - 1 && isWordOfBlock(filled[1]!)) return true;
  return isWordOfBlock(text);
};

const isWordOfBlock = (text: string): boolean => {
  if (!mayBeWord(text)) return false;
  const word = bare(text);
  return word !== '' && word.length <= LONGEST && (NUMBER.test(word) || TITLE.test(word) || OTHER.test(word));
};

/** The surer of two readings of one word; of two that say different things, neither is sure. */
export const STRENGTH: Record<LabelKind, number> = { number: 3, title: 3, other: 2, weakNumber: 1, weakTitle: 1 };

/** A word that may be the number of the sheet and one that surely is say the same thing; so with titles. */
export const familyOf = (kind: LabelKind): 'number' | 'title' | 'other' => (kind === 'weakNumber' ? 'number' : kind === 'weakTitle' ? 'title' : kind);

/**
 * What a text of a title block says is filled in beside it; null where it is
 * no such word (and so, maybe, what is filled in). A word in two languages
 * (「图名 DRAWING TITLE」, 「图号:(DWG NO.)」) is one word.
 */
export function labelKind(text: string, byColon = true): LabelKind | null {
  if (!mayBeWord(text)) return null;
  const whole = kindOfOne(text, byColon);
  if (whole) return whole;
  // In two languages: every part of it is such a word.
  const parts = text
    .normalize('NFKC')
    .split(/[()[\]/:：・|]+|\s{2,}|(?<=[\p{Script=Han}\p{Script=Katakana}\p{Script=Hiragana}\p{Script=Hangul}])\s*(?=[A-Za-z])|(?<=[A-Za-z.])\s*(?=[\p{Script=Han}\p{Script=Katakana}\p{Script=Hangul}])/u)
    .map((part) => part.trim())
    .filter((part) => part !== '');
  if (parts.length < 2 || parts.length > 3) return null;
  const kinds = parts.map((part) => kindOfOne(part, byColon));
  if (kinds.some((kind) => kind === null)) return null;
  const [best] = [...(kinds as LabelKind[])].sort((a, b) => STRENGTH[b] - STRENGTH[a]);
  return kinds.every((kind) => familyOf(kind!) === familyOf(best!)) ? best! : 'other';
}

/**
 * A text that is such a word only because it ends in a colon, and by no name
 * it has: 「軽量鉄骨壁下地 ：」 may as well be the first part of a title.
 */
export const isOnlyAsked = (text: string): boolean => labelKind(text) !== null && labelKind(text, false) === null;

/** The word, a colon, and what is filled in. */
const BY_COLON = /^(.{1,30}?)\s*[:：]\s*(\S.*)$/u;

/** A short word, a colon, and figures only: 2/7, 12, „3 de 14". */
const FIGURES_ASKED = /^\p{L}[\p{L}\s.'’&/-]{0,28}\s?[:：]\s*(\d[\d\s/.,-]*(?:\s(?:of|von|de|di|sur|van|av|z)\s\d{1,4})?)$/iu;

/**
 * A text that has such a word and what is filled in after it in one:
 * 「図面番号 A-01」, „SHEET NO: S2.1", 「图号:结施-01」. Null for any other.
 */
export function labelled(text: string): { kind: LabelKind; value: string } | null {
  for (const split of [BY_COLON, /^(\S{1,12}(?: (?:NO\.?|NUMBER|TITLE|NAME|BY))?)\s+(\S.*)$/iu]) {
    const parts = split.exec(text);
    const kind = parts && labelKind(parts[1]!);
    if (!parts || !kind || labelKind(parts[2]!) !== null) continue;
    // „DATA CENTER PLAN", „INDEX OF DRAWINGS": Data is the date in one language, Index the revision in another, and here
    // each is the first word of a title. Without a colon, a word that says something else has a figure after it, or one word.
    const isTitle = kind === 'other' && split !== BY_COLON && /^[\p{Script=Latin}\s.]+$/u.test(parts[1]!) && !/\d/u.test(parts[2]!) && /\S\s+\S/u.test(parts[2]!.trim());
    if (!isTitle) return { kind, value: parts[2]!.trim() };
  }
  // „Id: 2/7", „Folio: 12": whatever the word is, with a colon it says what the figures after it are, and they are no text of their own.
  const asked = FIGURES_ASKED.exec(text.trim());
  return asked ? { kind: 'other', value: asked[1]! } : null;
}
