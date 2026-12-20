import { shortenLeaders } from '../core/leaders';
import type { ChangeItem, ChangePart } from '../core/report';
import type { Messages } from '../i18n';
import { searchKey } from '../state/listFilter';

// A part this short says little on its own: it is shown with a word next to it.
const SHORT = 4;
// Words that stand right against the part are shown with it, up to this many characters.
const GLUED = 12;

// Words as the browser tells them apart, which also works where no spaces
// divide them. The language is fixed, as in the comparison itself.
const segmenter = new Intl.Segmenter('en', { granularity: 'word' });

interface Piece {
  text: string;
  /** A word or a number; not a space, a bracket or a stop. */
  word: boolean;
}

const pieces = (value: string): Piece[] =>
  [...segmenter.segment(value)].map(({ segment, isWordLike }) => ({ text: segment, word: isWordLike === true }));

/**
 * The part of two versions of a line that differs: what both begin and end
 * with is left out, but not the words the part stands right against. A
 * header reads 「令和4年版 → 令和7年版」 then, not the whole line twice, nor
 * 「4 → 7」.
 */
export function changedPart(oldValue: string, newValue: string): [old: string, now: string] {
  const a = pieces(oldValue);
  const b = pieces(newValue);
  const shorter = Math.min(a.length, b.length);
  let head = 0;
  while (head < shorter && a[head]!.text === b[head]!.text) head++;
  let tail = 0;
  while (tail < shorter - head && a[a.length - 1 - tail]!.text === b[b.length - 1 - tail]!.text) tail++;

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

/** One change of a sentence, as the list writes it. */
const partText = (part: ChangePart, t: Messages) =>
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
const cellParts = (parts: readonly ChangePart[], t: Messages, short: boolean, bare = false) =>
  parts.map((part, n) => {
    if (bare) return partText(part, t);
    let names = short ? (part.short ?? part.column ?? []) : (part.column ?? []);
    const before = n > 0 && short ? (parts[n - 1]!.short ?? parts[n - 1]!.column ?? []) : [];
    let same = 0;
    while (same < names.length - 1 && same < before.length - 1 && names[same] === before[same]) same++;
    names = names.slice(same);
    return names.length > 0 ? t.item.cellPart(tableNames(names), partText(part, t)) : partText(part, t);
  });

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
    const values =
      room && cells.length > 0
        ? cells.map((cell) => t.item.cellPart(tableNames(cell.short ?? cell.column), cell.newValue ?? cell.oldValue ?? '')).join(t.item.separator)
        : null;
    return item.kind === 'added' ? t.item.rowAdded(values ?? item.newValue ?? '') : t.item.rowRemoved(values ?? item.oldValue ?? '');
  }
  if (where.part === 'column') {
    const name = tableNames(where.column);
    return item.kind === 'added' ? t.item.columnAdded(name) : t.item.columnRemoved(name);
  }
  const row = rowName(item, t, room);
  const text = cellParts(item.parts ?? [], t, true, !room).join(t.item.separator);
  return row ? t.item.inTable(row, text) : text;
}

/** One cell of a table is written after where it is: its row and column, as much of them as tells them apart; or the header. */
function cellPlace(item: ChangeItem, t: Messages, room: boolean): string {
  const where = item.table!;
  if (where.part === 'head') return t.item.tableHead;
  const row = rowName(item, t, room);
  const column = tableNames(where.short ?? where.column);
  return row && column ? t.item.cellAt(row, column) : row || column;
}

// What was done to a cell is not cut off if it is no longer than this: a
// line of the list then still has room for a few words of where it is.
const CELL_TAIL = 14;
// …nor where there is room (the bar under the pages, where it has a line of
// its own when it does not fit after the names), up to this.
const ROOM_TAIL = 40;

/**
 * What was done to one cell, or to text in one (`own`, as text is written),
 * after where it is. Cut short, the place gives way, not what changed, where
 * that is short; a longer value is cut at its end, as text is, and which
 * row it is stays in sight.
 */
function inCell(place: string, own: { body: string; tail: string }, t: Messages, room = false): { body: string; tail: string } {
  if (!place) return own;
  const line = t.item.inTable(place, VALUE);
  const at = line.indexOf(VALUE);
  const before = line.slice(0, at);
  const after = line.slice(at + VALUE.length);
  const text = own.body + own.tail;
  if (text.length > (room ? ROOM_TAIL : CELL_TAIL)) return { body: before + own.body, tail: own.tail + after };
  // A space before what changed starts the tail, where the line cannot drop it.
  const space = /\s$/u.test(before) ? '\u00a0' : '';
  return { body: before.trimEnd(), tail: space + text + after };
}

/**
 * All there is to read of an item of text, which a line cuts short: what
 * each file has, where that is the whole of it (a sentence that changed in
 * many places, text put in, taken out or moved); each change, where there
 * are several (or what changed in text that moved); and the sentence it is
 * in. A list numbered anew has only its numbers; lines and pages, nothing.
 */
export function itemWhole(
  item: ChangeItem,
  t: Messages,
): {
  old: string | null;
  new: string | null;
  places: string[];
  context: string | null;
  /** A table: its title, and the names of the row and of the column, whole (empty where there are none). */
  table: { caption: string | null; row: string; column: string } | null;
  /** A row of a table put in or taken out: its cells, each after its column. */
  cells: string[];
} {
  const parts = item.parts ?? [];
  const where = item.table;
  // A row put in or taken out: its cells, not its values one after the other.
  if (where?.part === 'row' && parts.length > 0) {
    return {
      old: null,
      new: null,
      places: [],
      context: null,
      table: { caption: where.caption, row: tableNames(where.row) || where.number || '', column: '' },
      cells: parts.map((part) => t.detail.cell(tableNames(part.column), part.newValue ?? part.oldValue ?? '')),
    };
  }
  const several = parts.length > 1 || (item.kind === 'moved' && parts.length > 0);
  const places = !several ? [] : item.table ? cellParts(parts, t, false) : parts.map((part) => partText(part, t));
  const text = item.target !== 'stroke' && item.target !== 'page' && item.target !== 'region';
  // Several changes and not the whole sentence: the values are those of the first.
  const sides = text && !item.renumbered && (item.sentence === true || item.kind === 'moved' || parts.length <= 1);
  return {
    cells: [],
    old: sides ? (item.oldValue ?? null) : null,
    new: sides ? (item.newValue ?? null) : null,
    places,
    context: item.context ?? null,
    table: where
      ? {
          caption: where.caption,
          row: where.part === 'head' ? t.item.tableHead : tableNames(where.row) || where.number || '',
          column: tableNames(where.column),
        }
      : null,
  };
}

/** An item whose values say it all: its parts are not listed one by one. */
const whole = (item: ChangeItem) => item.sentence === true || item.renumbered === true || item.kind === 'moved';

// Stands for the value while the wording around it is taken apart.
const VALUE = '\u0000';
// What changed in text that moved is written out on a line of the list up to
// this many characters; beyond that the line says in how many places.
const MOVED_CHANGES = 30;

// A sentence that changed in many places is written as old → new if neither
// is longer than this; a longer one as the sentence it is now.
const SHORT_SENTENCE = 32;

export interface ItemTextOptions {
  /** There is room for more than a line: nothing is shortened to a count. */
  room?: boolean;
}

/**
 * The same line in two parts. A long value has to be cut short in a list of
 * one line each, but what was done to it (「…」追加, 削除, 移動; how many more
 * changes the sentence has) is the conclusion and stays in sight: `body` may
 * be cut at its end, `tail` is shown whole after it. A table of contents' row
 * of dots is written as one (see shortenLeaders).
 */
export function itemParts(
  item: ChangeItem,
  t: Messages,
  options: ItemTextOptions = {},
): { body: string; tail: string } {
  const { body, tail } = partsOf(item, t, options);
  return { body: shortenLeaders(body), tail };
}

function partsOf(item: ChangeItem, t: Messages, options: ItemTextOptions): { body: string; tail: string } {
  if (item.table && (item.target === 'table' || item.target === 'text')) {
    // A row or a column, the cells of a row: the line is cut at its end (see tableLine).
    const { part } = item.table;
    if (item.target === 'table' && (part === 'row' || part === 'column' || (item.parts?.length ?? 0) > 1)) {
      // How many cells of the row changed: in sight, though the line is cut.
      const several = part === 'cell' || part === 'head' ? t.item.places(item.parts!.length) : '';
      return { body: tableLine(item, t, options.room === true), tail: several };
    }
    // One cell, or text in one (page by page): written as text, after where it is.
    const { table: _, ...text } = item;
    return inCell(cellPlace(item, t, options.room === true), partsOf({ ...text, target: 'text' }, t, options), t, options.room === true);
  }
  // A list that was numbered anew: from which numbers to which, and how many.
  if (item.renumbered) {
    return { body: t.item.renumbered(item.oldValue ?? '', item.newValue ?? ''), tail: t.item.places(item.count) };
  }
  // A sentence that changed in several places: each of them, one after the other.
  if (!whole(item) && item.parts && item.parts.length > 1) return { body: lineOf(item, t, null, options), tail: '' };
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
 * search finds what is only there where two of them meet.
 */
export function searchText(item: ChangeItem, t: Messages): string {
  const { body, tail } = itemParts(item, t);
  const words = [
    body + tail,
    item.oldValue,
    item.newValue,
    ...(item.parts ?? []).flatMap((part) => [part.oldValue, part.newValue, tableNames(part.column)]),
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
 * the same as long as the item does, and its note as it is now, written as
 * the reviewer goes.
 */
export function withNote(own: string, item: ChangeItem): string {
  const note = searchKey(item.review.note);
  return note === '' ? own : `${own}\u0000${note}`;
}

/** `stand`: put this in place of the item's (last) value. */
function lineOf(item: ChangeItem, t: Messages, stand: string | null, options: ItemTextOptions): string {
  if (item.kind === 'unexplained') return t.item.unexplained;
  if (item.target === 'page') {
    return item.kind === 'added' ? t.item.pageAdded : t.item.pageRemoved;
  }
  if (item.target === 'stroke') {
    switch (item.kind) {
      case 'added':
        return t.item.strokesAdded(item.count);
      case 'removed':
        return t.item.strokesRemoved(item.count);
      case 'moved':
        return t.item.strokesMoved(item.count);
      case 'changed':
        return t.item.strokesChanged(item.count);
    }
  }
  if (!whole(item) && item.parts && item.parts.length > 1) return partsLine(item.parts, t);
  if (item.sentence) {
    const oldValue = item.oldValue ?? '';
    const newValue = item.newValue ?? '';
    // Short enough to be read side by side: as it was and as it is.
    if (oldValue.length <= SHORT_SENTENCE && newValue.length <= SHORT_SENTENCE) {
      return t.item.changed(oldValue, newValue);
    }
    return t.item.sentence(stand ?? newValue, item.count);
  }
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
  const restyled = item.kind === 'changed' && oldValue === newValue;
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
      // Where there is room: that the words are the same, which a move that
      // changed them would say as well (see movedChanged).
      text = options.room && item.target === 'text' ? t.item.movedSame(newValue) : t.item.moved(newValue);
      break;
    case 'changed':
      text = restyled ? t.item.restyled(newValue) : t.item.changed(oldValue, newValue);
  }
  if (item.target === 'header') return t.item.header(text);
  if (item.target === 'footer') return t.item.footer(text);
  return text;
}
