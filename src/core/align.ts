import { IDENTITY, type Point, type Similarity } from './geometry';
import type { TextEntity } from './normalize';
import type { AlignParams } from './params';

export interface PagePair {
  /** 0-based page index in each file, or null when that side has no page. */
  old: number | null;
  new: number | null;
}

/**
 * Page correspondence by page number; surplus pages stand alone. Only a
 * stand-in for the time before the pages have been read: the pipeline pairs
 * them by what is on them (see pagePairing).
 */
export function pairPages(oldCount: number, newCount: number): PagePair[] {
  const pairs: PagePair[] = [];
  for (let i = 0; i < Math.max(oldCount, newCount); i++) {
    pairs.push({ old: i < oldCount ? i : null, new: i < newCount ? i : null });
  }
  return pairs;
}

export interface Alignment {
  /** Maps old page coordinates onto the new page. */
  transform: Similarity;
  /** Labels that occur exactly once on both pages. */
  anchors: number;
  /** How many of them the transform puts in the right place. */
  inliers: number;
  /**
   * identity: the pages already line up. text-anchors: estimated from labels.
   * none: nothing reliable to estimate from, so the identity is assumed.
   */
  method: 'identity' | 'text-anchors' | 'none';
}

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = sorted.length >> 1;
  return sorted.length % 2 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
}

const roundTo = (value: number, digits: number) => {
  const f = 10 ** digits;
  const r = Math.round(value * f) / f;
  return r === 0 ? 0 : r;
};

// Bounds on the work done, whatever the page holds.
const MAX_ANCHORS = 2000;
const MAX_HYPOTHESES = 240;
// Two anchors closer than this (points) say too little about the scale.
export const MIN_BASELINE = 10;

/** A label that occurs exactly once on both pages: where it is on the old one, and on the new. */
export interface Anchor {
  p: Point;
  q: Point;
  /** New text size over old text size; 0 if unknown. */
  ratio: number;
}

export function anchorsOf(older: readonly TextEntity[], newer: readonly TextEntity[]): Anchor[] {
  const count = (items: readonly TextEntity[]) => {
    const seen = new Map<string, { n: number; at: TextEntity }>();
    for (const t of items) {
      const entry = seen.get(t.text);
      if (entry) entry.n++;
      else seen.set(t.text, { n: 1, at: t });
    }
    return seen;
  };
  const inOld = count(older);
  const inNew = count(newer);

  const anchors: Anchor[] = [];
  for (const [text, o] of inOld) {
    const n = inNew.get(text);
    if (o.n !== 1 || n?.n !== 1) continue;
    anchors.push({
      p: { x: o.at.x, y: o.at.y },
      q: { x: n.at.x, y: n.at.y },
      ratio: o.at.size > 0 && n.at.size > 0 ? n.at.size / o.at.size : 0,
    });
  }
  return anchors;
}

/** The anchors in order down the page, and no more of them than are worked with. */
export function sampled(all: readonly Anchor[]): Anchor[] {
  const anchors = [...all].sort((a, b) => a.p.x + a.p.y - (b.p.x + b.p.y) || a.p.x - b.p.x);
  if (anchors.length <= MAX_ANCHORS) return anchors;
  const stride = anchors.length / MAX_ANCHORS;
  return Array.from({ length: MAX_ANCHORS }, (_, i) => anchors[Math.floor(i * stride)]!);
}

/** Two at a time in a fixed pattern, near ones and far ones: those that are `apart` enough to say something about a scale. */
export function* twoOf(anchors: readonly Anchor[], apart: (dx: number, dy: number) => boolean): Generator<[Anchor, Anchor]> {
  const n = anchors.length;
  const steps = [n >> 1, 1, 2, 3, 5, 8, 13, 21].filter((step) => step > 0 && step < n);
  let tried = 0;
  for (const step of steps) {
    for (let i = 0; i < n && tried < MAX_HYPOTHESES; i++) {
      const a = anchors[i]!;
      const b = anchors[(i + step) % n]!;
      if (!apart(b.p.x - a.p.x, b.p.y - a.p.y)) continue;
      tried++;
      yield [a, b];
    }
  }
}

/**
 * Translation and uniform scale from old to new, estimated from labels that
 * are unique on both pages.
 *
 * It is a consensus estimate: each candidate transform is scored by how many
 * anchors it explains, and the best one is refined with medians over the
 * anchors that agree with it. Labels that moved on their own are simply
 * outvoted. The candidates come from a fixed sampling pattern, so the result
 * is deterministic.
 *
 * A transform that explains half of the anchors is the whole sheet's. Where
 * none does — part of the page was pushed apart, as when a table gains a row —
 * the one that explains the most is used, if it explains enough: the part that
 * kept together then compares clean and the rest reads as moved.
 */
export function alignTexts(
  older: readonly TextEntity[],
  newer: readonly TextEntity[],
  params: AlignParams,
): Alignment {
  const all = anchorsOf(older, newer);
  const total = all.length;
  const none: Alignment = { transform: IDENTITY, anchors: total, inliers: 0, method: 'none' };
  if (total < params.minAnchors) return none;

  const anchors = sampled(all);
  const n = anchors.length;
  /** Counts among the sampled anchors, as a count among all of them. */
  const ofAll = (inliers: number) => (n === total ? inliers : Math.round((inliers * total) / n));

  const agrees = (t: Similarity, a: Anchor) =>
    Math.hypot(a.p.x * t.scale + t.dx - a.q.x, a.p.y * t.scale + t.dy - a.q.y) <=
    params.inlierTolerance;
  const score = (t: Similarity) => anchors.reduce((sum, a) => sum + (agrees(t, a) ? 1 : 0), 0);
  const whole = (inliers: number) => inliers >= n * params.minInlierShare;
  const part = (inliers: number) =>
    inliers >= params.minPartAnchors && inliers >= n * params.minPartShare;

  const still = score(IDENTITY);
  const identity: Alignment = {
    transform: IDENTITY,
    anchors: total,
    inliers: ofAll(still),
    method: 'identity',
  };
  if (whole(still)) return identity;

  let best: Similarity = {
    scale: 1,
    dx: median(anchors.map(({ p, q }) => q.x - p.x)),
    dy: median(anchors.map(({ p, q }) => q.y - p.y)),
  };
  let bestScore = score(best);
  const consider = (t: Similarity) => {
    const s = score(t);
    if (s > bestScore) {
      best = t;
      bestScore = s;
    }
  };

  // Candidates through pairs of anchors: any scale, any translation.
  for (const [a, b] of twoOf(anchors, (dx, dy) => Math.hypot(dx, dy) >= MIN_BASELINE)) {
    const scale = Math.hypot(a.q.x - b.q.x, a.q.y - b.q.y) / Math.hypot(a.p.x - b.p.x, a.p.y - b.p.y);
    consider({ scale, dx: a.q.x - a.p.x * scale, dy: a.q.y - a.p.y * scale });
  }

  // Candidates through single anchors, with the scale the text sizes give
  // (and with none). One anchor of the part that kept together is enough to
  // find it this way, however small that part is.
  const ratios = anchors.map((a) => a.ratio).filter((ratio) => ratio > 0);
  const scales = new Set([1]);
  if (ratios.length > 0) scales.add(median(ratios));
  const stride = Math.max(1, n / MAX_HYPOTHESES);
  for (const scale of scales) {
    for (let k = 0; k < n; k += stride) {
      const a = anchors[Math.floor(k)]!;
      consider({ scale, dx: a.q.x - a.p.x * scale, dy: a.q.y - a.p.y * scale });
    }
  }

  // The identity stands unless something explains more than it does.
  if (bestScore <= still || !(whole(bestScore) || part(bestScore))) {
    return part(still) ? identity : none;
  }

  // Refine over the anchors that agree with the winner.
  const chosen: Similarity = best;
  const inliers = anchors.filter((a) => agrees(chosen, a));
  const found: number[] = [];
  const half = Math.max(1, inliers.length >> 1);
  for (let i = 0; i < inliers.length; i++) {
    const a = inliers[i]!;
    const b = inliers[(i + half) % inliers.length]!;
    const before = Math.hypot(a.p.x - b.p.x, a.p.y - b.p.y);
    if (before >= MIN_BASELINE) found.push(Math.hypot(a.q.x - b.q.x, a.q.y - b.q.y) / before);
  }
  let scale = found.length ? median(found) : chosen.scale;
  if (Math.abs(scale - 1) < 5e-4) scale = 1;
  scale = roundTo(scale, 6);
  const refined: Similarity = {
    scale,
    dx: roundTo(median(inliers.map(({ p, q }) => q.x - p.x * scale)), 4),
    dy: roundTo(median(inliers.map(({ p, q }) => q.y - p.y * scale)), 4),
  };
  const refinedScore = score(refined);
  const transform = refinedScore >= bestScore ? refined : chosen;
  return {
    transform,
    anchors: total,
    inliers: ofAll(Math.max(refinedScore, bestScore)),
    method: 'text-anchors',
  };
}
