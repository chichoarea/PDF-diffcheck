import type { OpenFailure } from '../core/engine';

// The two file slots (旧 / 新). Kept as a tuple so the top bar can later grow
// into a list of versions without changing what a slot is.

export type SlotIndex = 0 | 1;

/**
 * `together`: the files dropped or chosen in one go share this number, until
 * both are open and put in order (see orderingSlotsReducer).
 */
export type Slot<TDoc> =
  | { status: 'empty' }
  | { status: 'loading'; loadId: number; name: string; together?: number }
  | { status: 'ready'; loadId: number; name: string; doc: TDoc; together?: number }
  | { status: 'error'; loadId: number; name: string; reason: OpenFailure };

export type ReadySlot<TDoc> = Extract<Slot<TDoc>, { status: 'ready' }>;

/** Why two files chosen together were swapped: by the dates the files give, or by their names. */
export type OrderedBy = 'dates' | 'names';

export interface SlotsState<TDoc> {
  slots: readonly [Slot<TDoc>, Slot<TDoc>];
  /**
   * The two files chosen together were put the other way round from the
   * order they came in, and why; gone with whatever is done to the slots
   * next (a swap by hand above all).
   */
  ordered?: OrderedBy;
}

export type SlotsAction<TDoc> =
  | { type: 'start'; slot: SlotIndex; loadId: number; name: string; together?: number }
  | { type: 'loaded'; loadId: number; doc: TDoc }
  | { type: 'failed'; loadId: number; reason: OpenFailure }
  | { type: 'swap' }
  /** The file of one slot taken out: the wrong one was put in. */
  | { type: 'remove'; slot: SlotIndex }
  /** Back to two empty slots. */
  | { type: 'clear' };

export function initialSlots<TDoc>(): SlotsState<TDoc> {
  return { slots: [{ status: 'empty' }, { status: 'empty' }] };
}

const isFree = (slot: Slot<unknown>) => slot.status === 'empty' || slot.status === 'error';

/** How many files can still be dropped. */
export const freeSlots = <TDoc>(state: SlotsState<TDoc>) => state.slots.filter(isFree).length;

/**
 * Which slots the next `fileCount` dropped files go to, in drop order: 旧
 * first, then 新. More files than free slots: none of them (null). Which of
 * them are the two to compare is not for the tool to guess.
 */
export function planDrop<TDoc>(state: SlotsState<TDoc>, fileCount: number): SlotIndex[] | null {
  const free = ([0, 1] as const).filter((i) => isFree(state.slots[i]));
  if (fileCount > free.length) return null;
  return free.slice(0, Math.max(0, fileCount));
}

function replaceByLoadId<TDoc>(
  state: SlotsState<TDoc>,
  loadId: number,
  next: (slot: Extract<Slot<TDoc>, { status: 'loading' }>) => Slot<TDoc>,
): SlotsState<TDoc> {
  const index = state.slots.findIndex((s) => s.status === 'loading' && s.loadId === loadId);
  const slot = state.slots[index];
  if (!slot || slot.status !== 'loading') return state;
  const slots = [...state.slots] as [Slot<TDoc>, Slot<TDoc>];
  slots[index] = next(slot);
  return { slots };
}

export function slotsReducer<TDoc>(
  state: SlotsState<TDoc>,
  action: SlotsAction<TDoc>,
): SlotsState<TDoc> {
  switch (action.type) {
    case 'start': {
      const slots = [...state.slots] as [Slot<TDoc>, Slot<TDoc>];
      slots[action.slot] = {
        status: 'loading',
        loadId: action.loadId,
        name: action.name,
        ...(action.together !== undefined && { together: action.together }),
      };
      return { slots };
    }
    case 'loaded':
      return replaceByLoadId(state, action.loadId, (s) => ({
        status: 'ready',
        loadId: s.loadId,
        name: s.name,
        doc: action.doc,
        ...(s.together !== undefined && { together: s.together }),
      }));
    case 'failed':
      return replaceByLoadId(state, action.loadId, (s) => ({
        status: 'error',
        loadId: s.loadId,
        name: s.name,
        reason: action.reason,
      }));
    case 'swap':
      return { slots: [state.slots[1], state.slots[0]] };
    case 'remove': {
      const slots = [...state.slots] as [Slot<TDoc>, Slot<TDoc>];
      slots[action.slot] = { status: 'empty' };
      return { slots };
    }
    case 'clear':
      return initialSlots();
  }
}

/**
 * The reducer, where two files dropped or chosen together are put in order
 * once both are open: the older one in 旧, where `reversed` says the one
 * that came first is the newer, and by what (the dates the files give, their
 * names). Which came first in a drop is the system's order, which says
 * nothing; where the files say nothing either, that order stays. Decided
 * once: what is swapped by hand afterwards stays swapped.
 */
export function orderingSlotsReducer<TDoc>(
  reversed: (first: ReadySlot<TDoc>, second: ReadySlot<TDoc>) => OrderedBy | null,
) {
  return (state: SlotsState<TDoc>, action: SlotsAction<TDoc>): SlotsState<TDoc> => {
    const next = slotsReducer(state, action);
    if (action.type !== 'loaded' || next === state) return next;
    const [first, second] = next.slots;
    if (first.status !== 'ready' || second.status !== 'ready') return next;
    if (first.together === undefined || first.together !== second.together) return next;
    const settled = (slot: ReadySlot<TDoc>): ReadySlot<TDoc> => {
      const { together: _, ...rest } = slot;
      return rest;
    };
    const [a, b] = [settled(first), settled(second)];
    const by = reversed(a, b);
    return by === null ? { slots: [a, b] } : { slots: [b, a], ordered: by };
  };
}

export function bothReady<TDoc>(
  state: SlotsState<TDoc>,
): readonly [ReadySlot<TDoc>, ReadySlot<TDoc>] | null {
  const [a, b] = state.slots;
  return a.status === 'ready' && b.status === 'ready' ? [a, b] : null;
}
