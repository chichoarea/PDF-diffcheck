import { distinctParts } from '../core/alike';
import { ordinal } from '../core/flow/numbers';
import { shortenLeaders } from '../core/leaders';
import { isSameMark, markNames } from '../core/marks/name';
import { numbersOf } from '../core/notes/numbers';
import { isRestyled, isWhole, type ChangeItem, type ChangePart, type Known } from '../core/report';
import { isFigure } from '../core/tables/grid';
import type { Messages } from '../i18n';
import {
  VALUE,
  asOne,
  cellNames,
  cellPlace,
  changeParts,
  columnOf,
  differ,
  isShortSentence,
  itemParts,
  markText,
  partText,
  pieces,
  wholeTableText,
  widthOf,
  type CellNames,
  type LineParts,
  type Piece,
} from './itemText';
import { whereInTwo, type Placed } from './whereText';

/** What a line of the list has room for. */
export interface Fit {
  /** How wide its text may be… */
  room: number;
  /** …as this measures it. */
  width: (text: string) => number;
  /**
   * In how many items a change of a sentence is found (see countParts): where
   * a line has no room for all of them, one that many items say comes last.
   */
  often?: (change: ChangePart) => number;
}

/** Stands for what is left out. */
const DOTS = '…';
/** …for changes that are not listed: apart from the last that is, which would read as cut short (「- 0.4 pt → -…」). */
const MORE = `\u00a0${DOTS}`;
/** So many items say a change that it is not what this one is about: a name replaced throughout. */
const COMMON = 3;

/**
 * The line the list shows for an item. Where all of it has no room (see
 * itemText), it is cut where that costs the least: what changed stays in
 * sight, and where it is and what is around it give way. Cut at its end, as
 * a line mostly is, 「… → …」 loses the new text, and a value in a table all
 * but the name of its row.
 */
export function listLine(item: ChangeItem, t: Messages, fit: Fit): LineParts {
  const all = itemParts(item, t);
  if (!repeatsItself(item) && fits(all, fit)) return all;
  const { table } = item;
  if (table && (item.target === 'table' || item.target === 'text')) {
    if (item.target === 'table' && table.part === 'row') return wholeRow(item, t, fit);
    if (item.target === 'table' && table.part === 'column') return cutText([all], fit);
    if (item.target === 'table' && table.part === 'table') return wholeTable(item, all, t, fit);
    if (item.target === 'table' && (item.parts?.length ?? 0) > 1) return cellsOfRow(item, item.parts!, t, fit);
    return oneCell(item, t, fit);
  }
  // A mark: what is written in it gives way to what it is.
  if (item.known?.mark) return ofMark(item, item.known.mark, t, fit);
  if (!isWhole(item) && item.parts && item.parts.length > 1) return sentenceParts(item.parts, t, fit);
  // What changed, also of a sentence that is given whole where there is room
  // for it: 「「受注者は、…」を5か所変更」 says nothing of that. One short enough
  // to be read as it was and as it is, below.
  const changes = item.sentence && !isShortSentence(item) ? rewritten(item, t, fit) : null;
  if (changes) return changes;
  const named = item.target === 'header' ? t.item.header : item.target === 'footer' ? t.item.footer : null;
  const renumbered = item.renumbered || numbersOf(item) !== null;
  const words = item.target !== 'stroke' && !renumbered && (!item.sentence || isShortSentence(item));
  if (item.kind === 'changed' && words && !isRestyled(item)) {
    const [before = '', after = ''] = named ? around(named) : [];
    const { body, tail } = change(item.oldValue ?? '', item.newValue ?? '', t, less(fit, before + after));
    return { body: before + body, tail: tail + after };
  }
  if (renumbered) return cutText([{ ...all, tail: '' }], fit);
  // What was done to a long text stays in sight; how much, only where the
  // text is not left without a word for it.
  const lines = [all];
  const now = shortenLeaders(item.newValue ?? '');
  if (item.sentence) lines.push({ body: now, tail: t.item.places(item.count) });
  if (item.kind === 'moved' && item.parts && item.parts.length > 0) {
    const places = t.item.changedPlaces(item.parts.length);
    for (const say of [(value: string) => t.item.movedChanged(value, places), t.item.moved]) {
      const [before = '', after = ''] = around(say);
      lines.push({ body: before + now, tail: after });
    }
  }
  return cutText(lines, fit);
}

/** The line for several items that say the same change: all of it (see changeParts), or cut in the same way. */
export function changeLine(items: readonly ChangeItem[], t: Messages, fit: Fit): LineParts {
  const all = changeParts(items, t);
  if (fits(all, fit)) return all;
  if (items.length > 1 && (isRestyled(items[0]!) || (items[0]!.target === 'stroke' && !items[0]!.known?.mark))) return cutText([all], fit);
  const one = asOne(items);
  // A sentence that changed in many places: what changed, as in all of the line, however short it is.
  return (one.sentence ? rewritten(one, t, fit) : null) ?? listLine(one, t, fit);
}

/**
 * One change of a text, where all of it (see itemParts, with room) is more
 * than there is room for: what changed, with as much around it as there is
 * room for, after where in a table it is. Cut at its end instead, it is the
 * beginning of the old text, which mostly is that of the new one too. `fits`
 * tells of a line whether there is room for it. A mark with a long name keeps
 * what was done to it (see ofMark). Null for anything else.
 */
export function changeToFit(item: ChangeItem, t: Messages, fits: (line: LineParts) => boolean): LineParts | null {
  const { oldValue, newValue } = item;
  const mark = item.known?.mark;
  const text = item.target === 'text' || item.target === 'table';
  if (!mark && (!text || item.kind !== 'changed' || oldValue === null || newValue === null || oldValue === newValue)) return null;
  if (!mark && (item.sentence || item.renumbered || (item.parts?.length ?? 0) > 1 || numbersOf(item))) return null;
  const line = (room: number): LineParts => {
    const fit: Fit = { room, width: widthOf };
    if (mark) return ofMark(item, mark, t, fit, true);
    if (oldValue === null || newValue === null) return { body: '', tail: '' };
    if (!item.table) return change(oldValue, newValue, t, fit);
    // Where it is gives way first: said in few words, and cut to a third of the room; more than that only where what changed leaves it.
    const [all, few] = [cellNames(item, t, true), cellNames(item, t, false)];
    const taken = (names: CellNames) => widthOf(t.item.inTable(cellPlace(names, t), ''));
    const what = change(oldValue, newValue, t, { ...fit, room: room - Math.min(taken(few), room / 3) });
    return inTable(taken(all) <= room - widthOf(what.body + what.tail) ? all : few, what, t, fit);
  };
  const all = itemParts(item, t, { room: true });
  let low = 0;
  let high = Math.ceil(widthOf(all.body + all.tail));
  while (low < high) {
    const middle = Math.ceil((low + high) / 2);
    if (fits(line(middle))) low = middle;
    else high = middle - 1;
  }
  return line(low);
}

/**
 * The names of the row and of the column of a cell, those that its line in
 * the list (see listLine) cuts short or leaves out: for the line under it. Of
 * several cells of a row, their columns, which of 「14 → 13 ／ 40 → 39」 is
 * the total. '' where the line says them, and of anything else.
 */
export function namesLeftOut(item: ChangeItem, line: LineParts, t: Messages): string {
  if (item.table?.part !== 'cell' && item.table?.part !== 'head') return '';
  const said = line.body + line.tail;
  const [row, column] = cellNames(item, t, false);
  const cells = item.target === 'table' && item.parts && item.parts.length > 1 ? item.parts : null;
  const columns = cells ? [...new Set(cells.map((cell) => columnOf(item, cell)))].filter(Boolean).join(t.item.separator) : column;
  if (!cells && said.includes(cellPlace([row, column, row], t))) return '';
  const saysColumn = !cells && row !== '' && said.includes(t.item.cellAt('', column));
  return cellPlace([said.includes(row) ? '' : row, saysColumn ? '' : columns, ''], t);
}

/** The same change in several places of a sentence, or in several cells of a row, is said once, with how many places. */
function repeatsItself(item: ChangeItem): boolean {
  const cells = item.table?.part === 'row' || item.table?.part === 'column';
  return !cells && !isWhole(item) && distinctParts(item).length < (item.parts?.length ?? 0);
}

const fits = ({ body, tail }: LineParts, { room, width }: Fit) => width(body + tail) <= room;

/** The same with less room, by as much as `text` takes. */
const less = (fit: Fit, text: string): Fit => ({ ...fit, room: fit.room - fit.width(text) });

/** What a wording has before a value and after it. */
const around = (say: (value: string) => string): string[] => say(VALUE).split(VALUE);

/** The least that says anything of a text that is cut short: two letters and the dots. */
const least = ({ width }: Fit) => width(`国国${DOTS}`);

/** What only leads on to something is left out with it: a space, a comma, an opening bracket, a sign. */
const LEADING_ON = /(?<=.)[\s\p{Ps}\p{Pi}\p{Pd}\p{Sm}\p{Sc}△▲、，,・·:：/／]+$/u;

/**
 * As much of the beginning of a text as fits, the dots after it included. Not
 * to the middle of a figure, which would be another one then (「6,789…」 for
 * 6,789,996), unless nothing else is there to show.
 */
export function cutToFit(text: string, fits: (start: string) => boolean): string {
  if (fits(text)) return text;
  const letters = [...text];
  const start = (count: number) => letters.slice(0, count).join('').replace(LEADING_ON, '') + DOTS;
  let low = 0;
  let high = letters.length;
  while (low < high) {
    const middle = Math.ceil((low + high) / 2);
    if (fits(start(middle))) low = middle;
    else high = middle - 1;
  }
  const within = (count: number) => inFigure(letters.slice(0, count).join(''), letters.slice(count, count + 2).join(''));
  let whole = low;
  // Set on several lines, less of a text may take one more: they end elsewhere.
  while (whole > 0 && (within(whole) || !fits(start(whole)))) whole--;
  return start(/[\p{L}\p{N}]/u.test(start(whole)) ? whole : low);
}

/** So many letters of a name are kept in any case. */
const LEAST_NAME = 6;

/**
 * Where on its sheet an item is (see whereText), where there may be no room
 * for all of it: what the figure or the note is called is cut short, not
 * what is told of the place in it. That is all that one of the many changes
 * of a figure with a long title differs in from the next.
 */
export function placeToFit(item: Placed, t: Messages, fits: (text: string) => boolean): string {
  const [name, all] = whereInTwo(item, t);
  const letters = [...name];
  if (letters.length <= LEAST_NAME + 1) return all(name);
  const start = cutToFit(name, (some) => fits(all(some)));
  return all([...start].length > LEAST_NAME ? start : letters.slice(0, LEAST_NAME).join('').trimEnd() + DOTS);
}

/** The same on one line. */
const cut = (text: string, { room, width }: Fit) => cutToFit(text, (start) => width(start) <= room);

const inFigure = (before: string, after: string) =>
  (/\d$/.test(before) && /^[.,]?\d/.test(after)) || (/\d[.,]$/.test(before) && /^\d/.test(after));

/** The figure a text begins with, whatever sign is in front of it. */
const figureOf = (text: string | null) => /^[^\p{L}\p{N}]*(\d[\d.,]*)/u.exec(text ?? '')?.[1] ?? '';

/** The first of the lines that leaves its text a word or so, the text cut short; else the last, cut at its end. */
function cutText(lines: readonly LineParts[], fit: Fit): LineParts {
  for (const { body, tail } of lines) {
    const rest = less(fit, tail);
    if (rest.room >= Math.min(fit.width(body), least(fit))) return { body: cut(body, rest), tail };
  }
  const { body, tail } = lines[lines.length - 1]!;
  return { body: cut(body + tail, fit), tail: '' };
}

/** A name in brackets says what of the one it stands under: 「営業利益 <利益率>」. */
const IN_BRACKETS = /^[\p{Ps}<＜]/u;

/**
 * The names of a row cut short: at their end, or where that would leave only
 * the group the row is in (「資産…」 of 「資産の部 事業間取引消去」), what the
 * row itself is called.
 */
function cutRow([row, , own]: CellNames, fit: Fit): string {
  const start = cut(row, fit);
  const outer = row.length - own.length;
  if (start === row || outer <= 0 || start.length - DOTS.length >= outer + 2 || IN_BRACKETS.test(own)) return start;
  return fit.width(DOTS + own) <= fit.room ? DOTS + own : cut(own, fit);
}

/** What was done to a mark stays in sight, and a long name gives way: of two, but for where they are not the same. `whole`: all the sheet says of it is its name. */
function ofMark(item: ChangeItem, mark: NonNullable<Known['mark']>, t: Messages, fit: Fit, whole = false): LineParts {
  const names = markNames(mark, whole);
  if (names.old !== null && names.new !== null && !isSameMark(mark)) {
    const [before = ''] = around((name) => t.item.markChanged(name, ''));
    const { body, tail } = change(names.old, names.new, t, less(fit, before));
    return { body: before + body, tail };
  }
  const [before = '', after = ''] = around((name) => markText({ ...item, known: { ...item.known, mark: { old: mark.old && [name], new: mark.new && [name] } } }, t, whole));
  return cutText([{ body: before + (names.new ?? names.old), tail: after }], fit);
}

/** What changed, after where in a table it is, cut short: or alone, where next to nothing would be left of that. */
function inTable(names: CellNames, what: LineParts, t: Messages, fit: Fit): LineParts {
  const place = cellPlace(names, t);
  const [before = '', after = ''] = around((text) => t.item.inTable('', text));
  const rest = less(fit, before + what.body + what.tail + after);
  if (place === '' || rest.room < Math.min(fit.width(place), least(fit))) return what;
  // A short name of the column stays whole: it is what tells the cells of a
  // row apart. But not where it leaves a letter of the row's: a code in
  // which nothing can be left out (「G-1063」) says which row it is.
  const [row, column] = names;
  const beside = less(rest, t.item.cellAt('', column));
  const short = row !== '' && column !== '' && fit.width(place) > rest.room && beside.room >= least(fit) ? cutRow(names, beside) : '';
  const kept = short !== '' && (short === row || fit.width(short) >= least(fit));
  // Beside the whole name of the row there may be no room for a word of the
  // column's: the row alone then, with no dots after a name that is whole.
  const word = Math.min(fit.width(column), least(fit));
  const alone = !kept && row !== '' && fit.width(row) <= rest.room && less(rest, t.item.cellAt(row, '')).room < word;
  const cutPlace = () => (row !== '' && (column === '' || fit.width(row) > rest.room) ? cutRow(names, rest) : cut(place, rest));
  const said = kept ? t.item.cellAt(short, column) : alone ? row : cutPlace();
  return { body: said + before + what.body, tail: what.tail + after };
}

/**
 * One cell of a table, or text in one. Of a text that changed, what differs
 * is said, and of the rest as much as there is room for: the row it is in,
 * then the column, then the words both texts have. (Two figures have none of
 * these: there a short name of the column tells the cells of a row apart,
 * and the name of the row is cut; see inTable.)
 */
function oneCell(item: ChangeItem, t: Messages, fit: Fit): LineParts {
  const { table: _, ...own } = item;
  const names = cellNames(item, t, false);
  const text = listLine({ ...own, target: 'text' }, t, fit);
  const { oldValue, newValue } = item;
  const replaced = item.kind === 'changed' && oldValue !== null && newValue !== null && oldValue !== newValue;
  if (!replaced || isWhole(item) || (item.parts?.length ?? 0) > 1 || numbersOf(item)) return inTable(names, text, t, fit);
  const [row, column] = names;
  const name = row || column;
  const after = (place: string, what: (fit: Fit) => LineParts): LineParts => {
    const [before = '', end = ''] = around((value) => t.item.inTable(place, value));
    const { body, tail } = what(less(fit, before + end));
    return { body: before + body, tail: tail + end };
  };
  const changed = (room: Fit) => change(oldValue, newValue, t, room);
  const [differs, bare] = [leastOf(oldValue, newValue, t), leastOf(oldValue, newValue, t, '')];
  const both = cellPlace(names, t);
  if (name === '') return text;
  if (fits(after(both, () => differs), fit)) return after(both, changed);
  if (differs.body === t.item.changed(oldValue, newValue)) {
    const beside = inTable(names, text, t, fit);
    if (beside !== text) return beside;
  }
  if (fits(after(name, () => differs), fit)) return after(name, changed);
  if (fits(after(name, () => bare), fit)) return after(name, () => bare);
  const beside = inTable(names, differs, t, fit);
  if (beside !== differs && fits(beside, fit)) return beside;
  // The change is cut for a short name, but no figure of it.
  if (fit.width(t.item.inTable(name, '')) <= fit.room / 3) {
    const line = after(name, changed);
    if ([oldValue, newValue].every((value) => line.body.includes(figureOf(value)))) return line;
  }
  return text;
}

/**
 * A whole table: its name is cut short, not what was done to it. Less room
 * than that (beside how many pages it is on): how many of its cells changed
 * is left out, then its name.
 */
function wholeTable(item: ChangeItem, all: LineParts, t: Messages, fit: Fit): LineParts {
  const [before = '', after = ''] = around((name) => wholeTableText(item, name, t, false));
  const name = all.body.slice(before.length);
  for (const tail of [all.tail, after]) {
    const rest = less(fit, before + tail);
    if (rest.room >= Math.min(fit.width(name), least(fit))) return { body: before + cut(name, rest), tail };
  }
  return cutText([{ body: before + DOTS, tail: after }], fit);
}

/**
 * A row put in or taken out, its values one after the other: from the one
 * that is its name, where others stand before it (a group of rows, a number).
 */
function wholeRow(item: ChangeItem, t: Messages, fit: Fit): LineParts {
  const values = item.newValue ?? item.oldValue ?? '';
  const from = values.indexOf((item.table!.rowShort ?? item.table!.row)[0] ?? '');
  const say = item.kind === 'added' ? t.item.rowAdded : t.item.rowRemoved;
  return cutText([{ body: say(values.slice(Math.max(from, 0))), tail: '' }], fit);
}

/**
 * Several cells of one row, in the order they stand (the first is its main
 * figure, however many other items say it as well): which row it is, and all
 * of the changes; or one, and in which column that is, which alone would
 * pass for the total; or as many as have room; or what differs in the first.
 * Where that is a sum, too long for the line, a figure that changed by itself
 * says more than what differs in it: that is mostly what it comes to. How
 * many there are is said only where that leaves room for it. Then the name of
 * the row is cut; and last, the changes are left out. Of the header, what
 * changed: that it is the header names no row.
 */
function cellsOfRow(item: ChangeItem, parts: readonly ChangePart[], t: Messages, fit: Fit): LineParts {
  const own: Fit = { ...fit, often: undefined };
  const head = item.table!.part === 'head';
  const [row, , called] = cellNames(item, t, false);
  if (row === '') return sentenceParts(parts, t, own);
  const after = (place: string, what: LineParts): LineParts => {
    const [before = '', end = ''] = around((value) => t.item.inTable(place, value));
    return { body: before + what.body, tail: what.tail + end };
  };
  const each = distinctParts({ parts });
  const all = after(row, saying(parts, each, new Set(each), t, false));
  if (fits(all, own)) return all;

  const [first, ...others] = tellingFirst(each, own) as [ChangePart, ...ChangePart[]];
  const { oldValue, newValue } = first;
  const isFigures = (values: readonly (string | null)[]) => values.every((value) => value !== null && isFigure(value));
  const valuesOf = (change: ChangePart) => [change.oldValue, change.newValue];
  const isSum = !head && oldValue !== null && newValue !== null && !isFigures([oldValue, newValue]) && isFigures(differing(oldValue, newValue));
  const figure = isSum ? others.find((change) => isFigures(valuesOf(change))) : undefined;
  // The same may be in several columns: the name of one leaves room for it where that of another does not.
  const figures = figure ? parts.filter((part) => part.oldValue === figure.oldValue && part.newValue === figure.newValue) : [];
  const one = (counted: boolean, text?: string) => saying(parts, each, new Set([first]), t, counted, text);
  const least = (dots = DOTS) => (oldValue !== null && newValue !== null ? leastOf(oldValue, newValue, t, dots).body : partText(first, t));
  /** What differs in the first, and as much around it as there is room for. */
  const differs = (place: string, counted: boolean): LineParts | null => {
    const { body, tail } = after(place, one(counted, ''));
    const room = less(own, body + tail);
    if (room.width(least()) > room.room) return null;
    const what = part(first, t, room);
    return after(place, one(counted, what.body + what.tail));
  };
  const several = (counted: boolean): LineParts | null => {
    const changes = wholeParts(parts, t, less(own, t.item.inTable(row, '')), counted);
    return changes && after(row, changes);
  };
  const column = columnOf(item, first);
  const cell = t.item.cellAt(row, column);
  const inColumn = (change: ChangePart, counted: boolean) => {
    const place = columnOf(item, change);
    return place === '' ? null : after(t.item.cellAt(row, place), one(counted, partText(change, t)));
  };
  const lines = [
    inColumn(first, true),
    inColumn(first, false),
    ...figures.map((change) => inColumn(change, true)),
    ...figures.map((change) => inColumn(change, false)),
    ...(column === '' || head ? [] : [differs(cell, true), differs(cell, false)]),
    several(true),
    several(false),
    // All of them, and that one is in several cells is left to the page.
    after(row, { body: saying(parts, each, new Set(each), t, false).body, tail: '' }),
    ...(figure ? [after(row, one(true, partText(figure, t))), after(row, one(false, partText(figure, t)))] : []),
    ...(head ? [] : [differs(row, true), differs(row, false), after(row, one(false, least('')))]),
  ];
  const line = lines.find((line) => line !== null && fits(line, own));
  if (line) return line;
  if (head) return sentenceParts(parts, t, own);
  for (const change of [one(false), one(false, least(''))]) {
    const cutName = inTable([row, '', called], change, t, own);
    if (cutName !== change) return cutName;
  }
  // The change is cut for a short name, but no figure of it.
  if (own.width(t.item.inTable(row, '')) <= own.room / 3) {
    const { body, tail } = part(first, t, less(own, t.item.inTable(row, '') + MORE));
    if ([oldValue, newValue].every((value) => body.includes(figureOf(value)))) return after(row, one(false, body + tail));
  }
  return cutText([{ body: row, tail: t.item.places(parts.length) }], own);
}

/**
 * What changed in a sentence that is given whole; null where none of it
 * tells anything, and how the sentence begins is more to go by. That its
 * number is another one (「6.8 → 6.7」) comes last.
 */
function rewritten(item: ChangeItem, t: Messages, fit: Fit): LineParts | null {
  const parts = item.parts ?? [];
  const number = parts.slice(0, 1).filter((part) => isNumberOf(item.oldValue, part.oldValue) && isNumberOf(item.newValue, part.newValue));
  const others = parts.slice(number.length);
  return others.some((part) => telling(part, fit) <= 1) ? sentenceParts([...others, ...number], t, fit) : null;
}

/** Whether what a sentence begins with is only its number in a list, or as a clause: 「(2)」, 「6.7」. */
const isNumberOf = (sentence: string | null, text: string | null) =>
  text !== null && sentence?.startsWith(text) === true && ordinal(text.replace(/^[(（[［]|[)）\]］.．、]+$/gu, '')) !== null;

/**
 * The changes of a sentence, or of a row with no name: as many as have room,
 * and how many there are; or without that; or the one to say, cut short.
 */
function sentenceParts(parts: readonly ChangePart[], t: Messages, fit: Fit): LineParts {
  const changes = wholeParts(parts, t, fit) ?? wholeParts(parts, t, fit, false);
  if (changes) return changes;
  const one = tellingFirst(parts, fit)[0]!;
  const count = t.item.places(parts.length);
  // The dots that say that some are not listed: where this one is cut short at its end, they stand there already.
  const alone = part(one, t, less(fit, count));
  const first = alone.tail === '' && alone.body.endsWith(DOTS) ? alone : part(one, t, less(fit, MORE + count));
  const more = first.tail === '' && first.body.endsWith(DOTS) ? '' : MORE;
  return { body: first.body, tail: first.tail + more + count };
}

/**
 * Some of the changes (`said`, of `each` that differs from the others) one
 * after the other, as they stand (or as `text` writes them), the dots where
 * there are more, and how many there are, if `counted`; where all are said,
 * but some of them once for several places, in any case.
 */
function saying(
  parts: readonly ChangePart[],
  each: readonly ChangePart[],
  said: ReadonlySet<ChangePart>,
  t: Messages,
  counted: boolean,
  text = each
    .filter((one) => said.has(one))
    .map((one) => shortenLeaders(partText(one, t)))
    .join(t.item.separator),
): LineParts {
  const all = said.size === each.length;
  return { body: text + (all ? '' : MORE), tail: counted || (all && each.length < parts.length) ? t.item.places(parts.length) : '' };
}

/** As many of the changes as there is room for in full (see saying); null if there is room for none. */
function wholeParts(parts: readonly ChangePart[], t: Messages, fit: Fit, counted = true): LineParts | null {
  const each = distinctParts({ parts });
  const said = new Set<ChangePart>();
  for (const one of tellingFirst(each, fit)) {
    said.add(one);
    if (fits(saying(parts, each, said, t, counted), fit)) continue;
    said.delete(one);
    break;
  }
  return said.size > 0 ? saying(parts, each, said, t, counted) : null;
}

/**
 * A figure, or more than a letter or two: 「的」 taken out, or 「c → b」, says
 * little of what changed. But one that says whether something has to be done
 * does (「应」 become 「宜」), and a 「不」.
 */
const WORD = /\p{N}|[应應宜可须須必不未无無非禁]|[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]{2}|\p{L}{3}/u;
const ARTICLE = /^\s*(?:an?|the)\s*$/i;

/**
 * How little a change tells of the item it is of, by what differs in it: 0,
 * what others do not say; 1, what many say; 2, a letter; 3, dots or commas alone.
 */
function telling(part: ChangePart, { often = () => 1 }: Fit): 0 | 1 | 2 | 3 {
  const [a, b] = [pieces(part.oldValue ?? ''), pieces(part.newValue ?? '')];
  const { head, tail } = differ(a, b);
  const values = [middle(a, head, tail), middle(b, head, tail)];
  if (values.some((value) => WORD.test(value) && !ARTICLE.test(value))) return often(part) < COMMON ? 0 : 1;
  return values.some((value) => /[\p{L}\p{N}]/u.test(value)) ? 2 : 3;
}

/** The changes as they come, but last those that tell little of this item. */
const tellingFirst = (parts: readonly ChangePart[], fit: Fit): ChangePart[] =>
  parts
    .map((part) => ({ part, little: telling(part, fit) }))
    .sort((a, b) => a.little - b.little)
    .map(({ part }) => part);

/** One change of a sentence, in the room there is. */
function part({ oldValue, newValue }: ChangePart, t: Messages, fit: Fit): LineParts {
  if (oldValue !== null && newValue !== null) return change(oldValue, newValue, t, fit);
  return done(newValue === null ? t.item.removed : t.item.added, newValue ?? oldValue ?? '', fit);
}

/** What was done to a text (「…」追加), the text cut short. */
function done(say: (value: string) => string, value: string, fit: Fit): LineParts {
  const [before = '', after = ''] = around(say);
  return cutText([{ body: before + shortenLeaders(value), tail: after }], fit);
}

/** A sign or a unit: right against a figure, it is part of it (「△13.1」, 「31.2%」). */
const SIGN = /^[\p{S}\p{Pd}%‰]+$/u;

/**
 * Two versions of a text, piece by piece: how many at the start, and at the
 * end, are the same in both and may be left out; or what was only put in or
 * taken out of it, where that is a word.
 */
function parted(oldValue: string, newValue: string) {
  const [before, now] = [shortenLeaders(oldValue), shortenLeaders(newValue)];
  const [a, b] = [pieces(before), pieces(now)];
  let { head, tail } = differ(a, b);
  const [taken, put] = [middle(a, head, tail), middle(b, head, tail)];
  const only =
    taken === '' && hasWord(b, head, tail)
      ? { kind: 'added' as const, text: put }
      : put === '' && hasWord(a, head, tail)
        ? { kind: 'removed' as const, text: taken }
        : null;
  // A sign goes with its figure; not what stands between two (「2026-08-05」).
  while (SIGN.test(a[head - 1]?.text ?? '') && !/\d$/u.test(a[head - 2]?.text ?? '')) head--;
  while (SIGN.test(a[a.length - tail]?.text ?? '') && !/^\d/u.test(a[a.length - tail + 1]?.text ?? '')) tail--;
  return { before, now, a, b, head, tail, only };
}

/**
 * What of a text is not in the one that took its place, with dots for the
 * rest: beside a long new text the old value is told by that. Null where it
 * is all of the text, or nothing.
 */
export function oldPart(oldValue: string, newValue: string): string | null {
  const { a, head, tail } = parted(oldValue, newValue);
  const text = middle(a, head, tail);
  return text === '' || head + tail === 0 ? null : (head > 0 ? DOTS : '') + text + (tail > 0 ? DOTS : '');
}

/** What only the one of two versions of a text has, and what only the other. */
function differing(oldValue: string, newValue: string): [string, string] {
  const { a, b, head, tail } = parted(oldValue, newValue);
  return [middle(a, head, tail), middle(b, head, tail)];
}

/** What differs between two versions of a text, nothing of it cut, `dots` for what is left out before and after. */
function leastOf(oldValue: string, newValue: string, t: Messages, dots = DOTS): LineParts {
  const { a, b, head, tail, only } = parted(oldValue, newValue);
  if (only) return { body: t.item[only.kind](only.text), tail: '' };
  const side = (line: readonly Piece[]) => (head > 0 ? dots : '') + middle(line, head, tail) + (tail > 0 ? dots : '');
  return { body: t.item.changed(side(a), side(b)), tail: '' };
}

/**
 * One text put in another's place: what differs, and as much of the words
 * around it as there is room for. Words that were only put in or taken out
 * are said so.
 */
function change(oldValue: string, newValue: string, t: Messages, fit: Fit): LineParts {
  const { before, now, a, b, only, ...same } = parted(oldValue, newValue);
  const all: LineParts = { body: t.item.changed(before, now), tail: '' };
  if (fits(all, fit)) return all;
  if (only) return done(t.item[only.kind], only.text, fit);
  let { head, tail } = same;

  const side = (line: readonly Piece[], head: number, tail: number) =>
    (head > 0 ? DOTS : '') + middle(line, head, tail) + (tail > 0 ? DOTS : '');
  const line = (head: number, tail: number): LineParts => ({ body: t.item.changed(side(a, head, tail), side(b, head, tail)), tail: '' });
  if (fits(line(head, tail), fit)) {
    const wordAfter = () => {
      const next = tail - toWord(a, a.length - tail, 1);
      return next < tail && fits(line(head, next), fit) && ((tail = next), true);
    };
    const wordBefore = () => {
      const next = head - toWord(a, head - 1, -1);
      return next < head && fits(line(next, tail), fit) && ((head = next), true);
    };
    // The word after it, which is often its unit; then those before it,
    // which name it; then more of what comes after.
    wordAfter();
    while (wordBefore());
    while (wordAfter());
    return line(head, tail);
  }
  // Too long even so: half of the line each, and the longer what the shorter leaves.
  const rest = less(fit, t.item.changed('', '')).room;
  const halves = (from: string, to: string): [string, string] => {
    const first = cut(from, { ...fit, room: Math.max(rest / 2, rest - fit.width(to)) });
    return [first, cut(to, { ...fit, room: rest - fit.width(first) })];
  };
  const [from, to] = [side(a, head, 0), side(b, head, 0)];
  let both = halves(from, to);
  // Two long words that begin alike: from where they part.
  if (both[0] === both[1]) both = halves(...fromWhereTheyPart(from, to));
  return { body: t.item.changed(...both), tail: '' };
}

const middle = (line: readonly Piece[], head: number, tail: number) =>
  line
    .slice(head, line.length - tail)
    .map(({ text }) => text)
    .join('')
    .trim();

const hasWord = (line: readonly Piece[], head: number, tail: number) => line.slice(head, line.length - tail).some(({ word }) => word);

/**
 * How many pieces there are from this one to the next word, that included,
 * or to the end of the line. Not to a particle or the end of a verb (「は」,
 * 「べ」): those say nothing without the word they are of.
 */
function toWord(line: readonly Piece[], from: number, step: 1 | -1): number {
  let count = 0;
  for (let at = from; line[at]; at += step) {
    count++;
    if (line[at]!.word && !/^\p{Script=Hiragana}+$/u.test(line[at]!.text)) break;
  }
  return count;
}

function fromWhereTheyPart(a: string, b: string): [string, string] {
  const [one, other] = [[...a], [...b]];
  let same = 0;
  while (same < one.length && one[same] === other[same]) same++;
  return [DOTS + one.slice(same).join(''), DOTS + other.slice(same).join('')];
}
