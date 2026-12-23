// Notes of the unit the figures of a table are in, beside its title or in
// place of one.

/** 「(単位:百万円)」, 「(Unit: €)」; not a title that has the word, 「Unit prices 2026」. */
const UNIT = /^[(（[［]?\s*(?:単位|单位|units?\s*(?:[:：)）\]］]|in\b|$))/iu;

/** 「(億円)」, 「(千台)」, 「(mm)」: the unit itself, in brackets alone. */
const BRACKETED =
  /^[(（[［]\s*(?:十億|百億|億|亿|百万|千万|万|千)?\s*(?:円|元|ドル|美元|欧元|US\$|[$€£¥%％]|台|人|件|個|个|mm|cm|m|kg|t)\s*[)）\]］]$/iu;

/** Whether a text over a table says only what its figures are in. */
export const isUnitNote = (text: string): boolean => UNIT.test(text) || BRACKETED.test(text.trim());

const UNIT_NOTE = /[(（[［]\s*(?:単位|单位|units?\s*(?:[:：]|in\b))[^)）\]］]*[)）\]］]/iu;

/** The note of the unit in the text of a cell (「科目 (単位：億円)」); null where there is none. */
export const unitNoteIn = (text: string): string | null => UNIT_NOTE.exec(text)?.[0] ?? null;

/** One at the end of a title, in brackets or not. */
const UNIT_AFTER = /\s*(?:[(（[［]\s*(?:単位|单位|units?\s*(?:[:：]|in\b))[^)）\]］]*[)）\]］]|(?:単位|单位)\s*[:：]?\s*[A-Za-zμ°℃%％][\w/·.²³%-]*)\s*$/iu;

/**
 * A title without what is noted after it, the unit of the figures and what
 * follows a 「※」: 「吹出口・吸込口」 of 「吹出口・吸込口 単位 mm」. '' of nothing
 * but a unit.
 */
export const bareTitle = (title: string): string => title.replace(/(?<=\S)\s*※.*$/su, '').replace(UNIT_AFTER, '').trim();
