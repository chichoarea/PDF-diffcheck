import { describe, expect, it } from 'vitest';
import { isBlockWord, isOnlyAsked, labelKind, labelled } from './sheetLabels';

describe('labelKind', () => {
  it('knows the words for the number of a sheet in many languages', () => {
    for (const word of ['図面番号', '図番', '图号', '圖號', 'DWG NO.', 'DWG. NO.', 'Drawing Number', 'SHEET NO', 'Sheet Number', 'Zeichnungsnummer', 'Plan-Nr.', 'N° de plan', 'Nº de plano', 'Tavola n.', 'Tekeningnummer', 'Ritningsnummer', 'Nr rysunku', '도면번호'])
      expect(labelKind(word), word).toBe('number');
  });

  it('knows the words for its title', () => {
    for (const word of ['図面名称', '図面名', '図名', '图名', '圖名', '图纸名称', 'SHEET TITLE', 'Drawing Title', 'PART NAME', 'Benennung', 'Planinhalt', 'Titre du plan', 'Título del plano', 'Titolo tavola', 'Nazwa rysunku', '도면명'])
      expect(labelKind(word), word).toBe('title');
  });

  it('takes a word that may mean something else for a weak one', () => {
    for (const word of ['No.', 'NO', '番号', 'SHEET', 'Blatt', 'DRAWING']) expect(labelKind(word), word).toBe('weakNumber');
    for (const word of ['TITLE', 'ITEMS', '名称', 'Bezeichnung', 'Désignation', 'DESCRIPTION']) expect(labelKind(word), word).toBe('weakTitle');
  });

  it('knows what else a title block has, so that it is not taken for either', () => {
    for (const word of ['縮尺', '比例', 'SCALE', 'Maßstab', 'Échelle', 'DATE', '日付', 'DRAWN BY', '設計', '审核', '工事名称', '工程名称', 'PROJECT NO.', 'JOB NUMBER', 'REV', 'Projekt-Nr.', 'Datum', 'CLIENT', 'MATERIAL', '備考'])
      expect(labelKind(word), word).toBe('other');
  });

  it('reads past the marks after a word and the spaces that fill a cell', () => {
    expect(labelKind('图名:')).toBe('title');
    expect(labelKind('図面番号：')).toBe('number');
    expect(labelKind('比 例')).toBe('other');
    expect(labelKind('図 面 名 称')).toBe('title');
    expect(labelKind('ＤＷＧ　ＮＯ．')).toBe('number');
  });

  it('takes a word in two languages for one word', () => {
    expect(labelKind('图名:(DRAWING TITLE)')).toBe('title');
    expect(labelKind('图号 DWG NO.')).toBe('number');
    expect(labelKind('設計 DESIGNED BY')).toBe('other');
    expect(labelKind('図面名称（TITLE）')).toBe('title');
    // The number of the project is none of the sheet, whatever stands beside it.
    expect(labelKind('设计号:(PROJECT NO.)')).toBe('other');
  });

  it('is null for what is filled in', () => {
    for (const text of ['A-101', '1階平面図', 'ROOF FRAMING PLAN', '1:100', '2024.03.01', 'PLAN', 'S2.1', '', '建施-04']) expect(labelKind(text), text).toBeNull();
  });
  it('knows the words of Korean blocks, the letters of which are set apart, and the number of a document', () => {
    for (const text of ['도면번호', '도 면 번 호', 'Document Number', 'DOC. NO.']) expect(labelKind(text), text).toBe('number');
    for (const text of ['도면명', '도 면 명']) expect(labelKind(text), text).toBe('title');
    // The sheets counted through a set: which of them, not what it is called.
    for (const text of ['일련번호', '張號']) expect(labelKind(text), text).toBe('other');
  });

  it('takes a few words that end in a colon for a word of some block', () => {
    for (const text of ['AMENDMENT NUMBER:', 'Dessiné par :', 'Border colour:', 'Id:']) expect(labelKind(text), text).toBe('other');
    for (const text of ['NOTE 6:', 'A-101:', 'The contractor shall check all dimensions on site:']) expect(labelKind(text), text).toBeNull();
  });

  it('knows a word that is one only by its colon from those it has by name', () => {
    expect(isOnlyAsked('軽量鉄骨壁下地 ：')).toBe(true);
    expect(isOnlyAsked('Border colour:')).toBe(true);
    for (const text of ['SCALE:', '図面名称：', 'DRAWN BY:', '1階平面図']) expect(isOnlyAsked(text), text).toBe(false);
  });
});

describe('labelled', () => {
  it('splits a text that has the word and what is filled in', () => {
    expect(labelled('SHEET NO: S2.1')).toEqual({ kind: 'number', value: 'S2.1' });
    expect(labelled('图号:结施-01')).toEqual({ kind: 'number', value: '结施-01' });
    expect(labelled('図面番号 A-01')).toEqual({ kind: 'number', value: 'A-01' });
    expect(labelled('SCALE 1:100')).toEqual({ kind: 'other', value: '1:100' });
    expect(labelled('TITLE: GROUND FLOOR PLAN')).toEqual({ kind: 'weakTitle', value: 'GROUND FLOOR PLAN' });
  });

  it('takes any short word with a colon and figures after it for a word and what is filled in', () => {
    expect(labelled('Id: 2/7')).toEqual({ kind: 'other', value: '2/7' });
    expect(labelled('Folio: 12')).toEqual({ kind: 'other', value: '12' });
    expect(labelled('Hoja: 3 de 14')).toEqual({ kind: 'other', value: '3 de 14' });
    // Words after it, and no word of a block before it: that may be a title, and stays whole.
    expect(labelled('B1: PLAN')).toBeNull();
    expect(labelled('LEVEL 2: PLAN')).toBeNull();
  });

  it('does not cut the first word off a title because it is a word of a block in another language', () => {
    // Data is the date in Italian, Index the revision in German.
    expect(labelled('DATA CENTER FIRE ALARM PLAN')).toBeNull();
    expect(labelled('INDEX OF DRAWINGS')).toBeNull();
    // A figure after it, or one word: what is filled in.
    expect(labelled('DATA 12/03/2024')).toEqual({ kind: 'other', value: '12/03/2024' });
    expect(labelled('DRAWN KM')).toEqual({ kind: 'other', value: 'KM' });
    // With a colon it is a word and what it asks for, whatever that is.
    expect(labelled('PROJECT: House on the hill')).toEqual({ kind: 'other', value: 'House on the hill' });
  });

  it('is null for a text without such a word, and for two such words', () => {
    expect(labelled('ROOF FRAMING PLAN')).toBeNull();
    expect(labelled('GROUND FLOOR: PLAN')).toBeNull();
    expect(labelled('DATE: SCALE')).toBeNull();
  });
});

describe('isBlockWord', () => {
  it('is true of the words a title block is found by, not of the heads of any list', () => {
    expect(isBlockWord('Zeichnungsnummer')).toBe(true);
    expect(isBlockWord('Maßstab')).toBe(true);
    expect(isBlockWord('備考')).toBe(false);
    expect(isBlockWord('MATERIAL')).toBe(false);
    expect(isBlockWord('TITLE')).toBe(false);
  });

  it('is true of such a word with what is filled in after it in one text', () => {
    for (const text of ['圖號：A06', 'SCALE: 1:100', '比例尺:1/50', 'DWG NO: S-201']) expect(isBlockWord(text), text).toBe(true);
    for (const text of ['NOTE: see sheet A06', 'A06: 道路排水', '10:30']) expect(isBlockWord(text), text).toBe(false);
  });
});
