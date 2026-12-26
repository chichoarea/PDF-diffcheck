import { distinctParts } from '../core/alike';
import { isCjk } from '../core/flow/runs';
import { shortenLeaders } from '../core/leaders';
import { isSameMark, markNames } from '../core/marks/name';
import { numbersOf } from '../core/notes/numbers';
import { keyOf } from '../core/tables/align';
import { isUnitNote } from '../core/tables/unit';
import { isRestyled, isWhole, styleChange, type ChangeItem, type ChangeKind, type ChangePart } from '../core/report';
import type { Messages } from '../i18n';
import { searchKey } from '../state/listFilter';
import { whereText } from './whereText';

// A part this short says little on its own: it is shown with a word next to it.
const SHORT = 4;
// Words that stand right against the part are shown with it, up to this many characters.
const GLUED = 12;

// Words as the browser tells them apart, which also works where no spaces
// divide them. The language is fixed, as in the comparison itself.
const segmenter = new Intl.Segmenter('en', { granularity: 'word' });

export interface Piece {
  text: string;
  /** A word or a number; not a space, a bracket or a stop. */
  word: boolean;
}

export const pieces = (value: string): Piece[] =>
  [...segmenter.segment(value)].map(({ segment, isWordLike }) => ({ text: segment, word: isWordLike === true }));

/** How many pieces two texts have in common at the start, and of the rest at the end. */
export function differ(a: readonly Piece[], b: readonly Piece[]): { head: number; tail: number } {
  const shorter = Math.min(a.length, b.length);
  let head = 0;
  while (head < shorter && a[head]!.text === b[head]!.text) head++;
  let tail = 0;
  while (tail < shorter - head && a[a.length - 1 - tail]!.text === b[b.length - 1 - tail]!.text) tail++;
  return { head, tail };
}

/**
 * The part of two versions of a line that differs: what both begin and end
 * with is left out, but not the words the part stands right against. A
 * header reads 「令和4年版 → 令和7年版」 then, not the whole line twice, nor
 * 「4 → 7」.
 */
export function changedPart(oldValue: string, newValue: string): [old: string, now: string] {
  const a = pieces(oldValue);
  const b = pieces(newValue);
  let { head, tail } = differ(a, b);

  /** How many more pieces to take in before (-1) or after (+1) the part: words up to a space or a bracket. */
  const run = (from: number, step: 1 | -1): number => {
    let count = 0;
    let room = GLUED;
    for (let at = from; a[at]?.word && (room -= a[at]!.text.length) >= 0; at += step) count++;
    return count;
  };
  head -= run(head - 1, -1);
  tail -= run(a.length - tail, 1);

  const part = (line: Piece[]) =>
    line
      .slice(head, line.length - tail)
      .map((piece) => piece.text)
      .join('')
      .trim();
  if (part(a).length < SHORT || part(b).length < SHORT) {
    // Still next to nothing: with the word after the space (「2nd edition」),
    // or else the one before it (「Draft 2」).
    const space = (at: number) => a[at] !== undefined && a[at]!.text.trim() === '';
    const after = a.length - tail;
    const before = head - 1;
    if (space(after) && run(after + 1, 1) > 0) tail -= 1 + run(after + 1, 1);
    else if (space(before) && run(before - 1, -1) > 0) head -= 1 + run(before - 1, -1);
  }
  return [part(a), part(b)];
}

/** The one line the list shows for an item: the conclusion, not the data. */
export function itemText(item: ChangeItem, t: Messages, options: ItemTextOptions = {}): string {
  const { body, tail } = itemParts(item, t, options);
  return body + tail;
}

/**
 * Several items that say the same change (see tallyChanges) as one: all of
 * their lines together, or the first of them without where in a table it is.
 */
export function asOne(items: readonly ChangeItem[]): ChangeItem {
  const first = items[0]!;
  if (items.length === 1) return first;
  const part = first.table?.part;
  if (!first.table || first.kind === 'moved' || part === 'row' || part === 'column' || part === 'table') return first;
  const { table: _, ...text } = first;
  return { ...text, target: 'text' };
}

/**
 * The one line for such items, in the parts it is cut short by (see
 * itemParts): what changed; a single one as the bar has it.
 */
export function changeParts(items: readonly ChangeItem[], t: Messages): LineParts {
  const first = items[0]!;
  if (items.length > 1 && isRestyled(first)) {
    const look = styleChange(first);
    const text = look ? t.item.restyledTo(look) : t.item.restyledWay(null);
    return { body: text.charAt(0).toUpperCase() + text.slice(1), tail: '' };
  }
  // Beside how many items there are, no second number.
  if (items.length > 1 && first.figure) return { body: t.item.figureMoved(null), tail: '' };
  if (items.length > 1 && first.target === 'stroke' && !first.known?.mark) return { body: strokesText(first.kind, null, t), tail: '' };
  const one = asOne(items);
  const parts = distinctParts(one);
  if (parts.length > 0 && !isMovedOrRow(one)) {
    // Each change once, beside how many items there are; of one item, with how many places it is in.
    const body = shortenLeaders(partsLine(parts, t));
    if (items.length > 1) return { body, tail: '' };
    if (!one.table && parts.length < one.parts!.length) return { body, tail: t.item.places(one.parts!.length) };
  }
  return itemParts(one, t, { room: true });
}

/** Its parts are not changes one beside the other, but what changed on the way, new numbers, or cells. */
const isMovedOrRow = (item: ChangeItem) => item.kind === 'moved' || item.renumbered === true || item.target === 'table';

/** …and as one. */
export function changeText(items: readonly ChangeItem[], t: Messages): string {
  const { body, tail } = changeParts(items, t);
  return body + tail;
}

/** One change of a sentence, as the list writes it. */
export const partText = (part: ChangePart, t: Messages) =>
  part.oldValue !== null && part.newValue !== null
    ? t.item.changed(part.oldValue, part.newValue)
    : part.newValue !== null
      ? t.item.added(part.newValue)
      : t.item.removed(part.oldValue ?? '');

/** The changes of a sentence one after the other. */
const partsLine = (parts: readonly ChangePart[], t: Messages) =>
  parts.map((part) => partText(part, t)).join(t.item.separator);

/** The names of a row or a column of a table, from the outer one in, as one. */
export const tableNames = (names: readonly string[] | undefined) => (names ?? []).join(' ');

/**
 * Each cell of a row of a table that changed, with the names of its column.
 * `short`: as many as tell the column apart, and of those not the first ones
 * the cell before gave already (「第4四半期 実績 1,119 → 671 ／ 増減 △533 →
 * △981」). `bare`: without them, as a line of the list has room for: the
 * row, and what changed in it; which cells, the page shows.
 */
const cellParts = (item: ChangeItem, t: Messages, short: boolean, bare = false) => {
  const parts = item.parts ?? [];
  const head = item.table?.part === 'head';
  const namesOf = (part: ChangePart) => (short ? (part.short ?? part.column ?? []) : (part.column ?? []));
  return parts.map((part, n) => {
    if (bare) return partText(part, t);
    const all = head ? overIt(namesOf(part), part) : namesOf(part);
    // Of a heading, what it is called now is the change itself, and said with it.
    const names = n > 0 && short ? unsaid(all, namesOf(parts[n - 1]!), head) : all;
    return names.length > 0 ? t.item.cellPart(tableNames(names), partText(part, t)) : partText(part, t);
  });
};

/**
 * Of the names of a cell's column, those the cell before did not give just
 * now. The last is its own and always said, but for a heading that goes over
 * both (`all`: or where all of them may have been said).
 */
function unsaid(names: readonly string[], before: readonly string[], all = false): readonly string[] {
  const own = all || (names.length === before.length && names.every((name, n) => name === before[n])) ? 0 : 1;
  let same = 0;
  while (same < names.length - own && same < before.length - own && names[same] === before[same]) same++;
  return names.slice(same);
}

/** The column of one of the cells of a row that changed, by as few names as tell it apart; of the header, what stands over that heading. */
export function columnOf(item: ChangeItem, cell: ChangePart): string {
  const names = cell.short ?? cell.column ?? [];
  return tableNames(item.table?.part === 'head' ? overIt(names, cell) : names);
}

/** Of the names of a column whose heading changed, those over that heading: what it is called now, or was, is the change itself. */
function overIt(names: readonly string[], { oldValue, newValue }: ChangePart): string[] {
  const bare = (text: string) => text.replace(/\s+/gu, '');
  const own = [oldValue, newValue].flatMap((value) => (value === null ? [] : [bare(value)]));
  const from = names.findIndex((_, n) => own.includes(bare(names.slice(n).join(''))));
  return names.slice(0, from < 0 ? names.length : from);
}

/**
 * The names of the row of a table an item is in, else its number, else
 * none: in a line of the list as few as tell it from the other rows, where
 * there is `room` all of them.
 */
const rowName = (item: ChangeItem, t: Messages, room: boolean) => {
  const where = item.table!;
  if (where.part === 'head') return t.item.tableHead;
  return tableNames(room ? where.row : (where.rowShort ?? where.row)) || where.number || '';
};

/**
 * The line of a change to a table, but for one cell (see inCell): a row or
 * a column put in or taken out; the cells of a row, the row first, then
 * what changed in it. Cut short, it says still which row it is; what
 * changed, the page shows. `room`: more than a line of the list.
 */
function tableLine(item: ChangeItem, t: Messages, room = false): string {
  const where = item.table!;
  if (where.part === 'row') {
    // Where there is room, each value after its column: which is which.
    const cells = item.parts ?? [];
    const namesOf = (cell: ChangePart | undefined) => cell?.short ?? cell?.column ?? [];
    const said = (cell: ChangePart, n: number) => {
      const names = unsaid(namesOf(cell), namesOf(cells[n - 1]));
      const value = cell.newValue ?? cell.oldValue ?? '';
      return names.length > 0 ? t.item.cellPart(tableNames(names), value) : value;
    };
    const values = room && cells.length > 0 ? cells.map(said).join(t.item.separator) : null;
    return item.kind === 'added' ? t.item.rowAdded(values ?? item.newValue ?? '') : t.item.rowRemoved(values ?? item.oldValue ?? '');
  }
  if (where.part === 'column') {
    const name = tableNames(where.column);
    return item.kind === 'added' ? t.item.columnAdded(name) : t.item.columnRemoved(name);
  }
  const row = rowName(item, t, room);
  const text = cellParts(item, t, true, !room).join(t.item.separator);
  return row ? t.item.inTable(row, text) : text;
}

/**
 * What a whole table is called: by its title; where it has none, or only a
 * note of the unit its figures are in, by what stands at its top.
 */
function tableTitle(item: ChangeItem): string {
  const { caption } = item.table!;
  if (caption !== null && !isUnitNote(caption)) return caption;
  return (item.newValue ?? item.oldValue ?? '').split('\n')[0]!;
}

/** What a whole table of a sheet is said to be, by its name: what was done to it, or how its cells look now. */
export function wholeTableText(item: ChangeItem, name: string, t: Messages, room: boolean): string {
  if (item.kind === 'added') return t.item.tableAdded(name);
  if (item.kind === 'removed') return t.item.tableRemoved(name);
  if (item.kind === 'moved') {
    const moved = item.table!.relaid ? t.item.tableRelaid(name) : t.item.tableMoved(name);
    const same = keyOf(item.oldValue ?? '') === keyOf(item.newValue ?? '');
    return room ? moved + (same ? t.item.sameContents : t.item.contentsApart) : moved;
  }
  const look = styleChange(item);
  return t.item.tableRestyled(name, room && look ? t.item.restyledTo(look) : t.item.restyledWay(look));
}

/** The line of a whole table: its name may be cut short; what was done to it, and to how many of its cells, not. */
function wholeTableParts(item: ChangeItem, t: Messages, room: boolean): LineParts {
  const [before = '', after = ''] = wholeTableText(item, VALUE, t, room).split(VALUE);
  return { body: before + tableTitle(item), tail: after + (item.kind === 'changed' ? t.item.places(item.count) : '') };
}

/** Where a cell is, each name as one; of the row's, also its own (with the cells beside it that tell it from others), the names before that being those of the groups it is in. */
export type CellNames = readonly [row: string, column: string, own: string];

/** One cell of a table is written after where it is: its row and column, as much of them as tells them apart; or the header. */
export function cellNames(item: ChangeItem, t: Messages, room: boolean): CellNames {
  const where = item.table!;
  const row = rowName(item, t, room);
  const own = where.part === 'head' ? '' : tableNames(where.row.slice(-1 - (where.beside ?? 0)));
  return [row, where.part === 'head' ? '' : tableNames(where.short ?? where.column), own || row];
}

/** …the two as one; either can be empty. */
export const cellPlace = ([row, column]: CellNames, t: Messages): string =>
  row && column ? t.item.cellAt(row, column) : row || column;

// What was done to a cell is not cut off where there is room (the bar under
// the pages, where it has a line of its own when it does not fit after the
// names), if it is no longer than this.
const ROOM_TAIL = 40;

/**
 * What was done to one cell, or to text in one (`own`, as text is written),
 * after where it is. Cut short, the place gives way, not what changed, where
 * that is short; a longer value is cut at its end, as text is, and which
 * row it is stays in sight.
 */
function inCell(place: string, own: LineParts, t: Messages, room: boolean): LineParts {
  if (!place) return own;
  const line = t.item.inTable(place, VALUE);
  const at = line.indexOf(VALUE);
  const before = line.slice(0, at);
  const after = line.slice(at + VALUE.length);
  const text = own.body + own.tail;
  if (!room || text.length > ROOM_TAIL) return { body: before + own.body, tail: own.tail + after };
  // A space before what changed starts it, where the line cannot drop it.
  const space = /\s$/u.test(before) ? '\u00a0' : '';
  return { body: before.trimEnd(), tail: space + text + after };
}

/**
 * All there is to read of an item of text, which a line cuts short: what
 * each file has, where that is the whole of it (a sentence that changed in
 * many places, text put in, taken out or moved); each change, where there
 * are several (or what changed in text that moved, or in the look of text
 * that reads the same); and the sentence it is in. A list numbered anew has
 * only its numbers; lines and pages, nothing.
 */
export function itemWhole(
  item: ChangeItem,
  t: Messages,
): {
  /** A whole table: its title, where it has one. */
  title: string | null;
  old: string | null;
  new: string | null;
  places: string[];
  context: string | null;
  /** A table: its title, and the names of the row and of the column, whole (empty where there are none). */
  table: { caption: string | null; row: string; column: string } | null;
  /** A row of a table put in or taken out: its cells, each after its column; a column, each after its row. */
  cells: string[];
} {
  const parts = item.parts ?? [];
  const where = item.table;
  // A row or a column put in or taken out: its cells, not its values one after the other.
  if ((where?.part === 'row' || where?.part === 'column') && parts.length > 0) {
    const row = where.part === 'row';
    return {
      title: null,
      old: null,
      new: null,
      places: [],
      context: null,
      table: {
        caption: where.caption,
        row: row ? tableNames(where.row) || where.number || '' : '',
        column: row ? '' : tableNames(where.column),
      },
      cells: parts.map((part) => {
        const name = tableNames(row ? part.column : part.row);
        const value = part.newValue ?? part.oldValue ?? '';
        return name ? t.detail.cell(name, value) : value;
      }),
    };
  }
  const several = parts.length > 1 || (item.kind === 'moved' && parts.length > 0);
  const look = styleChange(item);
  const places = look
    ? [t.item.restyledTo(look)]
    : !several
      ? []
      : item.table
        ? cellParts(item, t, false)
        : parts.map((part) => partText(part, t));
  const text = item.target !== 'stroke' && item.target !== 'page' && item.target !== 'region';
  // Several changes and not the whole sentence: the values are those of the first.
  const sides = text && !item.renumbered && (item.sentence === true || item.kind === 'moved' || parts.length <= 1);
  return {
    title: where?.part === 'table' ? where.caption : null,
    cells: [],
    old: sides ? (item.oldValue ?? null) : null,
    new: sides ? (item.newValue ?? null) : null,
    places,
    context: item.context ?? null,
    table: where && where.part !== 'table'
      ? {
          caption: where.caption,
          row: where.part === 'head' ? t.item.tableHead : tableNames(where.row) || where.number || '',
          column: tableNames(where.column),
        }
      : null,
  };
}

// Stands for the value while the wording around it is taken apart.
export const VALUE = '\u0000';
// What changed in text that moved is written out on a line of the list up to
// this many characters; beyond that the line says in how many places.
const MOVED_CHANGES = 30;

// A sentence that changed in many places is written as old → new if neither
// is longer than this; a longer one as the sentence it is now.
const SHORT_SENTENCE = 32;
export const isShortSentence = (item: ChangeItem): boolean =>
  item.sentence === true && Math.max((item.oldValue ?? '').length, (item.newValue ?? '').length) <= SHORT_SENTENCE;

export interface ItemTextOptions {
  /** There is room for more than a line: nothing is shortened to a count. */
  room?: boolean;
}

/**
 * How wide a text is set, in units of its size: a Japanese letter is as wide
 * as it is high, a Latin one or a figure a little over half that. Near enough
 * to tell what a line has room for.
 */
export const widthOf = (text: string): number => [...text].reduce((width, char) => width + (isCjk(char) ? 1 : 0.56), 0);

/** A line in the parts it is cut short by (see itemParts). */
export interface LineParts {
  body: string;
  tail: string;
}

/**
 * The same line in two parts. A long value has to be cut short where there is
 * only a line for it, but what was done to it (「…」追加, 削除, 移動; how many
 * more changes the sentence has) is the conclusion and stays in sight: `body`
 * may be cut at its end, `tail` is shown whole after it. What the list has
 * room for is less, and is picked with more care (see listLine). A table of
 * contents' row of dots is written as one (see shortenLeaders).
 */
export function itemParts(item: ChangeItem, t: Messages, options: ItemTextOptions = {}): LineParts {
  const parts = partsOf(item, t, options);
  return { ...parts, body: shortenLeaders(parts.body) };
}

function partsOf(item: ChangeItem, t: Messages, options: ItemTextOptions): LineParts {
  if (item.table && (item.target === 'table' || item.target === 'text')) {
    const { part } = item.table;
    if (part === 'table') return wholeTableParts(item, t, options.room === true);
    // A row or a column, the cells of a row: the line is cut at its end (see tableLine).
    if (item.target === 'table' && (part === 'row' || part === 'column' || (item.parts?.length ?? 0) > 1)) {
      // How many cells of the row changed: in sight, though the line is cut.
      const several = part === 'cell' || part === 'head' ? t.item.places(item.parts!.length) : '';
      return { body: tableLine(item, t, options.room === true), tail: several };
    }
    // One cell, or text in one (page by page): written as text, after where it is.
    const { table: _, ...text } = item;
    const room = options.room === true;
    return inCell(cellPlace(cellNames(item, t, room), t), partsOf({ ...text, target: 'text' }, t, options), t, room);
  }
  // A list that was numbered anew: from which numbers to which, and how many.
  if (item.renumbered) {
    return { body: t.item.renumbered(item.oldValue ?? '', item.newValue ?? ''), tail: t.item.places(item.count) };
  }
  const numbers = numbersOf(item);
  if (numbers) return { body: t.item.renumbered(...numbers), tail: '' };
  // A sentence that changed in several places: each of them, one after the other.
  if (!isWhole(item) && item.parts && item.parts.length > 1) return { body: lineOf(item, t, null, options), tail: '' };
  // …also a sentence given whole, where there is room for them: the pictures
  // beside it show the sentence as it was and as it is, not where they differ.
  if (item.sentence && options.room && item.parts && item.parts.length > 0) {
    return { body: partsLine(item.parts, t), tail: '' };
  }
  const line = lineOf(item, t, VALUE, options);
  const at = line.lastIndexOf(VALUE);
  if (at < 0) return { body: line, tail: '' };
  const value = lineOf(item, t, null, options);
  // What follows the value is the same whatever the value is.
  const tail = line.slice(at + VALUE.length);
  return { body: value.slice(0, value.length - tail.length), tail };
}

/**
 * What a search of the list looks in for an item: the line the list writes
 * for it, and the words it had and has (all of a sentence that is listed as
 * it is now), each as searchKey writes them. They are kept apart, so that no
 * search finds what is only there where two of them meet. Text that only
 * looks different: also what the bar says of it, and its type in the CSV.
 * And where on its sheet it is.
 */
export function searchText(item: ChangeItem, t: Messages): string {
  const words = [
    itemText(item, t),
    whereText(item, t),
    ...(isRestyled(item) ? [itemText(item, t, { room: true }), t.csv.restyled] : []),
    ...(item.known?.mark ? [itemText(item, t, { room: true })] : []),
    item.oldValue,
    item.newValue,
    ...(item.parts ?? []).flatMap((part) => [part.oldValue, part.newValue, tableNames(part.column), tableNames(part.row)]),
    // A table: its title and the names of the row and the column, whole.
    ...(item.table ? [item.table.caption, tableNames(item.table.row), tableNames(item.table.column)] : []),
  ];
  return words
    .filter((word): word is string => word !== null && word !== '')
    .map(searchKey)
    .join('\u0000');
}

/**
 * What a search looks in for an item: what searchText gives, which stays
 * the same as long as the item does, and what is written of it as the review
 * goes on: its note, and its text for the change history.
 */
export function withNote(own: string, item: ChangeItem): string {
  const { history } = item;
  const written = [item.review.note, ...(history ? [history.what, history.before, history.after] : [])].map(searchKey);
  return [own, ...written.filter((text) => text !== '')].join('\u0000');
}

/** How large a figure is now, of what it was, in percent; null where that is the same but for the rounding of a plot. */
const percentOf = (scale: number): number | null => (Math.abs(scale - 1) < 0.005 ? null : Math.round(scale * 100));

/** What was done to lines of a drawing, and to how many of them; null: that is not said. `was`: how many there were, where others are now. */
function strokesText(kind: ChangeKind, count: number | null, t: Messages, was?: number): string {
  if (kind === 'added') return t.item.strokesAdded(count);
  if (kind === 'removed') return t.item.strokesRemoved(count);
  if (kind === 'moved') return t.item.strokesMoved(count);
  return count !== null && was !== undefined && was !== count ? t.item.strokesReplaced(was, count) : t.item.strokesChanged(count);
}

/** What was done to a mark, by what the sheet calls it; `room`: by all it says of it. */
export function markText({ kind, known }: ChangeItem, t: Messages, room: boolean): string {
  const { mark, turn, flipped } = known!;
  const names = markNames(mark!, room);
  if (names.old === null) return t.item.markAdded(names.new!);
  if (names.new === null) return t.item.markRemoved(names.old);
  if (kind === 'moved') return t.item.markMoved(names.new);
  if (isSameMark(mark!) && turn !== undefined) return t.item.markTurned(names.new, room ? t.item.turnedTo({ turn, flipped }) : t.item.turnedWay({ turn, flipped }));
  // The legend has two of that name: as it is and as it is new.
  if (isSameMark(mark!)) return t.item.markRedrawn(names.new);
  return t.item.markChanged(names.old, names.new);
}

/** `stand`: put this in place of the item's (last) value. */
function lineOf(item: ChangeItem, t: Messages, stand: string | null, options: ItemTextOptions): string {
  if (item.kind === 'unexplained') return t.item.unexplained;
  if (item.target === 'page') {
    return item.kind === 'added' ? t.item.pageAdded : t.item.pageRemoved;
  }
  if (item.figure) {
    const text = t.item.figureMoved(percentOf(item.figure.scale));
    return options.room ? text + (item.figure.changed ? t.item.contentsApart : t.item.sameContents) : text;
  }
  if (item.known?.mark) {
    // A letter in it is what one sees that changed: said after what that makes of it.
    const text = markText(item, t, options.room === true);
    if (item.target !== 'text') return text;
    // …and one that is a character itself is said with that.
    return t.item.markBy(text, item.kind === 'changed' ? lineOf({ ...item, known: undefined }, t, stand, options) : (item.newValue ?? item.oldValue ?? ''));
  }
  if (item.target === 'stroke') return strokesText(item.kind, item.count, t, item.oldCount);
  if (!isWhole(item) && item.parts && item.parts.length > 1) return partsLine(item.parts, t);
  // Short enough to be read side by side: as it was and as it is.
  if (isShortSentence(item)) return t.item.changed(item.oldValue ?? '', item.newValue ?? '');
  if (item.sentence) return t.item.sentence(stand ?? item.newValue ?? '', item.count);
  if (item.kind === 'moved' && item.parts && item.parts.length > 0) {
    // What changed on the way, if a line has room for it; else in how many places.
    const changes = partsLine(item.parts, t);
    return t.item.movedChanged(
      stand ?? item.newValue ?? '',
      options.room || changes.length <= MOVED_CHANGES ? changes : t.item.changedPlaces(item.parts.length),
    );
  }
  let oldValue = item.oldValue ?? '';
  let newValue = item.newValue ?? '';
  const furniture = item.target === 'header' || item.target === 'footer';
  if (furniture && item.kind === 'changed') [oldValue, newValue] = changedPart(oldValue, newValue);
  const restyled = isRestyled(item);
  const look = restyled ? styleChange(item) : null;
  if (stand !== null) {
    if (item.kind === 'removed') oldValue = stand;
    else newValue = stand;
  }
  let text: string;
  switch (item.kind) {
    case 'added':
      text = t.item.added(newValue);
      break;
    case 'removed':
      text = t.item.removed(oldValue);
      break;
    case 'moved':
      text = (item.relaid ? t.item.relaid : t.item.moved)(newValue);
      // Where there is room: that the words are the same, which a move that
      // changed them would say as well (see movedChanged); or, of a note of a
      // sheet, that what changed in it is listed by itself.
      if (options.room && item.target === 'text') {
        text += keyOf(item.oldValue ?? '') === keyOf(item.newValue ?? '') ? t.item.sameWords : t.item.contentsApart;
      }
      break;
    case 'changed':
      text = restyled
        ? t.item.restyled(newValue, options.room && look ? t.item.restyledTo(look) : t.item.restyledWay(look))
        : t.item.changed(oldValue, newValue);
  }
  if (item.target === 'header') return t.item.header(text);
  if (item.target === 'footer') return t.item.footer(text);
  return text;
}
