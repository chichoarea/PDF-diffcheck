import { layerAt } from './apart';
import { shortenLeaders } from './leaders';
import { isSameMark } from './marks/name';
import { numbersOf } from './notes/numbers';
import { registerRect } from './registration';
import { isRestyled, isWhole, sheetOf, styleChange, type ChangeItem, type ChangePart, type HistoryText, type Known, type PageReport, type StyleChange } from './report';

// What the tool writes of a change for the change history by itself: what was
// done, how it was, how it is. Only where it knows: text it has read, marks the
// sheet says what they are (see marks/known.ts), what went elsewhere and how
// far. Of all else it writes nothing, and that is asked of someone who can
// look at the drawing. Nothing of this leaves the page, or costs anything.

/** So far to the right and so far down, in millimetres on the paper; to the left and up below nought. */
export type Way = readonly [right: number, down: number];

/** 「右へ 2.7 mm、下へ 1 mm」: `names` of the ways right, left, down and up; `after`: they follow the distance. */
export function wayText([right, down]: Way, names: readonly [string, string, string, string], joint: string, after = false): string {
  const least = Math.min(0.3, Math.max(Math.abs(right), Math.abs(down)));
  return [
    { far: Math.abs(right), name: names[right < 0 ? 1 : 0] },
    { far: Math.abs(down), name: names[down < 0 ? 3 : 2] },
  ]
    .filter(({ far }) => far >= least && far > 0)
    .map(({ far, name }) => {
      const length = `${far < 10 ? Math.round(far * 10) / 10 : Math.round(far)} mm`;
      return after ? `${length} ${name}` : `${name} ${length}`;
    })
    .join(joint);
}

/** The words it is put in, those of one language. */
export interface DraftWords {
  /** There was nothing, there is nothing; and that it is there now, or was. */
  none: string;
  there: string;
  valueChanged: string;
  textChanged: string;
  noteChanged: string;
  /** In a table: which cell it is, by its row and its column; one of them may be ''. */
  cellChanged: (row: string, column: string) => string;
  headChanged: string;
  renumbered: string;
  /** Text by what it says, or by nothing where that is long. */
  added: (text: string | null) => string;
  removed: (text: string | null) => string;
  moved: (text: string | null) => string;
  movedChanged: string;
  /** It says the same: other lines or spaces, another size, turned. */
  relaid: (text: string | null) => string;
  sameWords: string;
  resized: (text: string | null) => string;
  turned: (text: string | null) => string;
  points: (size: number) => string;
  degrees: (turn: number) => string;
  asBefore: string;
  /** A whole table, a row or a column, by its name; '' where it has none. */
  table: Record<'added' | 'removed' | 'moved' | 'relaid' | 'changed', (name: string) => string>;
  row: Record<'added' | 'removed' | 'moved', (name: string) => string>;
  column: Record<'added' | 'removed' | 'moved', (name: string) => string>;
  sheetAdded: (name: string) => string;
  sheetRemoved: (name: string) => string;
  /** A figure on its sheet, and how large it is now of what it was, in percent. */
  figureMoved: string;
  figureResized: string;
  percent: (scale: number) => string;
  /** Where it was; and where it is now, so far from there. */
  oldPlace: string;
  away: (way: Way) => string;
  markChanged: string;
  markAdded: string;
  markRemoved: string;
  markMoved: (mark: string) => string;
  markTurned: (mark: string) => string;
  flipped: string;
  /** After those: other lines inside of the mark changed as well. */
  andInside: (text: string) => string;
  shapeMoved: string;
  leaderMoved: (note: string) => string;
  leaderAdded: (note: string) => string;
  leaderRemoved: (note: string) => string;
  /** Where the leader went to: to the old place of the note, to the new one. */
  toOldNote: string;
  toNewNote: string;
  dashed: string;
  solid: string;
  dashesChanged: string;
  widthChanged: string;
  width: (mm: number) => string;
  /** Between the cells of a mark's row; between what changed in one sentence; a cell after the name of its column. */
  cells: string;
  separator: string;
  cell: (column: string, value: string) => string;
}

const MM = 25.4 / 72;
/** A text no longer than this is named by what it says. */
const SHORT = 24;
/** The longest that one of the three is. */
const MOST_LETTERS = 300;

const oneLine = (text: string) => {
  const line = shortenLeaders(text.replace(/\s+/gu, ' ').trim());
  return line.length > MOST_LETTERS ? `${line.slice(0, MOST_LETTERS)}…` : line;
};
const short = (text: string | null) => (text !== null && oneLine(text).length <= SHORT ? oneLine(text) : null);
const joined = (names: readonly string[] | undefined) => (names ?? []).join(' ');

/** A figure, alone or with its sign and its unit: 2,275, φ100, 6.2kN, 1/50, @150, 3-D13. */
const isFigure = (text: string) => /\d/.test(text) && text.replace(/[\d\s.,:+\-±~〜×x*/()'"°φØ@#=]/giu, '').length <= 3 && !/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]{2}/u.test(text);

/**
 * How far a box went, as the sheets lie one on the other: a figure on its
 * sheet, and all else within the figure it is in, which is an item of its own
 * where it went elsewhere itself.
 */
function wayOf(item: ChangeItem, page: PageReport): Way | null {
  const { oldBox, newBox } = item;
  if (!oldBox || !newBox) return null;
  const was = registerRect(item.figure ? page.registration : layerAt(page, 'old', oldBox), oldBox);
  return [(newBox.x - was.x) * MM, (newBox.y - was.y) * MM];
}

/** …where that is far enough to be said. */
const isFar = (way: Way | null): way is Way => way !== null && Math.hypot(...way) >= 0.3;

function ofLines(known: Known, words: DraftWords): Omit<HistoryText, 'by'> | null {
  const { mark, rest, shift, leader, pen, turn, flipped } = known;
  const said = (cells: string[] | null) => (cells ? oneLine(cells.join(words.cells)) : words.none);
  const inside = (text: string) => (rest ? words.andInside(text) : text);
  const turned = turn === undefined ? '' : [flipped ? words.flipped : '', turn === 0 ? '' : words.degrees(turn)].filter(Boolean).join(words.separator);
  if (shift) {
    const way: Way = [shift[0] * MM, shift[1] * MM];
    if (!isFar(way)) return null;
    const what = mark ? words.markMoved(said(mark.new)) : leader ? words.leaderMoved(oneLine(leader.note)) : words.shapeMoved;
    return { what: mark ? inside(what) : what, before: words.oldPlace, after: [words.away(way), turned].filter(Boolean).join(words.separator) };
  }
  if (mark && turned) return { what: inside(words.markTurned(said(mark.new))), before: words.asBefore, after: turned };
  // Of one name, and drawn another way: what that means the legend does not say.
  if (mark && isSameMark(mark)) return null;
  if (mark) {
    const what = mark.old === null ? words.markAdded : mark.new === null ? words.markRemoved : words.markChanged;
    return { what: inside(what), before: said(mark.old), after: said(mark.new) };
  }
  if (leader) {
    const note = oneLine(leader.note);
    if (leader.kind === 'moved') return { what: words.leaderMoved(note), before: words.toOldNote, after: words.toNewNote };
    if (leader.kind === 'added') return { what: words.leaderAdded(note), before: words.none, after: words.there };
    if (leader.kind === 'removed') return { what: words.leaderRemoved(note), before: words.there, after: words.none };
    return null;
  }
  // Which colour it is, or whether that means anything, the tool does not know.
  if (!pen || pen.colour) return null;
  if (pen.dashed !== undefined) {
    const [before, after] = pen.dashed ? [words.solid, words.dashed] : [words.dashed, words.solid];
    return { what: words.dashesChanged, before, after };
  }
  return pen.width ? { what: words.widthChanged, before: words.width(pen.width[0] * MM), after: words.width(pen.width[1] * MM) } : null;
}

/** Each change of a sentence or of the cells of a row, on one side: those of a row after the names of their columns. */
function sideOf(parts: readonly ChangePart[], side: 'oldValue' | 'newValue', words: DraftWords, nameOf: (part: ChangePart) => string): string {
  return oneLine(
    parts
      .map((part) => {
        const [name, value] = [nameOf(part), part[side] ?? words.none];
        return name === '' ? value : words.cell(name, value);
      })
      .join(words.separator),
  );
}

function ofLook(text: string | null, look: StyleChange, words: DraftWords): Omit<HistoryText, 'by'> {
  if (look.size) return { what: words.resized(text), before: words.points(look.size[0]), after: words.points(look.size[1]) };
  return { what: words.turned(text), before: words.asBefore, after: words.degrees(look.turn!) };
}

function ofTable(item: ChangeItem, page: PageReport, words: DraftWords): Omit<HistoryText, 'by'> | null {
  const { part, row, rowShort, number, column, caption } = item.table!;
  const parts = item.parts ?? [];
  const { kind } = item;
  const way = wayOf(item, page);
  const moved = isFar(way) ? { before: words.oldPlace, after: words.away(way) } : null;
  if (part === 'table') {
    const name = oneLine(caption ?? '');
    if (kind === 'added') return { what: words.table.added(name), before: words.none, after: words.there };
    if (kind === 'removed') return { what: words.table.removed(name), before: words.there, after: words.none };
    if (item.relaid || item.table!.relaid) return { what: words.table.relaid(name), before: words.sameWords, after: words.sameWords };
    if (kind === 'moved') return moved && { what: words.table.moved(name), ...moved };
    const look = styleChange(item);
    return look && { ...ofLook(null, look, words), what: words.table.changed(name) };
  }
  if (part === 'row' || part === 'column') {
    const name = oneLine(part === 'row' ? joined(rowShort ?? row) || (number ?? '') : joined(column));
    const say = words[part];
    const cells = (side: 'oldValue' | 'newValue') =>
      parts.length > 0 ? sideOf(parts, side, words, (cell) => joined(part === 'row' ? (cell.short ?? cell.column) : cell.row)) : oneLine(item[side] ?? '') || words.there;
    if (kind === 'added') return { what: say.added(name), before: words.none, after: cells('newValue') };
    if (kind === 'removed') return { what: say.removed(name), before: cells('oldValue'), after: words.none };
    return kind === 'moved' && moved ? { what: say.moved(name), ...moved } : null;
  }
  if (kind === 'moved') return null;
  const rowName = joined(rowShort ?? row) || (number ?? '');
  const one = parts.length === 1 ? parts[0] : undefined;
  const what = part === 'head' ? words.headChanged : words.cellChanged(oneLine(rowName), parts.length > 1 ? '' : oneLine(joined(one ? (one.short ?? one.column) : column)));
  if (parts.length > 1) {
    const nameOf = (cell: ChangePart) => (part === 'head' ? '' : joined(cell.short ?? cell.column));
    return { what, before: sideOf(parts, 'oldValue', words, nameOf), after: sideOf(parts, 'newValue', words, nameOf) };
  }
  return { what, before: oneLine(one ? (one.oldValue ?? words.none) : (item.oldValue ?? words.none)), after: oneLine(one ? (one.newValue ?? words.none) : (item.newValue ?? words.none)) };
}

function ofText(item: ChangeItem, page: PageReport, words: DraftWords): Omit<HistoryText, 'by'> | null {
  const { kind, oldValue, newValue } = item;
  if (isRestyled(item)) {
    const look = styleChange(item);
    return look && ofLook(short(newValue), look, words);
  }
  if (item.table) return ofTable(item, page, words);
  if (item.renumbered) return { what: words.renumbered, before: oneLine(oldValue ?? ''), after: oneLine(newValue ?? '') };
  const numbers = numbersOf(item);
  if (numbers) return { what: words.renumbered, before: numbers[0], after: numbers[1] };
  const name = short(newValue ?? oldValue);
  if (kind === 'added') return newValue === null ? null : { what: words.added(name), before: words.none, after: oneLine(newValue) };
  if (kind === 'removed') return oldValue === null ? null : { what: words.removed(name), before: oneLine(oldValue), after: words.none };
  if (kind === 'moved') {
    if (item.relaid) return { what: words.relaid(name), before: words.sameWords, after: words.sameWords };
    if (oldValue !== null && newValue !== null && oneLine(oldValue).replace(/\s/gu, '') !== oneLine(newValue).replace(/\s/gu, '')) {
      return { what: words.movedChanged, before: oneLine(oldValue), after: oneLine(newValue) };
    }
    const way = wayOf(item, page);
    return isFar(way) ? { what: words.moved(name), before: words.oldPlace, after: words.away(way) } : null;
  }
  const parts = item.parts ?? [];
  if (parts.length > 1 && !isWhole(item)) {
    return { what: words.noteChanged, before: sideOf(parts, 'oldValue', words, () => ''), after: sideOf(parts, 'newValue', words, () => '') };
  }
  if (oldValue === null || newValue === null) return null;
  const what = isFigure(oldValue) && isFigure(newValue) ? words.valueChanged : item.context !== undefined || Math.max(oldValue.length, newValue.length) > SHORT ? words.noteChanged : words.textChanged;
  return { what, before: oneLine(oldValue), after: oneLine(newValue) };
}

/** What the tool can write of an item of a comparison page by page; null where someone has to look. `page`: that of the item. */
export function draftOf(item: ChangeItem, page: PageReport | undefined, words: DraftWords): HistoryText | null {
  if (!page || item.kind === 'unexplained') return null;
  const read = () => {
    switch (item.target) {
      case 'page': {
        const sheet = sheetOf(page);
        const name = oneLine([sheet?.number, sheet?.title].filter(Boolean).join(' '));
        if (item.kind === 'added') return { what: words.sheetAdded(name), before: words.none, after: words.there };
        return item.kind === 'removed' ? { what: words.sheetRemoved(name), before: words.there, after: words.none } : null;
      }
      case 'stroke': {
        if (item.figure) {
          const { scale } = item.figure;
          if (Math.round(scale * 100) !== 100) return { what: words.figureResized, before: words.percent(1), after: words.percent(scale) };
          const way = wayOf(item, page);
          return isFar(way) ? { what: words.figureMoved, before: words.oldPlace, after: words.away(way) } : null;
        }
        return item.known ? ofLines(item.known, words) : null;
      }
      case 'table':
        return item.table ? ofTable(item, page, words) : null;
      case 'text':
        // Only what is written in a mark is another, or beside it: that made it another mark.
        if (item.known?.mark) return ofLines(item.known, words);
        return ofText(item, page, words);
      default:
        return null;
    }
  };
  const text = read();
  return text && { ...text, by: 'tool' };
}
