import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { PdfDocument } from '../core/engine';
import { findIn, findPage, inRows, queryOf, type FindPage, type Query } from '../core/find';
import type { Rect } from '../core/geometry';
import type { Found } from '../viewer/MarkerLayer';
import type { Side } from '../viewer/markers';

type Doc = PdfDocument<HTMLCanvasElement>;

/** One place where the words are. */
export interface Hit {
  side: Side;
  page: number;
  /** Which of those on the page. */
  n: number;
  boxes: readonly Rect[];
}

/** The words on each page of a file read so far; undefined where it is not. */
type Pages = readonly (readonly (readonly Rect[])[] | undefined)[];

const SIDES: readonly Side[] = ['new', 'old'];
/** So long after the last letter typed the search begins. */
const TYPED_MS = 160;
/** While the pages are read, what was found is shown anew this often. */
const SHOWN_MS = 120;
/** So long the pages are searched in one go, before the reader's hand comes first again. */
const SLICE_MS = 24;

export interface Finding {
  open: boolean;
  text: string;
  side: Side;
  current: Hit | null;
  /** How many there are in each file so far, and which of them the current one is (from 1). */
  counts: Record<Side, number>;
  at: number;
  /** Something is looked for: what was typed, or, for a moment, what was typed before. */
  asked: boolean;
  /** …and not all of the pages are read. */
  reading: boolean;
  /** Something is looked for, all is read, and it is nowhere. */
  none: boolean;
  /** Pages of each file that have no text to look in. */
  textless: Record<Side, number>;
  show: (text?: string) => void;
  /** The words stay in the box for the next time. */
  close: () => void;
  /** `typing`: more letters are to come from the input method. */
  type: (text: string, typing: boolean) => void;
  step: (delta: 1 | -1) => void;
  pickSide: (side: Side) => void;
  /** The words on a page, to be marked there: the same object as long as they are the same. Another function where any may be others. */
  foundOn: (side: Side, page: number | null) => Found | null;
}

/**
 * Words looked for on the pages of both files, changed or not (⌘F, Ctrl+F).
 * The text is read page by page, from the page on screen on, when it is first
 * asked for; the pages are parsed in the engine's own thread.
 *
 * `rows`: the texts of a page are in no order to go by (see inRows).
 * `start`: the page of each file on screen.
 */
export function useFind(docs: Record<Side, Doc>, rows: boolean, start: () => Record<Side, number>, onGo: (hit: Hit) => void): Finding {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState('');
  const [query, setQuery] = useState<Query | null>(null);
  const [side, setSide] = useState<Side>('new');
  const [current, setCurrent] = useState<Hit | null>(null);
  /** The first place from the page on screen on is still to be found: in this file, or else in the other. */
  const [seek, setSeek] = useState<{ side: Side; from: Record<Side, number>; orElse: boolean } | null>(null);
  const latest = useRef({ start, onGo });
  latest.current = { start, onGo };

  // The text of the pages, kept as long as the two files are.
  const texts = useRef<Record<Side, FindPage[]>>({ old: [], new: [] });
  const [read, setRead] = useState(0);
  const total = docs.old.pages.length + docs.new.pages.length;
  const wanted = open && query !== null;
  useEffect(() => {
    if (!wanted) return;
    let live = true;
    let shown = 0;
    const count = () => SIDES.reduce((sum, of) => sum + texts.current[of].filter(Boolean).length, 0);
    const from = latest.current.start();
    const readAll = async (of: Side) => {
      const { length } = docs[of].pages;
      for (let n = 0; n < length && live; n++) {
        const page = (from[of] + n) % length;
        if (texts.current[of][page]) continue;
        // A page that cannot be read has nothing to find; the rest go on.
        const found = findPage(await docs[of].texts(page).catch(() => []));
        texts.current[of][page] = found;
        if (!live || performance.now() - shown < SHOWN_MS) continue;
        shown = performance.now();
        setRead(count());
      }
      if (live) setRead(count());
    };
    for (const of of SIDES) void readAll(of);
    return () => {
      live = false;
    };
  }, [wanted, docs.old, docs.new]);

  /** Where the page was when the words began to be typed: each letter more looks on from there, unless the reader went elsewhere meanwhile. */
  const from = useRef<Record<Side, number>>({ old: 0, new: 0 });
  const searched = useRef<{ query: Query | null; rows: boolean } & Record<Side, (readonly (readonly Rect[])[])[]>>({ query: null, rows, old: [], new: [] });
  const [slice, setSlice] = useState(0);
  const { hits, more } = useMemo<{ hits: Record<Side, Pages>; more: boolean }>(() => {
    if (searched.current.query !== query || searched.current.rows !== rows) searched.current = { query, rows, old: [], new: [] };
    if (!query) return { hits: { old: [], new: [] }, more: false };
    const known = searched.current;
    const until = performance.now() + SLICE_MS;
    let more = false;
    for (const of of SIDES) {
      const { length } = docs[of].pages;
      for (let k = 0; k < length; k++) {
        const n = (from.current[of] + k) % length;
        const page = texts.current[of][n];
        if (!page || known[of][n]) continue;
        more = performance.now() > until;
        if (more) break;
        known[of][n] = rows ? inRows(findIn(page, query)) : findIn(page, query);
      }
      if (more) break;
    }
    return { hits: { old: [...known.old], new: [...known.new] }, more };
  }, [query, read, rows, slice, docs.old, docs.new]);
  useEffect(() => {
    if (!more) return;
    const timer = setTimeout(() => setSlice((n) => n + 1));
    return () => clearTimeout(timer);
  }, [hits, more]);
  const countOf = (pages: Pages) => pages.reduce((sum, page) => sum + (page?.length ?? 0), 0);
  const counts = { old: countOf(hits.old), new: countOf(hits.new) };
  const reading = wanted && (read < total || more);

  const goTo = useCallback((hit: Hit) => {
    setCurrent(hit);
    setSide(hit.side);
    latest.current.onGo(hit);
  }, []);
  const hitAt = (of: Side, page: number, n: number): Hit | null => {
    const boxes = hits[of][page]?.[n];
    return boxes ? { side: of, page, n, boxes } : null;
  };

  useEffect(() => {
    if (!seek || !query) return;
    /** The first from a page on; undefined while that is not known. */
    const first = (of: Side): Hit | null | undefined => {
      const { length } = docs[of].pages;
      for (let k = 0; k < length; k++) {
        const page = (Math.min(seek.from[of], length - 1) + k) % length;
        if (!hits[of][page]) return undefined;
        const hit = hitAt(of, page, 0);
        if (hit) return hit;
      }
      return null;
    };
    let hit = first(seek.side);
    if (hit === null && seek.orElse) hit = first(seek.side === 'new' ? 'old' : 'new');
    if (hit === undefined) return;
    setSeek(null);
    if (hit) goTo(hit);
  }, [seek, hits, query]);

  const typed = useRef<ReturnType<typeof setTimeout>>(undefined);
  const look = (next: string) => {
    clearTimeout(typed.current);
    const asked = queryOf(next);
    if (asked?.key === query?.key && asked?.spaces.join() === query?.spaces.join()) return false;
    const now = latest.current.start();
    if (!current || now[current.side] !== current.page) from.current = now;
    setQuery(asked);
    setCurrent(null);
    setSeek(asked && { side: 'new', from: from.current, orElse: true });
    return true;
  };
  useEffect(() => () => clearTimeout(typed.current), []);

  const step = (delta: 1 | -1) => {
    // Typed just now, and not looked for yet.
    if (look(text) || seek) return;
    if (!current) {
      if (query) setSeek({ side, from: latest.current.start(), orElse: true });
      return;
    }
    const all = hits[side].flatMap((page, p) => (page ?? []).map((_, n) => ({ p, n })));
    const now = all.findIndex(({ p, n }) => p === current.page && n === current.n);
    const next = all[(now + delta + all.length) % all.length];
    const hit = next && hitAt(side, next.p, next.n);
    if (hit) goTo(hit);
  };

  /** What was handed out for the places of a page: the same again as long as nothing else is to be marked. */
  const handed = useRef(new WeakMap<object, Found>());
  const foundOn = useCallback(
    (of: Side, page: number | null): Found | null => {
      const places = page === null ? undefined : hits[of][page];
      if (!open || !places || places.length === 0) return null;
      const at = current?.side === of && current.page === page ? current.n : -1;
      const last = handed.current.get(places);
      if (last?.at === at) return last;
      const found = { places, at };
      handed.current.set(places, found);
      return found;
    },
    [open, hits, current],
  );

  const at = current ? hits[current.side].slice(0, current.page).reduce((sum, page) => sum + (page?.length ?? 0), 0) + current.n + 1 : 0;
  const textlessOf = (of: Side) => texts.current[of].filter((page) => page && page.key === '').length;
  return {
    open,
    text,
    side,
    current,
    counts,
    at,
    asked: wanted,
    reading,
    none: wanted && !reading && counts.old + counts.new === 0,
    textless: { old: textlessOf('old'), new: textlessOf('new') },
    show: (words) => {
      setOpen(true);
      if (words === undefined) {
        // The words of the last time: how many there are, and where; the page stays where it is.
        if (!query) setQuery(queryOf(text));
        return;
      }
      setText(words);
      look(words);
    },
    close: () => {
      clearTimeout(typed.current);
      setOpen(false);
      setCurrent(null);
      setSeek(null);
      setQuery(null);
    },
    type: (words, typing) => {
      setText(words);
      clearTimeout(typed.current);
      if (!typing) typed.current = setTimeout(() => look(words), TYPED_MS);
    },
    step,
    pickSide: (next) => {
      if (current?.side === next) return step(1);
      setSide(next);
      setSeek({ side: next, from: latest.current.start(), orElse: false });
    },
    foundOn,
  };
}
