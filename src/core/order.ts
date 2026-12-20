import type { ChangeItem, CompareMode } from './report';

/** Page by page: the same change on other pages too (see ChangeItem.repeats). */
export const isRepeated = (item: Pick<ChangeItem, 'repeats'>): boolean => (item.repeats?.length ?? 0) > 0;

/**
 * The items in the order they are reviewed: the order of the list and of the
 * CSV. First, the same changes on several pages, which are not of one page;
 * then page by page, and on each page 未説明 first, where what the tool could
 * not explain is not passed over; then the rest in the order of the Report,
 * 移動のみ among them. Flowing text has none of either, and keeps its order.
 */
export function reviewOrder(items: readonly ChangeItem[]): ChangeItem[] {
  const repeated: ChangeItem[] = [];
  const pages: ChangeItem[] = [];
  let page: number | null = null;
  let unexplained: ChangeItem[] = [];
  let rest: ChangeItem[] = [];
  const close = () => {
    pages.push(...unexplained, ...rest);
    unexplained = [];
    rest = [];
  };
  for (const item of items) {
    if (isRepeated(item)) {
      repeated.push(item);
      continue;
    }
    if (item.page !== page) {
      close();
      page = item.page;
    }
    if (item.kind === 'unexplained') unexplained.push(item);
    else rest.push(item);
  }
  close();
  return [...repeated, ...pages];
}

/**
 * The items in the order they are numbered, and written in the CSV: that of
 * the list, except that 移動のみ come after all the rest. They are folded away
 * unless asked for, and so the numbers of what the list shows run 1, 2, 3…
 * without a gap, up to how many there are to review. Flowing text lists moved
 * text with the rest, and keeps the order of the list.
 */
export function numberOrder(items: readonly ChangeItem[], mode: CompareMode | undefined): ChangeItem[] {
  const ordered = reviewOrder(items);
  if (mode === 'flow') return ordered;
  return [...ordered.filter((item) => item.kind !== 'moved'), ...ordered.filter((item) => item.kind === 'moved')];
}

/**
 * Each item's number, from 1, in the order above: what the list and the CSV
 * call it by, so that one person can tell another which one is meant
 * ("#245"). Every item is numbered, so a number stays with its item whatever
 * is folded away or narrowed out. Within this comparison only.
 */
export function itemNumbers(items: readonly ChangeItem[], mode: CompareMode | undefined): Map<string, number> {
  return new Map(numberOrder(items, mode).map((item, at) => [item.id, at + 1]));
}
