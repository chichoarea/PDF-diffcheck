import type { TextEntity } from '../normalize';
import { middleOf } from './shape';

// Whether a sheet says of itself that a legend is on it. A legend is not found
// by that (see legend.ts), and is where it is without: but where a sheet says
// so, less is taken for one, and it is where to look for that of a set.

const wordless = (text: string) => text.replace(/\s/gu, '');

/** A title is no longer than so many letters: Han, and Latin. */
const [LONGEST_HAN, LONGEST_LATIN] = [16, 40];
const CERTAIN_HAN = /凡例|[図图圖]例/u;
const LIKELY_HAN = /^(?:.{0,8})(?:記号|[符记][号號]|シンボル)(?:表|一覧|[説说說]明|リスト)?$/u;
const CERTAIN_LATIN = /\b(?:legend|legende|légende|leyenda|legenda|zeichenerklärung)\b/iu;
const LIKELY_LATIN = /\b(?:symbols?|symboles?|symbole|símbolos|simbología)\b/iu;
const IN_A_SENTENCE = /[。、．，,;；]|\b(?:see|refer|on|per|in|all|for|the)\b/iu;

/** 2: it is the title of a legend, 1: it may be one, 0: it is none. */
function rankOf(text: string): 0 | 1 | 2 {
  const bare = wordless(text);
  if (bare.length <= LONGEST_HAN && !IN_A_SENTENCE.test(text)) {
    if (CERTAIN_HAN.test(bare) && !/[ぁ-ん]/u.test(bare)) return 2;
    if (LIKELY_HAN.test(bare)) return 1;
  }
  if (text.trim().length > LONGEST_LATIN || IN_A_SENTENCE.test(text)) return 0;
  return CERTAIN_LATIN.test(text) ? 2 : LIKELY_LATIN.test(text) ? 1 : 0;
}

export const isLegendTitle = (text: string): boolean => rankOf(text) > 0;

/** Whether a sheet says that a legend is on it. 2: it does, 1: it may, 0: it does not. */
export function titleRank(texts: readonly Pick<TextEntity, 'text' | 'bbox' | 'size'>[]): 0 | 1 | 2 {
  let rank: 0 | 1 | 2 = 0;
  const ends = texts.filter(({ text }) => text.trim() === '例');
  for (const text of texts) {
    // 凡　　例 is written with its letters far apart.
    const isSpread = /^[凡図图圖]$/u.test(text.text.trim()) && ends.some(({ bbox }) => Math.abs(middleOf(bbox).y - middleOf(text.bbox).y) < 0.5 * text.size && bbox.x > text.bbox.x && bbox.x - text.bbox.x < 15 * text.size);
    const own = isSpread ? 2 : rankOf(text.text);
    if (own > rank) rank = own;
    if (rank === 2) break;
  }
  return rank;
}
