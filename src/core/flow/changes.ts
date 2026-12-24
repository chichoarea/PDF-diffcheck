import { center, containsPoint } from '../geometry';
import type { FlowParams } from '../params';
import type { ChangePart } from '../report';
import { comesNext, ordinal, stepBetween, type Ordinal, type Step } from './numbers';
import { widthOf, type Span } from './runs';
import { settle } from './settle';
import { gapAt, LABEL, pageAt, spansOf } from './stream';
import { pairsBetween, sameToken, textOf, type Token } from './tokens';
import { bodyFrom, clauseAt, firstsOf, type FlowSide } from './units';

// From "which word is which" to what a reader is told: one item for each
// sentence that changed, one for text that was put in or taken out as a
// whole, one for text that moved.

export interface FlowChange {
  kind: 'added' | 'removed' | 'changed' | 'moved';
  /**
   * The part that changed: of the first change, where a sentence has
   * several. The whole sentence if `sentence`; the first and the last number
   * if `renumbered`; all of the text for text that moved.
   */
  oldValue: string | null;
  newValue: string | null;
  /**
   * Where the changed words are in each file, a box for each line. A file
   * that has nothing of the item has one box of no width where it would stand.
   */
  oldSpans: Span[];
  newSpans: Span[];
  /** How many separate changes the sentence has. */
  count: number;
  /**
   * The changes one by one, in the order of the text: of a sentence that has
   * several, of text that moved and was changed a little on the way, of a
   * list that was numbered anew. A side is null where words were only put
   * in, or only taken out.
   */
  parts?: ChangePart[];
  /** For each change of a sentence that has several: which of `newSpans` it begins in; null where it put nothing in. */
  partSpans?: (number | null)[];
  /** The values are the whole sentence: it changed in too many places to list them. */
  sentence?: true;
  /** The items of a list, or the clauses of a contract, numbered anew. */
  renumbered?: true;
  /**
   * The sentence the change is in, as it reads in the file that has its
   * words (the new one, unless words were only taken out); cut short around
   * the change where it is long. None where the change is a sentence of its
   * own or the whole sentence, nor for text that moved or a list numbered anew.
   */
  context?: string;
}

/** Tokens from…to (the last one not included). */
type Range = readonly [from: number, to: number];

interface Hunk {
  /** What is there between two words that stayed: on either side possibly nothing. */
  old: Range[];
  new: Range[];
  /** The tokens the hunk stands before, on each side. */
  oldAt: number;
  newAt: number;
}

/** A run is slid by no more words than this. */
const MAX_SLIDE = 400;
/** A change in text without spaces is shown with this many characters of what follows… */
const CONTEXT = 3;
/** …or this many, rather than stop in the middle of an ending (「深度になっ」)… */
const CONTEXT_ENDING = 6;
/** …if it is itself no longer than this. */
const SHORT = 8;
/** Something put in or taken out that is no longer than this says nothing on its own (「り」)… */
const FRAGMENT = 2;
/** …nor does an ending of up to this many characters put on a word, or taken off it (「の場合」)… */
const ENDING = 4;
/** …and is shown with this many characters of the words it stands against… */
const AROUND = 4;
/** …or with the one word next to it, if that is no longer than this. */
const AROUND_WORD = 12;
/** Of a long sentence, about this many characters are given on either side of a change in it. */
const REACH = 50;
/** A word that is in more sentences than this tells none of them apart. */
const COMMON = 50;
const OPENERS = /^[([{「『【〔〈《]$/u;
const CLOSERS = /^[)\]}」』】〕〉》]$/u;
/** What ends a sentence. */
const FULL_STOPS = new Set(['.', '。', '!', '?', '！', '？']);
const HIRAGANA_END = /[\u3041-\u3096]$/u;
const HIRAGANA_START = /^[\u3041-\u3096]/u;
const DIGIT = /\p{Nd}/u;
const NUMBER = /^\P{L}?\p{Nd}/u;
/** 「1/4以下」, 「以内」: how much, of the number before it. */
const LIMIT = /^(?:以[上下内外降]|未満|未满|超え?|程度|前後|前后|左右)$/u;
/** A number and nothing else: 「3,000」, 「5 1/4」. */
const FIGURE = /^[±+−–△▲-]?\d[\d.,]*(?:[ -]\d+\/\d+|\/\d+)?$/u;
/** What a number after it is the number of, in text with spaces: 「Table 7」, 「Fig. 3」, 「JIS A 5308」. */
const NUMBERED = new RegExp(
  '^(?:tables?|tab|figures?|figs?|sections?|secs?|chapters?|chap|articles?|art|annex(?:es)?|appendix|clauses?|paragraphs?|para|parts?|pages?|pp?|' +
    'steps?|items?|notes?|types?|grades?|class|levels?|phases?|no|nos|numbers?|versions?|ver|rev|revision|equations?|eq|lines?|rows?|columns?|sheets?|' +
    'zones?|areas?|rooms?|details?|schedules?|drawings?|dwg|exhibits?|volumes?|vol|' +
    'jis|jas|jass|iso|iec|en|din|bs|nf|astm|aci|aisc|asce|aws|asme|ansi|ibc|ul|nfpa|gb|jgj|hj|jem|jec)' +
    '\\.?(?: [A-Z])?$',
  'iu',
);
/** 「φ8@200」, 「H-300×150×6.5×9」 (see tokens.ts). */
const SIZE = /[@×✕*±]/u;
/** What a number counts, where it is written with a space before it: a short unit… */
const UNIT = /^(?:mm|cm|dm|m|km|ft|yd|mg|g|kg|t|lbs?|oz|ml|L|gal|gpm|cfm|psi|psf|ksf|ksi|pcf|plf|Pa|kPa|MPa|kN|N|W|kW|MW|V|kV|mA|Hz|kHz|dB|sec|min|hrs?|days?|yrs?|ha)$/u;
/** …or a longer word, but none of those that go with any: 「2021 and」. */
const NO_COUNT = new Set(
  ('above after also among another anywhere because been before being below between both could during each either else even every following from ' +
    'have here however into more most must neither only other over said same shall should since some such than that their them then there these ' +
    'they this those through thus under unless until upon were what when where whereas whether which while whose will with within without would your').split(' '),
);
/** Two changes with no more than this between them, within one name, are one: 「カラー亜鉛鉄板 → 塗装亜鉛系めっき鋼板」. */
const KEPT = 2;
const NAME_START = /^(?![\u3041-\u3096])[\p{L}\p{N}]/u;
/** 「2026年2月9」: with what is counted, however long. */
const DIGIT_END = /\p{Nd}$/u;
/** 「3回」: what comes after how many. */
const COUNTER = /^[回本枚個个台人名件年月日時时分秒階阶層层段列行円元点度倍次辺边面箇]$/u;
const SINGLE_HAN = /^\p{Script=Han}$/u;
const HAN_END = /\p{Script=Han}$/u;
const KATAKANA_END = /[\u30a1-\u30fa\u30fc]$/u;
const KATAKANA_START = /^[\u30a1-\u30fa\u30fc]/u;
const PARTICLE = /^[\u3041-\u3096]$/u;
const KANA_ONLY = /^[\u3041-\u3096]+$/u;

const startsUnit = (units: Int32Array, at: number) => at === 0 || units[at] !== units[at - 1];
const endsUnit = (units: Int32Array, at: number) => at === units.length || units[at] !== units[at - 1];

/**
 * A run of words that was taken out (or put in) between two that stayed can
 * often be read several ways: "x [A. x] B" is as true as "[x A.] x B". Each
 * such run is moved to where it begins and ends with a sentence, if it can be.
 * `match` is for the side the runs are on, `back` for the other.
 */
function slide(
  match: Int32Array,
  back: Int32Array,
  side: FlowSide,
  otherLength: number,
  /** Told of every number of a list that is now another: this side's token, the other's. */
  renumbered: (at: number, other: number) => void,
): void {
  const { tokens, units } = side;
  const n = tokens.length;
  let s = 0;
  while (s < n) {
    if (match[s]! >= 0) {
      s++;
      continue;
    }
    let e = s;
    while (e < n && match[e]! < 0) e++;
    const left = s > 0 ? match[s - 1]! : -1;
    const right = e < n ? match[e]! : otherLength;
    let next = e;
    // Only where the other side has nothing at this place.
    if (right - left === 1) {
      const score = (from: number, to: number) =>
        (startsUnit(units, from) ? 1 : 0) + (endsUnit(units, to) ? 1 : 0);
      // 「(2) [A。(3)] B」 is better read 「[(2) A。] (3) B」 with (3) now numbered (2):
      // one number of a list may differ on the way.
      const renumbers = (a: Token, b: Token) => stepBetween(ordinal(a.text), ordinal(b.text)) !== null;
      let best = 0;
      let bestScore = score(s, e);
      for (let k = 1, numbers = 0; k <= MAX_SLIDE && s - k >= 0; k++) {
        if (match[s - k] !== left - (k - 1)) break;
        if (!sameToken(tokens[s - k]!, tokens[e - k]!)) {
          if (++numbers > 1 || !renumbers(tokens[s - k]!, tokens[e - k]!)) break;
        }
        if (score(s - k, e - k) > bestScore) {
          bestScore = score(s - k, e - k);
          best = -k;
        }
      }
      for (let k = 1, numbers = 0; k <= MAX_SLIDE && e + k - 1 < n; k++) {
        if (match[e + k - 1] !== right + (k - 1)) break;
        if (!sameToken(tokens[s + k - 1]!, tokens[e + k - 1]!)) {
          if (++numbers > 1 || !renumbers(tokens[s + k - 1]!, tokens[e + k - 1]!)) break;
        }
        if (score(s + k, e + k) > bestScore) {
          bestScore = score(s + k, e + k);
          best = k;
        }
      }
      // A number that differs is no longer the same word: it is a change of its own.
      const pair = (i: number, j: number) => {
        const is = sameToken(tokens[i]!, tokens[back[j]!]!);
        match[i] = is ? j : -1;
        back[j] = is ? i : -1;
        if (!is) renumbered(i, j);
      };
      for (let t = 1; t <= -best; t++) {
        const j = match[s - t]!;
        pair(e - t, j);
        match[s - t] = -1;
      }
      for (let t = 0; t < best; t++) {
        const j = match[e + t]!;
        pair(s + t, j);
        match[e + t] = -1;
      }
      if (best > 0) next = e + best;
    }
    s = next;
  }
}

/** Where each sentence begins and ends, and whether any word of it stayed. */
function sentences(side: FlowSide, match: Int32Array) {
  const first = firstsOf(side);
  const kept = new Uint8Array(first.length - 1);
  match.forEach((partner, i) => {
    if (partner >= 0) kept[side.units[i]!] = 1;
  });
  return { count: kept.length, first, kept };
}

/**
 * Where the text of each sentence begins: after the number it has as an item
 * of a list, if it has one. An item that moves within its list gets another
 * number and is the same item still. A number and nothing else is its own text.
 */
function bodies(side: FlowSide, units: { count: number; first: Int32Array }): Int32Array {
  return new Int32Array(units.count).map((_, u) => bodyFrom(side, units.first[u]!, units.first[u + 1]!));
}

const keyOf = (tokens: readonly Token[], from: number, to: number) => {
  let key = '';
  for (let i = from; i < to; i++) key += `${tokens[i]!.text}\u0000`;
  return key;
};

/** What there is to tell of two texts, and which word is which after all. */
export interface FlowOutcome {
  changes: FlowChange[];
  /** For every old word: the word of the new text it is, in its place or where it moved to; -1 where it is none. */
  same: Int32Array;
  /** The words of the sentences that moved, by the change that tells of it. */
  moves: Map<FlowChange, { old: Range; new: Range }>;
}

/** The changes between two texts whose words were paired (see flowOutcome). */
export const flowChanges = (
  older: FlowSide,
  newer: FlowSide,
  matched: Int32Array,
  params: Pick<FlowParams, 'diff' | 'moves' | 'sentences'>,
): FlowChange[] => flowOutcome(older, newer, matched, params).changes;

/**
 * The changes between two texts whose words were paired (`matched`, an old
 * word's partner in the new text, or -1). `again`: how many more times
 * sentences paired by chance may be let go of (see below).
 */
export function flowOutcome(
  older: FlowSide,
  newer: FlowSide,
  matched: Int32Array,
  params: Pick<FlowParams, 'diff' | 'moves' | 'sentences'>,
  again = 4,
): FlowOutcome {
  const A = older.tokens;
  const B = newer.tokens;
  const match = Int32Array.from(matched);
  const back = new Int32Array(B.length).fill(-1);
  match.forEach((j, i) => {
    if (j >= 0) back[j] = i;
  });
  /** For a number of a list that is now another number: which one. Neither is matched. */
  const numberTo = new Int32Array(A.length).fill(-1);
  const numberFrom = new Int32Array(B.length).fill(-1);
  const renumber = (i: number, j: number) => {
    numberTo[i] = j;
    numberFrom[j] = i;
  };
  slide(match, back, older, B.length, renumber);
  slide(back, match, newer, A.length, (j, i) => renumber(i, j));
  // A sentence that is one of the other text, and has a word or two in the
  // one before that, which is new: it is the one, and the other is new as a whole.
  settle(match, back, older, newer, params, (i) => (numberTo[i] = -1));
  settle(back, match, newer, older, params, (j) => {
    const i = numberFrom[j]!;
    if (i >= 0 && numberTo[i] === j) numberTo[i] = -1;
  });

  // ---- Whole sentences that are the same on both sides ----
  // Taken out in one place and put in at another: a move. Still in their
  // place (in a stretch the word comparison gave up on): nothing happened.
  const unitsA = sentences(older, match);
  const unitsB = sentences(newer, back);
  // The number a sentence has in a list is not part of what is compared here.
  const bodyA = bodies(older, unitsA);
  const bodyB = bodies(newer, unitsB);
  /** For a pair that is not the same word for word, by the old sentence: which of its words are which. */
  const alike = new Map<number, (readonly [number, number])[]>();
  const waiting = new Map<string, number[]>();
  const keysB: (string | null)[] = [];
  for (let v = 0; v < unitsB.count; v++) {
    const key = unitsB.kept[v] ? null : keyOf(B, bodyB[v]!, unitsB.first[v + 1]!);
    keysB.push(key);
    if (key === null) continue;
    const list = waiting.get(key);
    if (list) list.push(v);
    else waiting.set(key, [v]);
  }
  const partner = new Int32Array(unitsA.count).fill(-1);
  const taken = new Uint8Array(unitsB.count);
  let lastPartner = -1;
  for (let u = 0; u < unitsA.count; u++) {
    if (unitsA.kept[u]) {
      lastPartner = -1;
      continue;
    }
    const key = keyOf(A, bodyA[u]!, unitsA.first[u + 1]!);
    let v = -1;
    // Keep together what follows one another on both sides.
    if (lastPartner >= 0 && lastPartner + 1 < unitsB.count && !taken[lastPartner + 1] && keysB[lastPartner + 1] === key) {
      v = lastPartner + 1;
    } else {
      const list = waiting.get(key);
      while (list && list.length > 0 && taken[list[0]!]) list.shift();
      if (list && list.length > 0) v = list[0]!;
    }
    if (v >= 0) {
      partner[u] = v;
      taken[v] = 1;
      // Another number before the same text: the words of the text are which they were.
      if (keyOf(A, unitsA.first[u]!, bodyA[u]!) !== keyOf(B, unitsB.first[v]!, bodyB[v]!)) {
        const length = unitsA.first[u + 1]! - bodyA[u]!;
        alike.set(u, Array.from({ length }, (_, t) => [bodyA[u]! + t, bodyB[v]! + t] as const));
      }
    }
    lastPartner = v;
  }


  // ---- …and sentences that are nearly the same ----
  // Taken out in one place and put in at another with a word or two changed
  // on the way: still a move, and what changed in it is told with it.
  const wordsIn = (tokens: readonly Token[], from: number, to: number) => {
    let words = 0;
    for (let i = from; i < to; i++) if (tokens[i]!.word) words++;
    return words;
  };
  /** One of a row of dots, from a name to its page: two lines of a list of contents may have those in common, and no more. */
  const isLeader = (tokens: readonly Token[], i: number) =>
    !tokens[i]!.word && (tokens[i - 1]?.text === tokens[i]!.text || tokens[i + 1]?.text === tokens[i]!.text);
  const saidIn = (tokens: readonly Token[], from: number, to: number) => {
    let said = 0;
    for (let i = from; i < to; i++) if (!isLeader(tokens, i)) said++;
    return said;
  };
  {
    const sentencesWith = new Map<string, number[]>();
    for (let v = 0; v < unitsB.count; v++) {
      if (unitsB.kept[v] || taken[v]) continue;
      const from = unitsB.first[v]!;
      const to = unitsB.first[v + 1]!;
      if (widthOf(textOf(newer.stream, B, from, to)) < params.moves.minAlikeWidth) continue;
      const seen = new Set<string>();
      for (let j = from; j < to; j++) {
        const { text, word } = B[j]!;
        if (!word || seen.has(text)) continue;
        seen.add(text);
        const list = sentencesWith.get(text);
        if (list) list.push(v);
        else sentencesWith.set(text, [v]);
      }
    }
    for (let u = 0; sentencesWith.size > 0 && u < unitsA.count; u++) {
      if (unitsA.kept[u] || partner[u]! >= 0) continue;
      const from = bodyA[u]!;
      const to = unitsA.first[u + 1]!;
      if (widthOf(textOf(older.stream, A, from, to)) < params.moves.minAlikeWidth) continue;
      const shared = new Map<number, number>();
      const seen = new Set<string>();
      for (let i = from; i < to; i++) {
        const { text, word } = A[i]!;
        if (!word || seen.has(text)) continue;
        seen.add(text);
        const list = sentencesWith.get(text);
        if (!list || list.length > COMMON) continue;
        for (const v of list) if (!taken[v]) shared.set(v, (shared.get(v) ?? 0) + 1);
      }
      // The few that share the most words are compared word by word.
      const candidates = [...shared].sort((p, q) => q[1] - p[1] || p[0] - q[0]).slice(0, 3);
      let best = -1;
      let bestShare = params.moves.minAlike;
      let bestPairs: (readonly [number, number])[] = [];
      for (const [v] of candidates) {
        const vFrom = bodyB[v]!;
        const vTo = unitsB.first[v + 1]!;
        const pairs = pairsBetween(A, from, to, B, vFrom, vTo);
        const same = pairs.filter(([i]) => !isLeader(A, i)).length;
        const share = (2 * same) / (saidIn(A, from, to) + saidIn(B, vFrom, vTo));
        if (share >= bestShare && (best < 0 || share > bestShare)) {
          best = v;
          bestShare = share;
          bestPairs = pairs;
        }
      }
      if (best >= 0) {
        partner[u] = best;
        taken[best] = 1;
        alike.set(u, bestPairs);
      }
    }
  }

  // How many sentences of each file say the same, word for word (their
  // numbers in a list not counted). A short sentence, to its full stop, that
  // is said nowhere else in either file is no likeness by chance: a footnote
  // set on another page. A cell of a table or a heading, without a full
  // stop, stays where it is wanted, though: one taken out of a table and the
  // same put in another are two changes as often as one move.
  const said = (side: FlowSide, units: { count: number; first: Int32Array }, body: Int32Array) => {
    const counts = new Map<string, number>();
    for (let u = 0; u < units.count; u++) {
      const key = keyOf(side.tokens, body[u]!, units.first[u + 1]!);
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    return counts;
  };
  const saidA = said(older, unitsA, bodyA);
  const saidB = said(newer, unitsB, bodyB);
  const ended = (tokens: readonly Token[], to: number) => {
    let at = to - 1;
    while (at > 0 && CLOSERS.test(tokens[at]!.text)) at--;
    return FULL_STOPS.has(tokens[at]?.text ?? '');
  };
  const onlyThere = (from: number, last: number) => {
    for (let unit = from; unit <= last; unit++) {
      const v = partner[unit]!;
      if (!ended(A, unitsA.first[unit + 1]!)) return false;
      if (saidA.get(keyOf(A, bodyA[unit]!, unitsA.first[unit + 1]!)) !== 1) return false;
      if (saidB.get(keyOf(B, bodyB[v]!, unitsB.first[v + 1]!)) !== 1) return false;
    }
    return true;
  };

  // The words before and after each token that stayed, for "still in its place".
  const stayedBefore = new Int32Array(A.length + 1).fill(-1);
  for (let i = 0; i < A.length; i++) stayedBefore[i + 1] = match[i]! >= 0 ? match[i]! : stayedBefore[i]!;
  const stayedAfter = new Int32Array(A.length + 1).fill(B.length);
  for (let i = A.length - 1; i >= 0; i--) stayedAfter[i] = match[i]! >= 0 ? match[i]! : stayedAfter[i + 1]!;


  const movedA = new Uint8Array(A.length);
  const movedB = new Uint8Array(B.length);
  /** For the words of a sentence that moved and changed: the word each still is. */
  const movedTo = new Int32Array(A.length).fill(-1);
  const moves: { old: Range; new: Range; inner: Hunk[] }[] = [];
  for (let u = 0; u < unitsA.count; ) {
    if (partner[u]! < 0) {
      u++;
      continue;
    }
    let last = u;
    while (last + 1 < unitsA.count && partner[last + 1] === partner[last]! + 1) last++;
    const oldRange: Range = [unitsA.first[u]!, unitsA.first[last + 1]!];
    const newRange: Range = [unitsB.first[partner[u]!]!, unitsB.first[partner[last]! + 1]!];
    const inPlace = stayedBefore[oldRange[0]]! < newRange[0] && newRange[1] - 1 < stayedAfter[oldRange[1]]!;
    // Long enough to be told apart from what is alike by chance, its number
    // not counted; or said there and nowhere else in either file.
    const moved =
      !inPlace &&
      wordsIn(A, bodyA[u]!, oldRange[1]) >= params.moves.minTokens &&
      (widthOf(textOf(older.stream, A, bodyA[u]!, oldRange[1])) >= params.moves.minWidth || onlyThere(u, last));
    const inner: Hunk[] = [];
    for (let unit = u; unit <= last && (inPlace || moved); unit++) {
      const from = unitsA.first[unit]!;
      const to = unitsA.first[unit + 1]!;
      const newFrom = unitsB.first[partner[unit]!]!;
      const newTo = unitsB.first[partner[unit]! + 1]!;
      const pairs = alike.get(unit);
      if (inPlace) {
        // The words that are the same stayed; the others are a change like any other.
        const same = pairs ?? Array.from({ length: to - from }, (_, t) => [from + t, newFrom + t] as const);
        for (const [i, j] of same) {
          match[i] = j;
          back[j] = i;
        }
      } else if (pairs) {
        // What changed in it: the words between those that are the same.
        // Its number in the list is not one of them: that it has another now is the move.
        let i0 = bodyA[unit]!;
        let j0 = bodyB[partner[unit]!]!;
        for (const [i, j] of [...pairs, [to, newTo] as const]) {
          if (i < to) movedTo[i] = j;
          if (i > i0 || j > j0) {
            inner.push({ old: i > i0 ? [[i0, i]] : [], new: j > j0 ? [[j0, j]] : [], oldAt: i0, newAt: j0 });
          }
          i0 = i + 1;
          j0 = j + 1;
        }
      }
    }
    if (moved) {
      movedA.fill(1, oldRange[0], oldRange[1]);
      movedB.fill(1, newRange[0], newRange[1]);
      moves.push({ old: oldRange, new: newRange, inner });
    }
    u = last + 1;
  }

  // ---- …and part of a sentence that moved, the same to the letter ----
  // A sentence cut by a figure or a footnote, its first part set on the
  // other side of it in the other edition: taken out in one place and put in
  // at another a page or so away. A whole stretch of words that changed on
  // each side, long enough not to be the same by chance, and not far off:
  // further, the same words are more likely another sentence saying them.
  {
    const numberB = new Uint8Array(B.length);
    for (const j of numberTo) if (j >= 0) numberB[j] = 1;
    /** Stretches of tokens that are free: neither matched nor moved, nor a number that is now another. */
    const stretches = (count: number, free: (k: number) => boolean) => {
      const found: Range[] = [];
      for (let k = 0; k < count; k++) {
        if (!free(k)) continue;
        const from = k;
        while (k + 1 < count && free(k + 1)) k++;
        found.push([from, k + 1]);
      }
      return found;
    };
    const longEnough = (side: FlowSide, [from, to]: Range) =>
      wordsIn(side.tokens, from, to) >= params.moves.minTokens &&
      widthOf(textOf(side.stream, side.tokens, from, to)) >= params.moves.minPieceWidth;
    const pageOf = (token: number) => pageAt(newer.stream, B[Math.min(Math.max(token, 0), B.length - 1)]!.start);
    const put = new Map<string, Range[]>();
    for (const range of stretches(B.length, (j) => back[j]! < 0 && !movedB[j] && !numberB[j])) {
      if (!longEnough(newer, range)) continue;
      const key = keyOf(B, range[0], range[1]);
      const list = put.get(key);
      if (list) list.push(range);
      else put.set(key, [range]);
    }
    const taken = put.size === 0 ? [] : stretches(A.length, (i) => match[i]! < 0 && !movedA[i] && numberTo[i]! < 0);
    for (const range of taken) {
      const list = put.get(keyOf(A, range[0], range[1]));
      if (!list || !longEnough(older, range)) continue;
      // Where it would stand in the new file: after the last word before it that stayed.
      const at = stayedBefore[range[0]]! + 1;
      const page = pageOf(at);
      let best = -1;
      for (const [n, [from]] of list.entries()) {
        if (Math.abs(pageOf(from) - page) > params.moves.pieceReach) continue;
        if (best < 0 || Math.abs(from - at) < Math.abs(list[best]![0] - at)) best = n;
      }
      if (best < 0) continue;
      const newRange = list.splice(best, 1)[0]!;
      if (stayedBefore[range[0]]! < newRange[0] && newRange[1] - 1 < stayedAfter[range[1]]!) {
        // Where it was all along, in a stretch the word comparison gave up on: it stayed.
        for (let t = 0; t < range[1] - range[0]; t++) {
          match[range[0] + t] = newRange[0] + t;
          back[newRange[0] + t] = range[0] + t;
        }
        continue;
      }
      movedA.fill(1, range[0], range[1]);
      movedB.fill(1, newRange[0], newRange[1]);
      moves.push({ old: range, new: newRange, inner: [] });
    }
  }

  // ---- What is left: the hunks between words that stayed ----
  const rangesOf = (from: number, to: number, moved: Uint8Array): Range[] => {
    const ranges: Range[] = [];
    for (let i = from; i < to; i++) {
      if (moved[i]) continue;
      const last = ranges.at(-1);
      if (last && last[1] === i) ranges[ranges.length - 1] = [last[0], i + 1];
      else ranges.push([i, i + 1]);
    }
    return ranges;
  };
  /**
   * The same letters on both sides, only with other spaces between them
   * (「JASS18」 and 「JASS 18」): letters set wide apart come out of a PDF
   * with spaces, and not with the same ones from one edition to the next.
   */
  // A word broken at the end of a line is read with its hyphen or without
  // (see Token.alt), here as anywhere: 「nonprefabricated」 is 「non-prefab
  // ricated」, where the other edition lost the hyphen at its break.
  const letters = (tokens: readonly Token[], ranges: readonly Range[], hyphened: boolean) => {
    let all = '';
    for (const [from, to] of ranges) {
      for (let i = from; i < to; i++) all += (hyphened ? tokens[i]!.alt : null) ?? tokens[i]!.text;
    }
    return all;
  };
  const sameLetters = (hunk: Hunk) => {
    if (hunk.old.length === 0 || hunk.new.length === 0) return false;
    const older = [letters(A, hunk.old, false), letters(A, hunk.old, true)];
    const newer = [letters(B, hunk.new, false), letters(B, hunk.new, true)];
    return older.some((a) => newer.includes(a));
  };
  const hunks: Hunk[] = [];
  /**
   * What is of one note each, of words that follow one another: with all
   * further down the list than where they begin.
   */
  const byNote = ({ notes, depths }: FlowSide, ranges: Range[]): Range[][] => {
    if (ranges.length === 0) return [];
    if (!notes || !depths) return [ranges];
    const found: Range[][] = [];
    let depth = depths[ranges[0]![0]]!;
    let note = -1;
    for (const [from, to] of ranges) {
      for (let at = from; at < to; ) {
        const begins = notes[at] !== note && depths[at]! <= depth;
        if (begins) depth = depths[at]!;
        let end = at + 1;
        while (end < to && (notes[end] === notes[end - 1] || depths[end]! > depth)) end++;
        if (begins) found.push([]);
        found.at(-1)!.push([at, end]);
        note = notes[end - 1]!;
        at = end;
      }
    }
    return found;
  };
  const push = (hunk: Hunk) => {
    if (sameLetters(hunk)) return;
    const [was, is] = [byNote(older, hunk.old), byNote(newer, hunk.new)];
    if (was.length === 1 && is.length === 1) {
      hunks.push(hunk);
      return;
    }
    // Of several notes in the place of others, those with the same number are each a change, and so
    // is what goes on in the note before; any other was taken out, or put in.
    const nameOf = ({ stream, tokens, notes }: FlowSide, [first]: Range[]) => {
      const at = first![0];
      return at > 0 && notes?.[at - 1] === notes?.[at] ? '' : textOf(stream, tokens, at, at + 1);
    };
    const names = is.map((now) => nameOf(newer, now));
    let [oldAt, newAt] = [hunk.oldAt, hunk.newAt];
    let next = 0;
    const putIn = (until: number) => {
      for (; next < until; next++) {
        const now = is[next]!;
        hunks.push({ old: [], new: now, oldAt, newAt: now[0]![0] });
        newAt = now.at(-1)![1];
      }
    };
    for (const old of was) {
      const same = names.indexOf(nameOf(older, old), next);
      if (same >= 0) {
        putIn(same);
        const now = is[next++]!;
        hunks.push({ old, new: now, oldAt: old[0]![0], newAt: now[0]![0] });
        newAt = now.at(-1)![1];
      } else {
        hunks.push({ old, new: [], oldAt: old[0]![0], newAt });
      }
      oldAt = old.at(-1)![1];
    }
    putIn(is.length);
  };
  /**
   * What stands between two words that stayed, in the pieces that are changes
   * each of its own: what is of the sentence of the word before; the whole
   * sentences after that, in the place of the one word, in that of the other
   * and in between; what is of the sentence of the word after. Of one piece
   * where the two words are of one sentence, in either text; and what was only
   * put in, or only taken out, however far it goes.
   */
  const pieces = (i: number, i2: number, j: number, j2: number): [Range, Range][] => {
    const [u, v] = i > 0 && j > 0 ? [older.units[i - 1]!, newer.units[j - 1]!] : [-1, -1];
    const [u2, v2] = i2 < A.length && j2 < B.length ? [older.units[i2]!, newer.units[j2]!] : [unitsA.count, unitsB.count];
    if (u2 <= u || v2 <= v || i === i2 || j === j2) return [[[i, i2], [j, j2]]];
    const [end, newEnd] = [Math.min(i2, unitsA.first[u + 1]!), Math.min(j2, unitsB.first[v + 1]!)];
    const [start, newStart] = [Math.max(i, unitsA.first[u2]!), Math.max(j, unitsB.first[v2]!)];
    const cuts: [number, number][] = [[i, j], [end, newEnd]];
    if (older.blocks && newer.blocks) {
      /** Where the place of the word before ends, and where that of the word after begins, among the sentences between them. */
      const placesOf = (blocks: Int32Array, word: number, next: number, [from, to]: Range): Range => {
        let [last, first] = [from, to];
        while (word >= 0 && last < to && blocks[last] === blocks[word]) last++;
        while (next < blocks.length && first > last && blocks[first - 1] === blocks[next]) first--;
        return [last, first];
      };
      const [was, is] = [placesOf(older.blocks, i - 1, i2, [end, start]), placesOf(newer.blocks, j - 1, j2, [newEnd, newStart])];
      cuts.push([was[0], is[0]], [was[1], is[1]]);
    }
    cuts.push([start, newStart]);
    // The number of a clause is told by itself, whatever changed right after it.
    if (start < i2 && newStart < j2 && clauseAt(older, start) && clauseAt(newer, newStart)) cuts.push([start + 1, newStart + 1]);
    cuts.push([i2, j2]);
    return cuts.slice(1).map(([to, newTo], n) => [[cuts[n]![0], to], [cuts[n]![1], newTo]]);
  };
  for (let i = 0, j = 0; i < A.length || j < B.length; ) {
    if (i < A.length && match[i] === j) {
      i++;
      j++;
      continue;
    }
    // Up to the next word that stayed, or the next number that is now another.
    let i2 = i;
    while (i2 < A.length && match[i2]! < 0 && numberTo[i2]! < 0) i2++;
    const number = i2 < A.length && match[i2]! < 0;
    const j2 = i2 === A.length ? B.length : number ? numberTo[i2]! : match[i2]!;
    for (const [[from, to], [newFrom, newTo]] of pieces(i, i2, j, j2)) {
      push({ old: rangesOf(from, to, movedA), new: rangesOf(newFrom, newTo, movedB), oldAt: from, newAt: newFrom });
    }
    if (number) {
      // A change of its own, whatever stands next to it.
      push({ old: rangesOf(i2, i2 + 1, movedA), new: rangesOf(j2, j2 + 1, movedB), oldAt: i2, newAt: j2 });
      i = i2 + 1;
      j = j2 + 1;
    } else {
      i = i2;
      j = j2;
    }
  }

  /** These two words are the same word, in its place or in text that moved. */
  const same = (i: number, j: number) => i >= 0 && j >= 0 && i < A.length && (match[i] === j || movedTo[i] === j);
  const glued = (tokens: readonly Token[], at: number) =>
    at > 0 && at < tokens.length && tokens[at]!.start === tokens[at - 1]!.end;
  /** A line of the page begins between this token and the one before. */
  const wrapped = (side: FlowSide, at: number): boolean => {
    const { tokens, stream } = side;
    if (at <= 0 || at >= tokens.length) return false;
    const { lineStarts } = stream;
    const from = tokens[at - 1]!.end;
    let low = 0;
    let high = lineStarts.length;
    while (low < high) {
      const middle = (low + high) >> 1;
      if (lineStarts[middle]! < from) low = middle + 1;
      else high = middle;
    }
    return low < lineStarts.length && lineStarts[low]! <= tokens[at]!.start;
  };

  // ---- The items of a list that were numbered anew ----
  // One taken out, and every one after it has another number: one item for
  // all of them, not one for each.
  /** The label a number is part of, if it is the number of an item of a list, or of a clause. */
  const labelAt = (side: FlowSide, at: number): string | null => {
    const { tokens, units } = side;
    if (clauseAt(side, at)) return tokens[at]!.text;
    let start = at;
    while (at - start < 2 && !startsUnit(units, start)) start--;
    if (!startsUnit(units, start)) return null;
    const end = at + 1 < tokens.length && units[at + 1] === units[at] ? at + 2 : at + 1;
    const label = LABEL.exec(side.stream.text.slice(tokens[start]!.start, tokens[end - 1]!.end))?.[0];
    // The label is this number's: it reaches at least to its end.
    return label !== undefined && label.length >= tokens[at]!.end - tokens[start]!.start ? label : null;
  };
  interface Numbering {
    hunks: Hunk[];
    labels: (readonly [old: string, now: string])[];
    /** How the numbers changed; the last of them, and where it stands. */
    step: Step;
    last: Ordinal;
    at: readonly [old: number, now: number];
  }
  /** The first word of a sentence that stayed; -1 if none did. */
  const firstKept = (first: Int32Array, kept: Int32Array, unit: number) => {
    for (let at = first[unit]!; at < first[unit + 1]!; at++) if (kept[at]! >= 0) return at;
    return -1;
  };
  /**
   * Whether a clause between two others has become another one than they have
   * (12.2 → 13.3 between 12.1 → 13.1 and 12.4 → 13.4), was taken out, or put
   * in. 「12.1–12.4 → 13.1–13.4」 would then say what is not so.
   */
  const otherwise = ([i, j]: readonly [number, number], [i2, j2]: readonly [number, number], step: Step): boolean => {
    for (let u = older.units[i]! + 1; u < older.units[i2]!; u++) {
      const at = unitsA.first[u]!;
      if (!clauseAt(older, at)) continue;
      const kept = firstKept(unitsA.first, match, u);
      if (kept < 0) return true;
      const now = B[unitsB.first[newer.units[match[kept]!]!]!]!;
      const by = stepBetween(ordinal(A[at]!.text), ordinal(now.text));
      if (by?.level !== step.level || by.by !== step.by) return true;
    }
    for (let v = newer.units[j]! + 1; v < newer.units[j2]!; v++) {
      if (clauseAt(newer, unitsB.first[v]!) && firstKept(unitsB.first, back, v) < 0) return true;
    }
    return false;
  };
  const numberings: Numbering[] = [];
  const numbered = new Set<Hunk>();
  {
    const open = new Map<string, Numbering>();
    const close = (key: string) => {
      const run = open.get(key);
      open.delete(key);
      if (!run || run.hunks.length < 2) return;
      numberings.push(run);
      for (const hunk of run.hunks) numbered.add(hunk);
    };
    for (const hunk of hunks) {
      if (hunk.old.length !== 1 || hunk.new.length !== 1) continue;
      const [i, iTo] = hunk.old[0]!;
      const [j, jTo] = hunk.new[0]!;
      if (iTo - i !== 1 || jTo - j !== 1) continue;
      const was = ordinal(A[i]!.text);
      const step = stepBetween(was, ordinal(B[j]!.text));
      if (!was || !step) continue;
      const oldLabel = labelAt(older, i);
      const newLabel = labelAt(newer, j);
      if (oldLabel === null || newLabel === null) continue;
      // "(4)" and "4." are not the same list.
      const key = `${was.kind}\u0000${oldLabel.replace(A[i]!.text, '#')}`;
      const run = open.get(key);
      const same = run && step.by === run.step.by && step.level === run.step.level && comesNext(run.last, was, step.level);
      if (same && !otherwise(run.at, [i, j], step)) {
        run.hunks.push(hunk);
        run.labels.push([oldLabel, newLabel]);
        run.last = was;
        run.at = [i, j];
      } else {
        close(key);
        open.set(key, { hunks: [hunk], labels: [[oldLabel, newLabel]], step, last: was, at: [i, j] });
      }
    }
    for (const key of [...open.keys()]) close(key);
  }
  const rest = hunks.filter((hunk) => !numbered.has(hunk));

  // ---- One item for each sentence: hunks that share a sentence go together ----
  const parent = new Int32Array(unitsA.count + unitsB.count).map((_, index) => index);
  const find = (x: number): number => {
    while (parent[x] !== x) {
      parent[x] = parent[parent[x]!]!;
      x = parent[x]!;
    }
    return x;
  };
  const union = (x: number, y: number) => {
    parent[find(x)] = find(y);
  };
  const changedA = new Uint8Array(unitsA.count);
  const changedB = new Uint8Array(unitsB.count);
  const nodeOf = (hunk: Hunk) =>
    hunk.old.length > 0 ? older.units[hunk.old[0]![0]]! : unitsA.count + newer.units[hunk.new[0]![0]]!;
  for (const hunk of rest) {
    const node = nodeOf(hunk);
    for (const [from, to] of hunk.old) {
      for (let i = from; i < to; i++) {
        changedA[older.units[i]!] = 1;
        union(older.units[i]!, node);
      }
    }
    for (const [from, to] of hunk.new) {
      for (let j = from; j < to; j++) {
        changedB[newer.units[j]!] = 1;
        union(unitsA.count + newer.units[j]!, node);
      }
    }
  }
  // A sentence that lost words here and gained some there is one sentence.
  match.forEach((j, i) => {
    if (j >= 0 && changedA[older.units[i]!] && changedB[newer.units[j]!]) {
      union(older.units[i]!, unitsA.count + newer.units[j]!);
    }
  });
  const groups = new Map<number, Hunk[]>();
  for (const hunk of rest) {
    const root = find(nodeOf(hunk));
    const group = groups.get(root);
    if (group) group.push(hunk);
    else groups.set(root, [hunk]);
  }

  // ---- Sentences that share a few words by chance are not one sentence ----
  // The word comparison pairs what it can: 「the」, 「of」, a number. Where that
  // is all two sentences have in common, the one was put in place of the
  // other, and reading them as one sentence changed in a dozen places says
  // nothing. The words paired between them are let go, and all of it is told
  // again: they are then one change, the one sentence for the other, and a
  // sentence that was in fact moved is found where it went (a table set in
  // an appendix). The number a sentence has in a list is not of its words
  // (see bodies): 「(2)」 against 「(2)」 says nothing of what follows it.
  if (again > 0) {
    const released = Int32Array.from(matched);
    /** The words of a sentence, after the number it has in a list. */
    const wordsIn = (side: FlowSide, first: Int32Array, body: Int32Array, unit: number) => {
      let words = 0;
      for (let at = body[unit]!; at < first[unit + 1]!; at++) if (side.tokens[at]!.word) words++;
      return words;
    };
    let any = false;
    for (const group of groups.values()) {
      // Changed in one place, it is one change already.
      if (group.length < 2) continue;
      const old = new Set<number>();
      const now = new Set<number>();
      for (const hunk of group) {
        for (const [from, to] of hunk.old) for (let i = from; i < to; i++) old.add(older.units[i]!);
        for (const [from, to] of hunk.new) for (let j = from; j < to; j++) now.add(newer.units[j]!);
      }
      if (old.size === 0 || now.size === 0) continue;
      // Sentence by sentence (a long stretch taken out may be one with a
      // sentence put in): how many words each two of them have in common.
      const shared = new Map<number, number>();
      for (const u of old) {
        for (let i = bodyA[u]!; i < unitsA.first[u + 1]!; i++) {
          const j = match[i]!;
          if (j < 0) continue;
          const v = newer.units[j]!;
          if (!now.has(v) || j < bodyB[v]!) continue;
          const key = u * unitsB.count + v;
          shared.set(key, (shared.get(key) ?? 0) + (A[i]!.word ? 1 : 0));
        }
      }
      for (const [key, words] of shared) {
        const u = Math.floor(key / unitsB.count);
        const v = key % unitsB.count;
        const kept = Math.max(
          words / wordsIn(older, unitsA.first, bodyA, u),
          words / wordsIn(newer, unitsB.first, bodyB, v),
        );
        if (!(kept < params.sentences.minKept)) continue;
        for (let i = unitsA.first[u]!; i < unitsA.first[u + 1]!; i++) {
          const j = released[i]!;
          if (j < 0 || newer.units[j] !== v) continue;
          // Of the number of a note, that it is another one now (see notes/match.ts); the same one says nothing.
          const isWord = i >= bodyA[u]! && j >= bodyB[v]!;
          const isOther = i < bodyA[u]! && textOf(older.stream, A, i, i + 1) !== textOf(newer.stream, B, j, j + 1);
          if (!isWord && !isOther) continue;
          released[i] = -1;
          any = true;
        }
      }
    }
    // Told again, sentences may come together otherwise: they are looked at again.
    if (any) return flowOutcome(older, newer, released, params, again - 1);
  }

  // ---- The items ----
  const text = (side: FlowSide, ranges: readonly Range[]) =>
    ranges.map(([from, to]) => textOf(side.stream, side.tokens, from, to)).join(' … ');
  const spans = (side: FlowSide, ranges: readonly Range[], at: number): Span[] => {
    const out = ranges.flatMap(([from, to]) =>
      spansOf(side.stream, side.tokens[from]!.start, side.tokens[to - 1]!.end),
    );
    if (out.length > 0) return out;
    // Right after the word before: that is where the text would go on.
    const gap = gapAt(side.stream, at > 0 ? side.tokens[at - 1]!.end : 0);
    return gap ? [gap] : [];
  };
  /** The same in text that moved: before its first word, not after the word before that, which is no part of it. */
  const spansIn = (side: FlowSide, [first]: Range, ranges: readonly Range[], at: number): Span[] => {
    if (ranges.length > 0 || at > first) return spans(side, ranges, at);
    const [begins] = spansOf(side.stream, side.tokens[first]!.start, side.tokens[first]!.end);
    return begins ? [{ page: begins.page, box: { ...begins.box, width: 0 } }] : spans(side, ranges, at);
  };
  const lengthOf = (value: string) => [...value].length;

  /**
   * A change as it is written, and the words it is written with on each
   * side: those are marked on the pages, so that the marks and the list say
   * the same.
   */
  interface Shown {
    part: ChangePart;
    old: Range[];
    new: Range[];
  }
  /** Written as the words from here to there, on each side; a side may have none. */
  const shownAt = (oldRange: Range, newRange: Range): Shown => {
    const oldValue = textOf(older.stream, A, oldRange[0], oldRange[1]);
    const newValue = textOf(newer.stream, B, newRange[0], newRange[1]);
    return {
      part: { oldValue: oldValue === '' ? null : oldValue, newValue: newValue === '' ? null : newValue },
      old: oldRange[1] > oldRange[0] ? [oldRange] : [],
      new: newRange[1] > newRange[0] ? [newRange] : [],
    };
  };

  /**
   * A character or two that were put in or taken out, with the words they
   * stand right against: those before them, or else those after.
   */
  const around = (hunk: Hunk, onlyBefore = false): Shown | null => {
    const [i, iTo] = hunk.old[0] ?? [hunk.oldAt, hunk.oldAt];
    const [j, jTo] = hunk.new[0] ?? [hunk.newAt, hunk.newAt];
    // The side that has them says what is written against what.
    const [side, at, to] = hunk.old.length > 0 ? [older, i, iTo] : [newer, j, jTo];
    const { tokens, units } = side;
    // Up to AROUND characters, or one word of up to AROUND_WORD: the first,
    // or the one before a word of a single character (「ウレタン系」, not 「系」).
    const fits = (token: Token | undefined, taken: number) =>
      token !== undefined &&
      token.word &&
      (taken + lengthOf(token.text) <= AROUND || (taken <= 1 && lengthOf(token.text) <= AROUND_WORD));

    let before = 0;
    for (let taken = 0; ; before++) {
      const k = before + 1;
      const token = tokens[at - k];
      if (!fits(token, taken) || !same(i - k, j - k)) break;
      if (token!.end !== tokens[at - k + 1]!.start || units[at - k] !== units[at]) break;
      taken += lengthOf(token!.text);
    }
    // 「の掘削深度」: a particle before the words taken along says nothing
    // (but 「とする」 is not a particle and a word).
    const worded = (count: number) => {
      for (let k = 1; k <= count; k++) if (!KANA_ONLY.test(tokens[at - k]!.text)) return true;
      return false;
    };
    while (before > 1 && PARTICLE.test(tokens[at - before]!.text) && worded(before - 1)) before--;
    /** The word k before it, where it stands right against the ones between them, and stayed. */
    const wordBefore = (k: number): Token | null => {
      const token = tokens[at - k];
      const joined = token?.word && token.end === tokens[at - k + 1]!.start && units[at - k] === units[at] && same(i - k, j - k);
      return joined ? token : null;
    };
    // …and not 「リーディング率」: a word in katakana is taken from its beginning.
    for (let taken = 0; before > 0 && KATAKANA_START.test(tokens[at - before]!.text); before++) {
      const token = wordBefore(before + 1);
      taken += lengthOf(token?.text ?? '');
      if (!token || !KATAKANA_END.test(token.text) || taken > AROUND_WORD) break;
    }
    // 「3回の試験で」, not 「回の試験で」.
    if (before > 0 && COUNTER.test(tokens[at - before]!.text) && DIGIT_END.test(wordBefore(before + 1)?.text ?? '')) before++;
    // 「1/4以下 → 1/4以下、」, not 「以下 → 以下、」: with the number that is the limit.
    if (before > 0 && LIMIT.test(tokens[at - 1]!.text)) {
      for (let k = 1, taken = 0; ; k++) {
        const token = wordBefore(k);
        if (!token) break;
        taken += lengthOf(token.text);
        if (taken > AROUND_WORD) break;
        if (!NUMBER.test(token.text)) continue;
        before = Math.max(before, k);
        break;
      }
    }
    if (before > 0) {
      return shownAt([i - before, iTo], [j - before, jTo]);
    }
    if (onlyBefore) return null;
    let after = 0;
    for (let taken = 0; ; after++) {
      const token = tokens[to + after];
      if (!fits(token, taken) || !same(iTo + after, jTo + after)) break;
      if (token!.start !== tokens[to + after - 1]!.end || units[to + after] !== units[at]) break;
      taken += lengthOf(token!.text);
    }
    // …and not 「ピグメン」: a word in katakana that was begun is finished.
    for (let taken = 0; after > 0; after++) {
      const token = tokens[to + after];
      const last = tokens[to + after - 1]!;
      if (token === undefined || !KATAKANA_END.test(last.text) || !KATAKANA_START.test(token.text)) break;
      if (token.start !== last.end || units[to + after] !== units[at] || !same(iTo + after, jTo + after)) break;
      taken += lengthOf(token.text);
      if (taken > AROUND_WORD) break;
    }
    if (after > 0) {
      return shownAt([i, iTo + after], [j, jTo + after]);
    }
    return null;
  };

  /** How many words before a number say what it is the number of: 「Table 7」, 「JIS A 5308」. */
  const numberedBy = (i: number, j: number): number => {
    for (let k = 1; k <= 3; k++) {
      if (older.units[i - k] !== older.units[i] || !same(i - k, j - k)) return 0;
      if (NUMBERED.test(textOf(older.stream, A, i - k, i))) return k;
    }
    return 0;
  };
  /** How many words after a number, on its line, say what it counts: 「6 PERCENT」. */
  const countedAs = (i: number, j: number): number => {
    const word = (k: number) => {
      const token = A[i + k];
      const goesOn = token?.word && older.units[i + k] === older.units[i - 1] && same(i + k, j + k);
      return goesOn && !wrapped(older, i + k) && !wrapped(newer, j + k) ? token.text : '';
    };
    const first = word(0);
    if (/^per$/iu.test(first) && /^cent$/iu.test(word(1))) return 2;
    const small = first.toLowerCase();
    if (UNIT.test(first) || (small.length > 1 && UNIT.test(small))) return 1;
    return /^\p{Script=Latin}{4,}$/u.test(first) && first.length <= AROUND_WORD && !NO_COUNT.has(small) ? 1 : 0;
  };

  /**
   * What is written for one change: the words that were taken out and the
   * ones put in, with a little of what stands around them where they would
   * say nothing on their own. `mixed`: the sentence has words on both sides.
   */
  const placed = (hunk: Hunk, mixed: boolean): Shown => {
    const oldValue = text(older, hunk.old);
    const newValue = text(newer, hunk.new);
    // The word after the hunk stayed: it is the same on both sides.
    const afterOld = hunk.old.length > 0 ? hunk.old.at(-1)![1] : hunk.oldAt;
    const afterNew = hunk.new.length > 0 ? hunk.new.at(-1)![1] : hunk.newAt;
    if (hunk.old.length === 0 || hunk.new.length === 0) {
      const ranges = hunk.old.length + hunk.new.length;
      const value = oldValue + newValue;
      const fragment =
        ranges !== 1
          ? null
          : // …and a number says of what only with the words it stands before.
            lengthOf(value) <= FRAGMENT || LABEL.exec(value)?.[0] === value
            ? around(hunk)
            : // An ending says of what only with the word it is on.
              lengthOf(value) <= ENDING && HIRAGANA_START.test(value)
              ? around(hunk, true)
              : null;
      if (fragment) return fragment;
      // A word or two put in (or taken out) in a sentence that changed
      // elsewhere too: shown with the word it stands before, so that both
      // sides read (「report → final report」). What is longer says enough
      // on its own, and is written so: 「「3要素に該当した場合は」追加」.
      if (
        mixed &&
        lengthOf(value) <= SHORT &&
        afterOld < A.length &&
        afterNew < B.length &&
        same(afterOld, afterNew)
      ) {
        // The word taken along is taken whole: not 「パワー」 of 「パワーハラスメント」.
        let after = 1;
        for (let taken = 0; afterOld + after < A.length; after++) {
          const token = A[afterOld + after]!;
          const last = A[afterOld + after - 1]!;
          if (!KATAKANA_END.test(last.text) || !KATAKANA_START.test(token.text)) break;
          if (!glued(A, afterOld + after) || !glued(B, afterNew + after) || !same(afterOld + after, afterNew + after)) break;
          taken += lengthOf(token.text);
          if (taken > AROUND_WORD) break;
        }
        return shownAt(
          [hunk.old[0]?.[0] ?? afterOld, afterOld + after],
          [hunk.new[0]?.[0] ?? afterNew, afterNew + after],
        );
      }
    } else if (
      hunk.old.length === 1 &&
      hunk.new.length === 1 &&
      Math.max(oldValue.length, newValue.length) <= (DIGIT_END.test(oldValue) || DIGIT_END.test(newValue) ? AROUND_WORD : SHORT)
    ) {
      // "4 → 3" where it says "(4)" and "(3)": the brackets are shown.
      let [from, to] = hunk.old[0]!;
      let [newFrom, newTo] = hunk.new[0]!;
      if (
        from > 0 && to < A.length && OPENERS.test(A[from - 1]!.text) && CLOSERS.test(A[to]!.text) &&
        glued(A, from) && glued(A, to) && glued(B, newFrom) && glued(B, newTo) &&
        same(from - 1, newFrom - 1) && same(to, newTo)
      ) {
        from--;
        to++;
        newFrom--;
        newTo++;
      }
      const bracketed = from < hunk.old[0]![0];
      // 「材 → 剤」 says nothing: with the word it ends, 「混和材 → 混和剤」. A number
      // is told by what it counts, which comes after it (「2回 → 4回」), unless
      // nothing is counted there (「表2 → 表4」, not 「2による → 4による」).
      const brief =
        lengthOf(textOf(older.stream, A, from, to)) <= FRAGMENT && lengthOf(textOf(newer.stream, B, newFrom, newTo)) <= FRAGMENT;
      const counted = DIGIT.test(oldValue + newValue) && to < A.length && !HIRAGANA_START.test(A[to]!.text);
      // …and only a word it is joined to: after 「及び」 or 「の」 another thing begins.
      const joined = from > 0 && !HIRAGANA_END.test(A[from - 1]!.text);
      // 「の( )書きは → とは」 goes on from the word before it: 「支持質量の( )書きは → 支持質量とは」.
      const ending = HIRAGANA_START.test(oldValue) || HIRAGANA_START.test(newValue);
      if ((brief || ending) && !counted && joined) {
        const fragment = around(hunk, true);
        if (fragment) return fragment;
      }
      const single = to - from === 1 && newTo - newFrom === 1;
      // …but for the number of an item or a clause, which is told as one: 「9.4 → 9.3」.
      const figures = single && FIGURE.test(oldValue) && FIGURE.test(newValue) && labelAt(older, from) === null && labelAt(newer, newFrom) === null;
      const before = figures ? numberedBy(from, newFrom) : 0;
      if (before > 0) return shownAt([from - before, to], [newFrom - before, newTo]);
      // 「φ8@200」 says what it is; it counts nothing.
      const size = single && SIZE.test(oldValue) && SIZE.test(newValue);
      // "30 → 60" says little in text without spaces: "30日以内 → 60日以内".
      // What a number counts stands after it on its own line: a number at a
      // line's end is often the last cell of a row, the line below the next
      // row (or the next line of a title page).
      const numeral = DIGIT.test(oldValue + newValue);
      const follows = (k: number) =>
        !size &&
        to + k < A.length &&
        same(to + k, newTo + k) &&
        A[to + k]!.word &&
        glued(A, to + k) &&
        glued(B, newTo + k) &&
        !(numeral && (wrapped(older, to + k) || wrapped(newer, newTo + k))) &&
        older.units[to + k] === older.units[to - 1];
      // A word the segmenter does not know comes one character at a time: not 「45天后浇」 of 「45天后浇筑」.
      const isBegun = (k: number, taken: number) =>
        taken + 1 === CONTEXT &&
        k > 0 &&
        HAN_END.test(A[to + k - 1]!.text) &&
        [k, k + 1].every((at) => follows(at) && SINGLE_HAN.test(A[to + at]!.text));
      let more = 0;
      let length = 0;
      while (follows(more) && length + A[to + more]!.text.length <= CONTEXT && !isBegun(more, length)) {
        length += A[to + more]!.text.length;
        more++;
      }
      // …and not 「深度になっ」: an ending that was begun is finished.
      while (
        more > 0 &&
        follows(more) &&
        HIRAGANA_END.test(A[to + more - 1]!.text) &&
        HIRAGANA_START.test(A[to + more]!.text) &&
        length + A[to + more]!.text.length <= CONTEXT_ENDING
      ) {
        length += A[to + more]!.text.length;
        more++;
      }
      if (more > 0) return shownAt([from, to + more], [newFrom, newTo + more]);
      const after = figures ? countedAs(to, newTo) : 0;
      if (after > 0) return shownAt([from, to + after], [newFrom, newTo + after]);
      // Nothing comes after it: 「取付要領 → 取付位置等」, not 「要領 → 位置等」.
      if ((brief || (joined && !numeral)) && !size) {
        const fragment = around(hunk, true);
        if (fragment) return fragment;
      }
      if (bracketed) return shownAt([from, to], [newFrom, newTo]);
    }
    return {
      part: { oldValue: oldValue === '' ? null : oldValue, newValue: newValue === '' ? null : newValue },
      old: hunk.old,
      new: hunk.new,
    };
  };
  /** Whether the words from i to i2, which are those from j to j2, are a letter or two in the middle of one run of letters. */
  const isKept = (i: number, i2: number, j: number, j2: number): boolean => {
    if (i2 <= i || i2 - i !== j2 - j || lengthOf(textOf(older.stream, A, i, i2)) > KEPT) return false;
    for (let t = 0; t <= i2 - i; t++) if (!glued(A, i + t) || !glued(B, j + t)) return false;
    for (let t = 0; t < i2 - i; t++) if (!A[i + t]!.word || !same(i + t, j + t)) return false;
    return true;
  };
  /** The changes of a sentence as they are told: two of them with next to nothing between them are one. */
  const together = (group: readonly Hunk[]): Hunk[] => {
    const out: Hunk[] = [];
    for (const hunk of group) {
      const last = out.at(-1);
      if (last && [last.old, last.new, hunk.old, hunk.new].every((ranges) => ranges.length <= 1)) {
        const [i, i2] = [last.old[0]?.[1] ?? last.oldAt, hunk.old[0]?.[0] ?? hunk.oldAt];
        const [j, j2] = [last.new[0]?.[1] ?? last.newAt, hunk.new[0]?.[0] ?? hunk.newAt];
        const old: Range = [last.old[0]?.[0] ?? last.oldAt, hunk.old[0]?.[1] ?? hunk.oldAt];
        const now: Range = [last.new[0]?.[0] ?? last.newAt, hunk.new[0]?.[1] ?? hunk.newAt];
        // 「季節商品等の自爆営業 → 季節商品の買取」 is two things: from an ending, or a sign, on it is another.
        const isName = [text(older, [old]), text(newer, [now])].every((value) => NAME_START.test(value) && lengthOf(value) <= AROUND_WORD);
        if (isKept(i, i2, j, j2) && isName) {
          out[out.length - 1] = { old: [old], new: [now], oldAt: last.oldAt, newAt: last.newAt };
          continue;
        }
      }
      out.push(hunk);
    }
    return out;
  };
  /** Ranges in the order of the text, those that run into one another as one. */
  const joinedRanges = (ranges: readonly Range[]): Range[] => {
    const out: [number, number][] = [];
    for (const [from, to] of [...ranges].sort((a, b) => a[0] - b[0])) {
      const last = out.at(-1);
      if (last && from <= last[1]) last[1] = Math.max(last[1], to);
      else out.push([from, to]);
    }
    return out;
  };

  /** Which of the places of an item the first of some words is in. */
  const spanOf = (side: FlowSide, places: readonly Span[], ranges: readonly Range[]): number | null => {
    const token = ranges[0] && side.tokens[ranges[0][0]]!;
    const own = token && spansOf(side.stream, token.start, token.end)[0];
    const at = own ? places.findIndex(({ page, box }) => page === own.page && containsPoint(box, center(own.box))) : -1;
    return at < 0 ? null : at;
  };

  /** The whole of the sentences a group of hunks is in, on one side. */
  const sentenceOf = (
    side: FlowSide,
    first: Int32Array,
    pick: (hunk: Hunk) => readonly Range[],
    other: FlowSide,
    otherPick: (hunk: Hunk) => readonly Range[],
    toSide: Int32Array,
    group: readonly Hunk[],
  ): string | null => {
    let low = Infinity;
    let high = -1;
    const take = (unit: number) => {
      low = Math.min(low, unit);
      high = Math.max(high, unit);
    };
    for (const hunk of group) {
      const ranges = pick(hunk);
      for (const [from, to] of ranges) {
        take(side.units[from]!);
        take(side.units[to - 1]!);
      }
      if (ranges.length > 0) continue;
      // Nothing of it on this side: the sentence of the word it stands next to on the other.
      const from = otherPick(hunk)[0]![0];
      const to = otherPick(hunk).at(-1)![1];
      if (from > 0 && toSide[from - 1]! >= 0 && other.units[from - 1] === other.units[from]) {
        take(side.units[toSide[from - 1]!]!);
      } else if (to < other.tokens.length && toSide[to]! >= 0 && other.units[to] === other.units[to - 1]) {
        take(side.units[toSide[to]!]!);
      }
    }
    if (high < 0) return null;
    const whole = textOf(side.stream, side.tokens, first[low]!, first[high + 1]!);
    const cut = [...whole];
    return cut.length > params.sentences.maxLength ? `${cut.slice(0, params.sentences.maxLength).join('')}…` : whole;
  };

  /** The sentence the words `ranges` are in, on one side; around them only, where it is long (see REACH). */
  const contextOf = (side: FlowSide, first: Int32Array, body: Int32Array, ranges: readonly Range[]): string | null => {
    if (ranges.length === 0) return null;
    const from = Math.min(...ranges.map(([start]) => start));
    const to = Math.max(...ranges.map(([, end]) => end));
    const start = first[side.units[from]!]!;
    const end = first[side.units[to - 1]! + 1]!;
    // All the words of its sentences, after the number one has in a list:
    // the change is a sentence of its own, which the number and the stop at
    // its end add nothing to.
    const words = (a: number, b: number) => {
      for (let at = a; at < b; at++) if (side.tokens[at]!.word) return true;
      return false;
    };
    if (!words(body[side.units[from]!]!, from) && !words(to, end)) return null;
    let a = from;
    for (let reach = 0; a > start && reach < REACH; ) reach += [...side.tokens[--a]!.text].length;
    let b = to;
    for (let reach = 0; b < end && reach < REACH; ) reach += [...side.tokens[b++]!.text].length;
    return `${a > start ? '…' : ''}${textOf(side.stream, side.tokens, a, b)}${b < end ? '…' : ''}`;
  };

  const items: { change: FlowChange; newAt: number; oldAt: number }[] = [];
  for (const all of groups.values()) {
    const group = together(all);
    const first = group[0]!;
    const oldRanges = group.flatMap((hunk) => hunk.old);
    const newRanges = group.flatMap((hunk) => hunk.new);
    // Every change of the sentence, in the order of the text; the item's own
    // values are those of the first.
    const written = group.map((hunk) => placed(hunk, oldRanges.length > 0 && newRanges.length > 0));
    const parts = written.map(({ part }) => part);
    const kind = parts.every((part) => part.oldValue === null)
      ? 'added'
      : parts.every((part) => part.newValue === null)
        ? 'removed'
        : 'changed';
    const change: FlowChange = {
      kind,
      oldValue: kind === 'added' ? null : (parts[0]!.oldValue ?? ''),
      newValue: kind === 'removed' ? null : (parts[0]!.newValue ?? ''),
      // Marked: the words each change is written with.
      oldSpans: spans(older, joinedRanges(written.flatMap((shown) => shown.old)), first.oldAt),
      newSpans: spans(newer, joinedRanges(written.flatMap((shown) => shown.new)), first.newAt),
      count: group.length,
    };
    if (parts.length > 1) {
      change.parts = parts;
      change.partSpans = written.map((shown) => spanOf(newer, change.newSpans, shown.new));
    }
    if (kind === 'changed' && group.length >= params.sentences.wholeFrom) {
      const was = sentenceOf(older, unitsA.first, (hunk) => hunk.old, newer, (hunk) => hunk.new, back, group);
      const is = sentenceOf(newer, unitsB.first, (hunk) => hunk.new, older, (hunk) => hunk.old, match, group);
      if (was !== null && is !== null) {
        change.oldValue = was;
        change.newValue = is;
        change.sentence = true;
      }
    }
    if (!change.sentence) {
      const context =
        kind === 'removed'
          ? contextOf(older, unitsA.first, bodyA, oldRanges)
          : contextOf(newer, unitsB.first, bodyB, newRanges);
      // What is a sentence of its own says it already.
      if (context !== null && context !== (kind === 'removed' ? change.oldValue : change.newValue)) change.context = context;
    }
    items.push({ change, newAt: first.newAt, oldAt: first.oldAt });
  }
  for (const { hunks: run, labels } of numberings) {
    const first = run[0]!;
    items.push({
      change: {
        kind: 'changed',
        oldValue: `${labels[0]![0]}–${labels.at(-1)![0]}`,
        newValue: `${labels[0]![1]}–${labels.at(-1)![1]}`,
        oldSpans: spans(older, run.flatMap((hunk) => hunk.old), first.oldAt),
        newSpans: spans(newer, run.flatMap((hunk) => hunk.new), first.newAt),
        count: run.length,
        parts: labels.map(([oldValue, newValue]) => ({ oldValue, newValue })),
        renumbered: true,
      },
      newAt: first.newAt,
      oldAt: first.oldAt,
    });
  }
  const told: FlowOutcome['moves'] = new Map();
  for (const move of moves) {
    const parts = together(move.inner.filter((hunk) => !sameLetters(hunk))).map((hunk): ChangePart => {
      const { part, old, new: now } = placed(hunk, true);
      return { ...part, oldSpans: spansIn(older, move.old, old, hunk.oldAt), newSpans: spansIn(newer, move.new, now, hunk.newAt) };
    });
    const change: FlowChange = {
      kind: 'moved',
      oldValue: text(older, [move.old]),
      newValue: text(newer, [move.new]),
      oldSpans: spans(older, [move.old], move.old[0]),
      newSpans: spans(newer, [move.new], move.new[0]),
      count: 1,
    };
    if (parts.length > 0) change.parts = parts;
    items.push({ change, newAt: move.new[0], oldAt: move.old[0] });
    told.set(change, { old: move.old, new: move.new });
  }
  items.sort((p, q) => p.newAt - q.newAt || p.oldAt - q.oldAt);

  const is = match.map((j, i) => (j >= 0 ? j : movedTo[i]!));
  // Moved as it was: word for word.
  for (const { old: [from, to], new: [newFrom], inner } of moves) {
    if (inner.length === 0) for (let t = 0; t < to - from; t++) is[from + t] = newFrom + t;
  }
  return { changes: items.map((item) => item.change), same: is, moves: told };
}
