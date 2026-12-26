import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState, type Dispatch, type SetStateAction } from 'react';
import {
  isRestyled,
  movedAndChanged,
  pageRuns,
  summarize,
  type ChangeItem,
  type ChangeKind,
  type CompareMode,
  type PageReport,
  type Recognized,
  type SidePages,
  type Suggestion,
} from '../core/report';
import {
  NO_FILTER,
  facetCounts,
  isFiltered,
  isWords,
  searchKey,
  type ListFilter,
  type Searchable,
  type StatusFilter,
  type TargetFilter,
} from '../state/listFilter';
import type { Messages } from '../i18n';
import type { OrderedBy } from '../state/slots';
import {
  groupItems,
  listRows,
  rowAt,
  rowTops,
  scrollForFilter,
  scrollToRow,
  visibleRows,
  type GroupPage,
  type ListPane,
  type ListRow,
} from '../state/navigation';
import { allPicked, type Picked } from '../state/picked';
import type { ResumeNote } from '../state/resume';
import { itemText, widthOf } from './itemText';
import { NOT_HELD, heldIn, isComposing, isSecondClick, type Held } from './keys';
import { listLine, namesLeftOut, placeToFit, type Fit } from './listLine';
import { NOTE_MARK, STATUS_MARK, marked } from './marks';
import { widthIn } from './textWidth';
import { PaletteSwitch } from './PaletteSwitch';
import { useMessages } from './useMessages';
import { printedText, sheetOfPair } from './sheetText';
import { whereText } from './whereText';

interface Props {
  /** How the files are compared: flowing text has one number and no folds. */
  mode: CompareMode;
  /** Flowing text was asked for, but a file has no text to compare. */
  noText: boolean;
  /** The tool chose how to compare: what it took the files for (see core/kind.ts). Null where it was told how. */
  recognized: Recognized | null;
  /** The tool could not tell how to compare the files: nothing is compared yet, and this asks which way (answered through onSuggestion). */
  asking: boolean;
  /** The other way of comparing, where the files look made for it, and why (see suggestedMode). */
  suggestion: Suggestion | null;
  onSuggestion: (mode: CompareMode) => void;
  /** The dates that say the old file is the newer one (see swappedDates). */
  swapped: { old: string; new: string } | null;
  /** Two files chosen together, put in this order by the tool: by what, and their names. */
  ordered: { by: OrderedBy; older: string; newer: string } | null;
  onSwap: () => void;
  /** What became of a record of an earlier review that was put in (see matchRecord). */
  resumed: ResumeNote | null;
  /** The marks given the other way of comparing the files, kept to come back to: which way, how many, and whether they are saved. */
  otherKept: { mode: CompareMode; count: number; unsaved: boolean } | null;
  /** Flowing text: pages that have no text to compare (see textlessPages). */
  textless: SidePages | null;
  /** Page by page: pages whose text is drawn as shapes (see outlinedPages). */
  outlined: SidePages | null;
  /** Page by page: pages that are a picture of their text (see picturedPages). */
  pictured: SidePages | null;
  /** Page by page: pages whose lines have other widths or dashes all over, which is no item (see repennedPages). */
  repenned: { pages: SidePages; widths: boolean; dashes: boolean } | null;
  /** Page by page: pages where lines stop for a text in one version only, which is no item either (see throughTextPages). */
  throughText: { pages: SidePages; places: number } | null;
  /** The comparison failed because it ran out of time. */
  timedOut: boolean;
  /** Every item of the comparison so far (for the numbers). */
  items: readonly ChangeItem[];
  /** The finished pages; an item's `page` is an index into them. */
  pages: readonly PageReport[];
  /** Flowing text: the number printed on each page of the new file, where it has one (see FlowPageReport.printed). */
  printed: readonly (string | undefined)[];
  /** The items the list has when nothing is left out by the reader (see listedItems). */
  unfiltered: readonly ChangeItem[];
  /** The items to list, in order: those, as far as the filter lets them through. */
  listed: readonly ChangeItem[];
  filter: ListFilter;
  /** Each change is made to the filter as it is then: a kind and words can change in one go. */
  onFilter: Dispatch<SetStateAction<ListFilter>>;
  /** What a search looks in for an item (see searchText), and its number. */
  search: Searchable;
  /** Looks for words on the pages, changed or not (see useFind). */
  onFind: (words: string) => void;
  /** Each item's number (see itemNumbers); null until the comparison is done. */
  numbers: ReadonlyMap<string, number> | null;
  /** In how many items each change of a sentence is found (see Fit), once it is. */
  often: Fit['often'];
  showMoved: boolean;
  onToggleMoved: () => void;
  /** Goes to the next item listed that is not reviewed yet (see nextUnreviewed). */
  onNext: () => void;
  /** The last verdict, which can be taken back: what it was, said for the button. */
  undo: string | null;
  onUndo: () => void;
  /** Page by page: the page turned to, whose group the list goes to; a new object for each turn. */
  showPage: { page: number } | null;
  selectedId: string | null;
  /** A line pressed, with the keys held (see ResultView). */
  onPress: (item: ChangeItem, held: Held) => void;
  /** The items picked to be marked in one go: their boxes are ticked. */
  picked: Picked;
  /** The box of a line pressed. */
  onTick: (item: ChangeItem, held: Held) => void;
  /** The button of several items, those of a group or all that are listed: picks what is open of them, or lets go of them. */
  onPickAll: (items: readonly ChangeItem[]) => void;
  /** The comparison has finished. */
  done: boolean;
  failed: boolean;
  /** While it runs: how many pages are done, of how many (see ResultView). */
  running: { done: number; total: number } | null;
  /** Which of the files hold nothing but pictures (see FileReport.imageOnly). */
  imageOnly: { old: boolean; new: boolean } | null;
  /** The two files are the same, byte for byte. */
  identical: boolean;
  /** Back to the empty page, to choose other files. */
  onNew: () => void;
}

/**
 * The kinds the list can be narrowed to. Page by page, 移動のみ only while
 * its fold is open: folded, the list has none of it.
 */
const kindsOf = (mode: CompareMode, showMoved: boolean): readonly ChangeKind[] =>
  mode === 'flow'
    ? ['added', 'removed', 'changed', 'moved']
    : ['added', 'removed', 'changed', 'unexplained', ...(showMoved ? (['moved'] as const) : [])];

const TARGETS: readonly TargetFilter[] = ['text', 'table', 'stroke', 'page'];
/** What the count of the items that need action shows, pressed. */
const NEEDS_ACTION: ListFilter = { ...NO_FILTER, status: 'rejected' };
const sameFilter = (a: ListFilter, b: ListFilter) =>
  a.kind === b.kind && a.target === b.target && a.status === b.status && a.query === b.query && a.numbers === b.numbers;

const STATUSES: readonly StatusFilter[] = ['unreviewed', 'approved', 'rejected', 'dismissed', 'noted'];

/** Some page of either file is named. */
const some = (pages: SidePages) => pages.old.length + pages.new.length > 0;
/** A note names only some of these pages, and how many more (see pageRuns). */
const cut = (pages: SidePages | null) =>
  pages !== null && (pageRuns(pages.old, 4).more > 0 || pageRuns(pages.new, 4).more > 0);

/** How high a line of the list is, in CSS pixels, and one with where on its sheet the item is, or what it is, under it; `.list-row` in app.css has the same. */
const ROW_HEIGHT = 30;
const PLACED_HEIGHT = 46;
/** Rows drawn beyond what is in sight, on either side. */
const EXTRA_ROWS = 12;

/**
 * What a line takes up besides its text, in CSS pixels: what is around it,
 * the square and the gap after that (see .list-row, .item), and one to spare.
 */
const LINE_FRAME = 55;
/** Between its text and each of what stands at its right. */
const LINE_GAP = 8;
/** The least the marks take (see .item-status). */
const LEAST_MARKS = 13;
/** What the line under it takes up besides its text (see .item-under). */
const UNDER_FRAME = 46;

/**
 * Of a mark that became another, the two by the shortest of what the table on
 * the sheet has of them (接合A → 接合C), a name rather than a figure: the
 * line has no room for all of it.
 */
function shortestOf(old: readonly string[], now: readonly string[]): [string, string] {
  const pairs = old.length !== now.length ? [] : old.map((cell, at): [string, string] => [cell, now[at]!]).filter(([a, b]) => a !== b);
  const names = pairs.filter((pair) => pair.every((cell) => /^\D/.test(cell)));
  const [least] = (names.length > 0 ? names : pairs).sort((a, b) => widthOf(a.join('')) - widthOf(b.join('')));
  return least ?? [old.join(' '), now.join(' ')];
}

/**
 * What is written of an item for the change history, as its line has it: with
 * a mark where the AI was not sure. Of text the tool writes no more than the
 * line above says already. Of lines that one says no more than how many there
 * are: what they were and what they are comes under it, and not once more that
 * they were added or changed.
 */
function toldOf({ history, known }: ChangeItem, t: Messages): string {
  if (!history || history.what === '') return '';
  const { what, before, after, by } = history;
  if (by !== 'tool') return `${by === 'unsure' ? '? ' : ''}${what}`;
  if (!known) return '';
  if (known.shift && !known.mark && !known.leader) return after;
  if (known.shift || (known.leader && !known.mark)) return what;
  if (known.mark?.old === null) return after;
  if (known.mark?.new === null) return before;
  return t.item.changed(...(known.mark ? shortestOf(known.mark.old, known.mark.new) : ([before, after] as const)));
}
/** …and all of it, under the pointer. */
const toldInFull = ({ history }: ChangeItem, t: Messages): string =>
  !history || history.what === '' ? '' : t.item.inTable(history.what, t.item.changed(history.before, history.after));

const Row = memo(function Row(props: {
  item: ChangeItem;
  /** Its number (see itemNumbers), once the comparison is done. */
  number: number | undefined;
  selected: boolean;
  /** Where on its sheet it is (see whereText), for the line under it; '' for none. */
  place: string;
  top: number;
  /** How wide the line is, in CSS pixels, and the typeface it is set in. */
  width: number;
  family: string;
  /** In how many items each change of a sentence is found (see Fit). */
  often: Fit['often'];
  onPress: (item: ChangeItem, held: Held) => void;
  /** It is one of those to be marked together, and the box in place of its square is ticked. */
  picked: boolean;
  onTick: (item: ChangeItem, held: Held) => void;
  /** What the colour of the square stands for; shown when the pointer rests on it. */
  kindName: string;
}) {
  const { item, number, selected, place, top, family, onPress, picked, onTick, kindName } = props;
  const t = useMessages();
  const { status } = item.review;
  const note = item.review.note.trim();
  // Text that only looks different: the line says which way, the tooltip from what to what.
  const all = itemText(item, t, { room: isRestyled(item) });
  const text = number === undefined ? all : `#${number} ${all}`;
  const pages = item.repeats ? t.list.repeatedPages(item.repeats.length + 1) : '';
  // The verdict and the note as marks, a thin space between the two.
  const marks = [STATUS_MARK[status], note === '' ? '' : NOTE_MARK].filter(Boolean).join('\u2009');
  // What is left for the text by the pages, the marks and the number (its
  // figures all as wide as a nought), each in its size and after a gap.
  const beside = (size: number, text: string, least = 0) => (text === '' ? 0 : LINE_GAP + Math.max(widthIn(family, size)(text), least));
  const room =
    props.width -
    LINE_FRAME -
    beside(12, pages) -
    beside(13, marks, LEAST_MARKS) -
    beside(11, number === undefined ? '' : `#${number}`.replace(/\d/g, '0'));
  const line = listLine(item, t, { room, width: widthIn(family, 14), often: props.often });
  // What is written of it for the change history says more than the names its line has no room for.
  const told = toldOf(item, t);
  const names = place === '' || told !== '' ? '' : namesLeftOut(item, line, t);
  // Two that have no room beside each other share it; one that is short leaves the other what it does not need.
  const under = props.width - UNDER_FRAME;
  const quiet = widthIn(family, 12);
  const least = Math.max(under / 2, under - LINE_GAP - quiet(names));
  return (
    <div className="list-row" role="listitem" style={{ top }} data-placed={place !== '' || told !== '' || undefined} data-picked={picked || undefined}>
      {/* In place of the square, under the pointer and while any is ticked. */}
      <button
        type="button"
        role="checkbox"
        className="tick"
        aria-checked={picked}
        aria-label={`${t.several.tick}: ${text}`}
        title={`${t.several.tick}\n${kindName}`}
        onClick={(event) => {
          if (!isSecondClick(event)) onTick(item, heldIn(event));
        }}
      />
      <button
        type="button"
        className="item"
        data-kind={item.kind}
        data-status={status}
        data-id={item.id}
        aria-current={selected || undefined}
        title={[text, place, toldInFull(item, t)].filter(Boolean).join('\n')}
        onClick={(event) => onPress(item, heldIn(event))}
      >
        <span className="swatch" data-kind={item.kind} title={kindName} />
        <span className="item-text">{line.body}</span>
        {line.tail !== '' && <span className="item-tail">{line.tail}</span>}
        {pages !== '' && <span className="item-pages">{pages}</span>}
        {/* The marks; in words in the tooltip, and for a screen reader. */}
        {marks !== '' && (
          <span
            className="item-status"
            data-status={status}
            title={t.list.reviewed(status === 'unreviewed' ? null : t.review[status], note || null)}
          >
            <span aria-hidden>{marks}</span>
            <span className="unseen">{t.list.reviewed(status === 'unreviewed' ? null : t.review[status], note || null)}</span>
          </span>
        )}
        {number !== undefined && <span className="item-number">#{number}</span>}
        {(place !== '' || told !== '') && (
          <span className="item-under">
            {told !== '' && <span className="item-told">{told}</span>}
            <span className="item-place" style={names === '' ? undefined : { flex: 'none', maxWidth: least }}>
              {names === '' ? placeToFit(item, t, (text) => quiet(text) <= under) : place}
            </span>
            {names !== '' && <span className="item-names">{names}</span>}
          </span>
        )}
      </button>
    </div>
  );
});

/**
 * The list column: what changed, one line per item, and under it where on
 * its sheet, grouped by page.
 *
 * A comparison can have tens of thousands of items. How high each line is
 * is known without drawing it, and only the lines in sight (and a few around
 * them) are in the document; the rest is empty space of the right height.
 */
/**
 * What became of a record of an earlier review: how many marks came back,
 * or why none did, and what to do for them to come back.
 */
function ResumedNote(props: {
  note: ResumeNote;
  /** How the files are compared now. */
  mode: CompareMode;
  onSwap: () => void;
  onMode: (mode: CompareMode) => void;
}) {
  const { note } = props;
  const t = useMessages();
  switch (note.kind) {
    case 'applied':
      return (
        <p className="list-note" role="status">
          {t.resume.applied(note.name, note.applied, note.written, note.missing)}
          {note.switched && (
            <>
              <br />
              {t.resume.switched(t.mode.options[props.mode].short)}
            </>
          )}
        </p>
      );
    case 'reversed':
      return (
        <p className="list-suggest">
          {t.resume.reversed(note.name)}
          <button type="button" onClick={props.onSwap}>
            {t.list.swapAction}
          </button>
        </p>
      );
    case 'otherMode':
      return (
        <p className="list-suggest">
          {t.resume.otherMode(note.name, t.mode.options[note.mode].short)}
          <button type="button" onClick={() => props.onMode(note.mode)}>
            {t.list.suggestAction[note.mode]}
          </button>
        </p>
      );
    case 'otherFiles':
      return (
        <p className="list-alert" role="alert">
          {t.resume.otherFiles(note.name)}
        </p>
      );
    case 'notRecord':
      return (
        <p className="list-alert" role="alert">
          {t.resume.notRecord(note.name)}
        </p>
      );
    case 'several':
      return (
        <p className="list-alert" role="alert">
          {t.resume.several}
        </p>
      );
  }
}

export function ChangeList(props: Props) {
  const { items, pages, unfiltered, listed, filter, onFilter, showMoved, onToggleMoved, selectedId, onPress, picked, done, failed } =
    props;
  const flow = props.mode === 'flow';
  const t = useMessages();
  const summary = useMemo(() => summarize(items, props.mode), [items, props.mode]);
  const groups = useMemo(() => groupItems(listed), [listed]);
  const rows = useMemo(() => listRows(groups), [groups]);
  const rowOf = useMemo(() => {
    const at = new Map<string, number>();
    rows.forEach((row, index) => {
      if (row.item) at.set(row.item.id, index);
    });
    return at;
  }, [rows]);
  const places = useMemo(() => new Map(listed.map((item) => [item.id, whereText(item, t)])), [listed, t]);
  const tops = useMemo(() => rowTops(rows, ({ item }) => (item && (places.get(item.id) !== '' || toldOf(item, t) !== '') ? PLACED_HEIGHT : ROW_HEIGHT)), [rows, places, t]);

  // A box chosen in with the mouse is let go of, so that the keys are those
  // of the list and the pages again, not those that open it or go through its
  // lines. Whoever came to it by key goes on from there.
  const pressed = useRef(false);
  const byMouse = {
    onPointerDown: () => {
      pressed.current = true;
    },
    onKeyDown: () => {
      pressed.current = false;
    },
  };
  const letGo = (select: HTMLSelectElement) => {
    if (pressed.current) select.blur();
    pressed.current = false;
  };

  // The pane scrolls the numbers and notes (the head) away with the lines;
  // the progress and the filters (the fixed part) stay at its top, and the
  // lines go under them. `top` and `height` are in the lines' own terms: how
  // far they are scrolled under the fixed part, and how much of them shows.
  const scrollRef = useRef<HTMLDivElement>(null);
  const headRef = useRef<HTMLDivElement>(null);
  const stickyRef = useRef<HTMLDivElement>(null);
  const [pane, setPane] = useState({ top: 0, height: 0, width: 0, head: 0, sticky: 0 });
  useLayoutEffect(() => {
    const element = scrollRef.current;
    const head = headRef.current;
    const sticky = stickyRef.current;
    if (!element || !head || !sticky) return;
    const measure = () => {
      const { scrollTop, clientHeight, clientWidth } = element;
      const headHeight = head.offsetHeight;
      const stickyHeight = sticky.offsetHeight;
      const next = {
        top: Math.max(0, scrollTop - headHeight),
        height: Math.max(0, scrollTop + clientHeight - Math.max(headHeight + stickyHeight, scrollTop + stickyHeight)),
        // Without a scroll bar that takes room of its own.
        width: clientWidth,
        head: headHeight,
        sticky: stickyHeight,
      };
      setPane((before) =>
        before.top === next.top &&
        before.height === next.height &&
        before.width === next.width &&
        before.head === next.head &&
        before.sticky === next.sticky
          ? before
          : next,
      );
    };
    measure();
    element.addEventListener('scroll', measure, { passive: true });
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    observer.observe(head);
    observer.observe(sticky);
    return () => {
      element.removeEventListener('scroll', measure);
      observer.disconnect();
    };
  }, []);
  /** The pane as it is now: a filter just pressed has made the fixed part a line taller or lower. */
  const paneNow = (element: HTMLElement): ListPane => ({
    scrollTop: element.scrollTop,
    height: element.clientHeight,
    head: headRef.current?.offsetHeight ?? 0,
    sticky: stickyRef.current?.offsetHeight ?? 0,
  });

  /** A page by the numbers the two files have for it. */
  const pageName = (index: number) => {
    const page = pages[index];
    const number = (at: number | null | undefined) => (at == null ? null : at + 1);
    return t.list.page(number(page?.old), number(page?.new));
  };
  const headingText = (page: GroupPage) =>
    page === 'file'
      ? t.list.wholeFile
      : page === 'repeated'
        ? t.list.repeated
        : // Flowing text is listed by the pages of the new file.
          flow
          ? t.list.page(null, page + 1)
          : pageName(page);
  /** What the sheet of a page is called on its own paper (see sheetOfPair), or in flowing text the number printed on it; '' where it does not say. */
  const sheetHere = (page: GroupPage) =>
    typeof page !== 'number' ? '' : flow ? printedText(props.printed, page, t) : sheetOfPair(pages[page], t);
  /** A page with what its sheet is called, in one: for what is read out, and shown under the pointer. */
  const headingWhole = (page: GroupPage) => {
    const sheet = sheetHere(page);
    return sheet === '' ? headingText(page) : t.sheet.called(headingText(page), sheet);
  };
  /**
   * In words what it does, with how many: a box over boxes did not say which
   * it stands for. Not for a single item. `group`: the name of the group they are.
   */
  const pickButton = (of: readonly ChangeItem[], group: string | null, copy = false) => {
    const open = of.filter((item) => item.review.status === 'unreviewed').length;
    if ((open || of.length) < 2) return null;
    return (
      <button
        type="button"
        className="pick-several"
        title={t.several.pickThese(group)}
        tabIndex={copy ? -1 : undefined}
        onClick={(event) => {
          if (!isSecondClick(event)) props.onPickAll(of);
        }}
      >
        {allPicked(picked, of) ? t.several.letGo : t.several.pick(open || of.length, open > 0 && open < of.length)}
      </button>
    );
  };
  /**
   * A group's heading: what it is about, how many of its items need something
   * done, and how many are left to review. Where neither is, that it is
   * reviewed: said over an item that needs something done, that was read as
   * "dealt with". Under the pointer, a button that picks them, in place of
   * the counts. `copy`: the one kept in sight, of the heading in the list.
   */
  const heading = (row: ListRow, copy = false) => (
    <>
      <span className="page-group-name" title={headingWhole(row.page)}>
        {/* What people call the sheet by comes first, and louder than the page it has in the file. */}
        {sheetHere(row.page) !== '' && <span className="page-group-sheet">{sheetHere(row.page)}</span>}
        <span className="page-group-page">{headingText(row.page)}</span>
      </span>
      {pickButton(groups.find((group) => group.page === row.page)?.items ?? [], headingWhole(row.page), copy)}
      {row.needsAction! > 0 && (
        <span className="page-group-count" data-open>
          {marked(STATUS_MARK.rejected, t.list.needsAction(row.needsAction!))}
        </span>
      )}
      {row.open! > 0 ? (
        <span className="page-group-count" data-open>
          {t.list.groupOpen(row.open!)}
        </span>
      ) : (
        row.needsAction === 0 && <span className="page-group-count">{t.list.groupDone}</span>
      )}
    </>
  );

  // The selected line is kept in sight, wherever the selection came from;
  // once the filter has changed, the list starts at its top, or stays at the
  // selected line (see scrollForFilter).
  const last = useRef({ selectedId: null as string | null, filter });
  const countBefore = useRef(listed.length);
  const keptHead = useRef(false);
  useEffect(() => {
    const before = last.current;
    last.current = { selectedId, filter };
    const element = scrollRef.current;
    if (!element) return;
    const at = selectedId === null ? undefined : rowOf.get(selectedId);
    const row = at === undefined ? undefined : { top: tops[at]!, height: tops[at + 1]! - tops[at]! };
    const pane = paneNow(element);
    let top: number | null = null;
    if (row !== undefined && before.selectedId !== selectedId) {
      // The item selected for the reader when a record is read back (see
      // ResultView) is not a move of theirs: the list stays at its top, where
      // the note says what came back and what did not. Their first move
      // scrolls as usual.
      if (before.selectedId === null && props.resumed?.kind === 'applied' && !keptHead.current && pane.scrollTop === 0) {
        keptHead.current = true;
        return;
      }
      top = scrollToRow(pane, row, ROW_HEIGHT);
    } else if (!sameFilter(before.filter, filter)) {
      top = scrollForFilter(pane, row, listed.length > countBefore.current, ROW_HEIGHT);
    } else if (row !== undefined) {
      // 移動のみ folded or unfolded: the same item, in more lines or fewer.
      top = scrollForFilter(pane, row, true, ROW_HEIGHT);
    }
    if (top !== null) element.scrollTop = top;
    // Only when the selection changes, or the list it is in: not while the
    // list grows, which would pull the reader back from where they scrolled.
  }, [selectedId, showMoved, flow, filter.kind, filter.target, filter.status, filter.query, filter.numbers]);
  // How long the list was before the filter changed: kept up to date after the look at it above.
  useEffect(() => {
    countBefore.current = listed.length;
  }, [listed]);

  // Turned to another page: the list goes to that page's group, or to the
  // first one after it where the page has none.
  useEffect(() => {
    const element = scrollRef.current;
    if (!element || props.showPage === null) return;
    const { page } = props.showPage;
    const index = rows.findIndex((row) => row.item === null && typeof row.page === 'number' && row.page >= page);
    // Its heading right under the fixed part.
    if (index >= 0) element.scrollTop = paneNow(element).head + tops[index]!;
  }, [props.showPage]);

  // A line that was clicked keeps the keyboard focus, and its ring, when the
  // selection moves on by key: two lines would look selected. Let go of it.
  useEffect(() => {
    const focused = document.activeElement;
    if (
      focused instanceof HTMLElement &&
      scrollRef.current?.contains(focused) &&
      focused.dataset.id !== selectedId
    ) {
      focused.blur();
    }
  }, [selectedId]);

  // While the comparison runs, a nought is not a result yet.
  const count = (value: number) => (value === 0 && !done && !failed ? '–' : value);
  // How far the review has come, over all there is to review: narrowing the
  // list does not make what is left out reviewed. Page by page, what only
  // moved is apart: unfolding it does not change how much there is to do.
  const progress = useMemo(() => {
    let total = 0;
    let open = 0;
    let moved = 0;
    let movedOpen = 0;
    for (const item of items) {
      const unreviewed = item.review.status === 'unreviewed';
      if (item.kind === 'moved' && !flow) {
        moved++;
        if (unreviewed) movedOpen++;
      } else {
        total++;
        if (unreviewed) open++;
      }
    }
    return { total, open, moved, movedOpen };
  }, [items, flow]);
  const filtered = isFiltered(filter);
  // …and over what the list shows, which the keys step through.
  const openShown = useMemo(() => listed.filter((item) => item.review.status === 'unreviewed').length, [listed]);
  const facets = useMemo(() => facetCounts(unfiltered, filter, props.search), [unfiltered, filter, props.search]);
  // The counts with nothing filtered: the most each can be. Each count keeps
  // room for as many digits as that, so that a button does not narrow when
  // the list is narrowed: narrower, the buttons went onto fewer lines, and
  // the one for numbers moved from under the mouse (a tester pressed an
  // item of the list instead).
  const most = useMemo(() => facetCounts(unfiltered, NO_FILTER, props.search), [unfiltered, props.search]);
  const digits = (count: number) => ({ minWidth: `${String(count).length}ch` });
  // The choices of what changed: tables only where some change is in one;
  // flowing text has no line segments and no pages, and no choice at all
  // where no change is in a table.
  const targets = TARGETS.filter((target) => (target === 'table' ? most.target.table > 0 : !flow || target === 'text'));
  // Words that are in no item at all: said with what the search looks in, the
  // text that changed. "Nothing matches" would read as "not in the file".
  const foundNothing = searchKey(filter.query) !== '' && facets.found === 0;
  // Found, and hidden by the rest of the filter: "nothing matches" was read
  // as "not there", of an item that was (#160 under the numbers button).
  const hiddenByOthers = listed.length === 0 && searchKey(filter.query) !== '' && facets.found > 0;
  const kindName = (item: ChangeItem) =>
    flow && item.kind === 'moved' ? t.csv.movedText : t.csv.kind[item.kind];
  const kinds = kindsOf(props.mode, showMoved);
  // Counted under both: the numbers on the buttons add up to more than all.
  const movedChanged = useMemo(() => unfiltered.filter(movedAndChanged).length, [unfiltered]);
  const toggleKind = (kind: ChangeKind) => onFilter((before) => ({ ...before, kind: before.kind === kind ? null : kind }));
  // A note that names only some of the pages can name all of them.
  const [allPages, setAllPages] = useState(false);
  const morePages = (pages: SidePages | null) =>
    !allPages &&
    cut(pages) && (
      <button type="button" className="list-more" onClick={() => setAllPages(true)}>
        {t.list.allPages}
      </button>
    );

  // Said with the other note where it is on no page but those that one names.
  const repennedPages = new Set(props.repenned?.pages.new);
  const throughTextToo = props.throughText !== null && props.throughText.pages.new.every((page) => repennedPages.has(page));

  const { from, to } = visibleRows(pane, tops, EXTRA_ROWS);
  const { fontFamily } = getComputedStyle(document.body);
  // The heading of the group at the top of the pane stays in sight.
  const topIndex = rowAt(tops, pane.top);
  const topRow = rows[topIndex];
  const pinned = topRow ? rows[topRow.heading]! : null;
  // The heading of the next group, coming up under the pinned one, pushes it
  // up and out of the way: the two are never drawn over each other.
  const below = rows[topIndex + 1];
  const pushed = below && below.item === null ? Math.min(0, tops[topIndex + 1]! - pane.top - ROW_HEIGHT) : 0;
  const { total, open, moved, movedOpen } = progress;
  const needsAction = useMemo(() => items.filter((item) => item.review.status === 'rejected').length, [items]);
  const onlyNeedsAction = sameFilter(filter, NEEDS_ACTION);
  // What the progress says while items are open, and once none are. Both
  // are laid out in the same place, the one not in force hidden: the place is
  // as tall as the longer of the two from the first verdict to the last. When
  // it changed at the last, the filters under it moved under a mouse on its
  // way to them (a line less beside a short text, a line more where the
  // words for "all reviewed" are the longer).
  const openText =
    // The number above counts 追加・削除・変更 only: this one has 未説明
    // too, and says so, or the two do not agree.
    t.list.remaining(Math.max(open, 1), total) +
    (!flow && summary.unexplained > 0 ? t.list.withUnexplained(summary.unexplained) : '');
  const doneText = moved > 0 && movedOpen > 0 && !showMoved ? t.list.reviewedBut(total, movedOpen) : t.list.allReviewed(total);
  const movedShown = !flow && showMoved && moved > 0;

  // Every line has its box while one that is listed is ticked.
  const picking = useMemo(() => picked.ids.size > 0 && listed.some((item) => picked.ids.has(item.id)), [picked.ids, listed]);

  if (props.asking) {
    return (
      <aside className="list" data-asking>
        <div className="ask" role="group" aria-label={t.mode.label}>
          <p className="ask-question">{t.ask.question}</p>
          {(['fixed', 'flow'] as const).map((value) => (
            <button key={value} type="button" className="ask-option" onClick={() => props.onSuggestion(value)}>
              <span className="ask-title">{t.ask.as[value]}</span>
              <span className="ask-compares">{t.mode.options[value].compares}</span>
            </button>
          ))}
          <p className="ask-note">{t.ask.later}</p>
        </div>
      </aside>
    );
  }

  return (
    <aside className="list" data-mode={props.mode} data-picking={picking || undefined}>
      {/* The numbers and the notes go up and away with the list; what the
          review is worked with (how far it has come, the search and the
          filters) stays at the top. Fixed, they left the list a few lines at
          1280 × 800 with the bar under the drawing open. */}
      <div className="list-scroll" ref={scrollRef} style={{ ['--list-sticky' as string]: `${pane.sticky}px` }}>
        <div className="list-head" ref={headRef}>
          <div className="counts">
            <div className="count">
              <span className="count-number">{count(summary.changes)}</span>
              <span className="count-name">{t.list.changes[props.mode]}</span>
            </div>
            {!flow && (
              <>
                {/* Pressed, the list has 未説明 alone: what the tool could not explain, one after the other. */}
                <button
                  type="button"
                  className="count"
                  data-kind="unexplained"
                  data-some={summary.unexplained > 0}
                  aria-pressed={filter.kind === 'unexplained'}
                  disabled={summary.unexplained === 0 && filter.kind !== 'unexplained'}
                  title={t.list.unexplainedHint}
                  onClick={() => toggleKind('unexplained')}
                >
                  <span className="count-number">{count(summary.unexplained)}</span>
                  <span className="count-name">{t.list.unexplained}</span>
                </button>
                <button
                  type="button"
                  className="count"
                  aria-expanded={showMoved}
                  disabled={summary.moved === 0}
                  title={t.list.movedHint}
                  onClick={onToggleMoved}
                >
                  <span className="count-number">{count(summary.moved)}</span>
                  {/* A fold, and it says so: a triangle to the right while closed, down while open. */}
                  <span className="count-name">
                    {t.list.moved}
                    <span className="fold-mark count-fold" data-open={showMoved} aria-hidden />
                  </span>
                </button>
              </>
            )}
          </div>
          {/* What 未説明 is, said where it first shows: the number alone does not tell. */}
          {!flow && summary.unexplained > 0 && <p className="list-explain">{t.list.unexplainedNote}</p>}
          {/* The files may be the wrong way round: then every item says the opposite
              of what happened. That comes before anything else, and stands out. */}
          {props.swapped && (
            <p className="list-suggest" data-urgent>
              {t.list.swapped(props.swapped.old, props.swapped.new)}
              <button type="button" onClick={props.onSwap}>
                {t.list.swapAction}
              </button>
            </p>
          )}
          {/* The tool put the two files in this order, not the system: why, and the way back. */}
          {props.ordered && (
            <p className="list-note" role="status">
              {t.list.ordered(props.ordered.by)}
            </p>
          )}
          {/* A record of an earlier review that was put in: right after what was done with it. */}
          {props.resumed && (
            <ResumedNote note={props.resumed} mode={props.mode} onSwap={props.onSwap} onMode={props.onSuggestion} />
          )}
          {/* The list starts without the marks given the other way: they are not lost, and where they are. */}
          {props.otherKept && (
            <p className="list-note" role="status">
              {t.list.otherKept(t.mode.options[props.otherKept.mode].short, props.otherKept.count, props.otherKept.unsaved)}
            </p>
          )}
          {/* Nobody chose how to compare: which way it is, what that way leaves out, and the way to the other.
              Flowing text leaves lines and pictures out, so there it is not to be read past, and the button
              is with it; page by page leaves nothing out, and is one quiet line. Where the other way is suggested below, with its reason and its button, the rest
              is left to that line. */}
          {props.recognized ? (
            flow ? (
              <p className="list-kind" data-kind="flow" role="status">
                {t.list.recognized.flow.found}
                <button type="button" onClick={() => props.onSuggestion('fixed')}>
                  {t.list.recognized.flow.switch}
                </button>
              </p>
            ) : (
              <p className="list-kind" data-kind="fixed" role="status">
                {t.list.recognized.fixed.found}
                {!props.suggestion && (
                  <>
                    {t.list.recognizedThen}
                    <button type="button" className="list-kind-switch" onClick={() => props.onSuggestion('flow')}>
                      {t.list.recognized.fixed.switch}
                    </button>
                  </>
                )}
              </p>
            )
          ) : (
            flow && <p className="list-note">{t.list.textOnly}</p>
          )}
          {/* Flowing text: the pages that were not compared, before what to do about it. */}
          {props.textless && some(props.textless) && (
            <p className="list-alert">
              {t.list.textless(props.textless, allPages)}
              {morePages(props.textless)}
            </p>
          )}
          {props.suggestion && (
            <p className="list-suggest">
              {t.list.suggest[props.suggestion.why]}
              <button type="button" onClick={() => props.onSuggestion(props.suggestion!.mode)}>
                {t.list.suggestAction[props.suggestion.mode]}
              </button>
            </p>
          )}
          {failed && <p className="list-alert">{props.timedOut ? t.list.timedOut : t.list.failed}</p>}
          {/* Flowing text was asked for: why the switch above says the other way. */}
          {props.noText && <p className="list-alert">{t.list.noText}</p>}
          {/* A file of pictures alone: which one, and why the other one is listed as added or removed. */}
          {props.imageOnly && (props.imageOnly.old || props.imageOnly.new) && (
            <p className="list-alert">{t.list.imageOnly(props.imageOnly)}</p>
          )}
          {/* Page by page: why the text on these pages is listed as lines. */}
          {props.outlined && some(props.outlined) && (
            <p className="list-alert">
              {t.list.outlined(props.outlined, allPages)}
              {morePages(props.outlined)}
            </p>
          )}
          {/* …and why the text of the other file is listed as added or removed there. */}
          {props.pictured && some(props.pictured) && (
            <p className="list-alert">
              {t.list.pictured(props.pictured, allPages)}
              {morePages(props.pictured)}
            </p>
          )}
          {/* Lines that are thicker all over the sheet: that this was seen, and is not in the list. The
              other thing that is not, in as few words as can be: two notes took a third of the panel. */}
          {props.repenned && (
            <p className="list-note">
              {t.list.repenned(props.repenned.pages, props.repenned.widths, props.repenned.dashes, allPages)}
              {throughTextToo && t.list.throughTextToo(props.throughText!.places)}
              {morePages(props.repenned.pages)}
            </p>
          )}
          {props.throughText && !throughTextToo && (
            <p className="list-note">
              {t.list.throughText(props.throughText.pages, props.throughText.places, allPages)}
              {morePages(props.throughText.pages)}
            </p>
          )}
          {/* Nothing changed: where some pages could not be compared, in what could. */}
          {done && items.length === 0 && (
            <p className="list-none">
              {props.identical
                ? t.list.identical
                : props.textless && some(props.textless)
                  ? t.list.noneCompared
                  : t.list.none}
            </p>
          )}
          {/* The same file twice is most likely the wrong file: what to do then. */}
          {done && props.identical && (
            <p className="list-identical">
              {t.list.identicalHint}
              <button type="button" onClick={props.onNew}>
                {t.list.chooseAgain}
              </button>
            </p>
          )}
        </div>
        <div className="list-sticky" ref={stickyRef}>
          {/* While it runs, the list says so, and why its items have no numbers yet. */}
          {props.running && (
            <p className="list-running" role="status">
              {t.list.running(props.running.done, props.running.total)}
            </p>
          )}
          {done && (total > 0 || movedShown) && (
            // Not grey while items that only moved are open, folded or not: "all
            // reviewed (but 4 moved only)" in grey was read as done.
            <div className="list-remaining" data-open={open > 0 || movedOpen > 0}>
              <p className="list-remaining-text">
                {total > 0 && (
                  <span className="list-remaining-either">
                    <span data-now={open > 0}>{openText}</span>
                    <span data-now={open === 0}>{doneText}</span>
                  </span>
                )}
                {movedShown && (
                  <span className="list-remaining-either">
                    <span data-now={movedOpen > 0}>{t.list.movedRemaining(Math.max(movedOpen, 1), moved)}</span>
                    <span data-now={movedOpen === 0}>{t.list.movedAllReviewed(moved)}</span>
                  </span>
                )}
              </p>
              {/* A line of its own, whatever the length of the text above: beside
                  a short one, it took a line less. Both buttons are always there,
                  hidden while they have nothing to do: one that came up at the
                  first verdict pushed the list down by a line, under a mouse on
                  its way to the search box. */}
              <span className="list-actions">
                {/* How many need something done, and a way to them: "all reviewed"
                    alone was read as "all fine". In this line: one of its own came
                    up at the first, and pushed the list down. */}
                {/* It says how many: pressed, it shows those, and nothing else
                    narrows them (with the numbers button still pressed, "5 need
                    action" showed 4, and a tester almost sent the list on). */}
                {needsAction > 0 && (
                  <button
                    type="button"
                    className="list-needs-action"
                    aria-pressed={onlyNeedsAction}
                    title={t.list.needsActionHint}
                    onClick={() => onFilter(onlyNeedsAction ? NO_FILTER : NEEDS_ACTION)}
                  >
                    {marked(STATUS_MARK.rejected, t.list.needsAction(needsAction))}
                  </button>
                )}
                <button
                  type="button"
                  onClick={props.onUndo}
                  title={props.undo ?? undefined}
                  disabled={props.undo === null}
                  data-idle={props.undo === null}
                >
                  <span aria-hidden>↶ </span>
                  {t.list.undo}
                </button>
                <button
                  type="button"
                  onClick={props.onNext}
                  title={openShown > 0 ? t.list.nextHint : undefined}
                  aria-keyshortcuts="N"
                  disabled={openShown === 0}
                  data-idle={openShown === 0}
                >
                  {t.list.next}
                  <kbd>N</kbd>
                </button>
              </span>
            </div>
          )}
          {(unfiltered.length > 0 || filtered) && (
            <div className="list-filter">
              <input
                type="search"
                className="list-search"
                value={filter.query}
                placeholder={t.list.search}
                aria-label={t.list.search}
                onChange={(event) => {
                  const query = event.target.value;
                  onFilter((before) => ({ ...before, query }));
                }}
                onKeyDown={(event) => {
                  // Picking a word of an input method is not done with the search yet.
                  if (isComposing(event)) return;
                  // Enter goes to the first item found, and leaves the box to the keys.
                  if (event.key === 'Enter' && listed[0]) {
                    onPress(listed[0], NOT_HELD);
                    event.currentTarget.blur();
                  } else if (event.key === 'Escape' && filter.query !== '') {
                    event.preventDefault();
                    onFilter((before) => ({ ...before, query: '' }));
                  }
                }}
              />
              {/* One kind at a time; pressed again, every kind. Then the items
                  where a number changed, with whatever kind is pressed. */}
              <div className="list-kinds">
                <span className="list-kinds-group" role="group" aria-label={t.list.kinds}>
                  {kinds.map((kind) => (
                    <button
                      key={kind}
                      type="button"
                      aria-pressed={filter.kind === kind}
                      disabled={facets.kind[kind] === 0 && filter.kind !== kind}
                      title={(kind === 'changed' || kind === 'moved') && movedChanged > 0 ? t.list.movedAndChanged(movedChanged) : undefined}
                      onClick={() => toggleKind(kind)}
                    >
                      {/* What the frames on the page mean, where it is read first;
                          not of a kind there is none of, whose frame is nowhere.
                          As wide with a filter as without, like the counts. */}
                      {most.kind[kind] > 0 && <span className="swatch" data-kind={kind} aria-hidden />}
                      {kind === 'moved' ? (flow ? t.csv.movedText : t.csv.kind.moved) : t.csv.kind[kind]}
                      <span className="list-kind-count" style={digits(most.kind[kind])}>
                        {facets.kind[kind]}
                      </span>
                    </button>
                  ))}
                </span>
                <button
                  type="button"
                  className="list-numbers"
                  aria-pressed={filter.numbers}
                  disabled={facets.numbers === 0 && !filter.numbers}
                  title={t.list.numbersHint}
                  onClick={() => onFilter((before) => ({ ...before, numbers: !before.numbers }))}
                >
                  {t.list.numbers}
                  <span className="list-kind-count" style={digits(most.numbers)}>
                    {facets.numbers}
                  </span>
                </button>
                <PaletteSwitch />
              </div>
              {/* What changed (text, tables, line segments, pages), and how far it was reviewed: a choice each. */}
              <div className="list-choices">
                {targets.length > 1 && (
                  <select
                    {...byMouse}
                    aria-label={t.list.targets.label}
                    value={filter.target ?? ''}
                    data-chosen={filter.target !== null}
                    onChange={(event) => {
                      const target = (event.target.value || null) as TargetFilter | null;
                      onFilter((before) => ({ ...before, target }));
                      letGo(event.target);
                    }}
                  >
                    <option value="">{t.list.targets.any}</option>
                    {targets.map((target) => (
                      <option key={target} value={target} disabled={facets.target[target] === 0 && filter.target !== target}>
                        {t.list.withCount(t.list.targets[target], facets.target[target])}
                      </option>
                    ))}
                  </select>
                )}
                <select
                  {...byMouse}
                  aria-label={t.list.statuses.label}
                  value={filter.status ?? ''}
                  data-chosen={filter.status !== null}
                  onChange={(event) => {
                    const status = (event.target.value || null) as StatusFilter | null;
                    onFilter((before) => ({ ...before, status }));
                    letGo(event.target);
                  }}
                >
                  <option value="">{t.list.statuses.any}</option>
                  {STATUSES.map((status) => (
                    <option key={status} value={status} disabled={facets.status[status] === 0 && filter.status !== status}>
                      {t.list.withCount(
                        marked(status === 'noted' ? NOTE_MARK : STATUS_MARK[status], t.list.statuses[status]),
                        facets.status[status],
                      )}
                    </option>
                  ))}
                </select>
              </div>
              {filtered && (
                <div className="list-shown">
                  <p role="status">
                    {listed.length > 0
                      ? t.list.shown(listed.length, openShown)
                      : foundNothing
                        ? t.list.noTextMatch(filter.query.trim())
                        : hiddenByOthers
                          ? t.list.hiddenByFilters(filter.query.trim(), facets.found)
                          : t.list.noMatch}
                  </p>
                  {/* Below, whatever the length of what is over them: the list under it does not move as that changes. */}
                  {pickButton(listed, null)}
                  {/* Also where the list has some: it has only those that changed. */}
                  {(foundNothing || isWords(filter.query)) && (
                    <button type="button" className="pick-several" onClick={() => props.onFind(filter.query.trim())}>
                      {t.list.findOnPages}
                    </button>
                  )}
                  {hiddenByOthers ? (
                    <button type="button" onClick={() => onFilter({ ...NO_FILTER, query: filter.query })}>
                      {t.list.clearOthers}
                    </button>
                  ) : (
                    <button type="button" onClick={() => onFilter(NO_FILTER)}>
                      {t.list.clearFilter}
                    </button>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
        {pinned && (
          // A copy of the heading in the list, which a screen reader has read already.
          <div className="list-pinned" aria-hidden>
            <h2 className="page-group-title" style={pushed < 0 ? { transform: `translateY(${pushed}px)` } : undefined}>
              {heading(pinned, true)}
            </h2>
          </div>
        )}
        <div className="list-rows" role="list" style={{ height: tops[rows.length] }}>
          {rows.slice(from, to).map((row, n) => {
            const top = tops[from + n]!;
            return row.item ? (
              <Row
                key={row.item.id}
                item={row.item}
                number={props.numbers?.get(row.item.id)}
                selected={row.item.id === selectedId}
                place={places.get(row.item.id) ?? ''}
                top={top}
                width={pane.width}
                family={fontFamily}
                often={props.often}
                onPress={onPress}
                picked={picked.ids.has(row.item.id)}
                onTick={props.onTick}
                kindName={kindName(row.item)}
              />
            ) : (
              <h2 className="list-row page-group-title" key={`page ${row.page}`} style={{ top }}>
                {heading(row)}
              </h2>
            );
          })}
        </div>
      </div>
    </aside>
  );
}
