import { interpolateView, type ViewCenter } from './viewMath';

const GLIDE_MS = 240;

/** The system is set to show nothing moving that need not. */
export const stillness = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

const ease = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);

/** What takes a view from one place to another in a moment, so that the eye can follow. */
export class Glide {
  readonly #show: (at: ViewCenter) => void;
  #frame = 0;
  #goal: { to: ViewCenter } | null = null;

  /** `show`: called for every step on the way, and for the last one. */
  constructor(show: (at: ViewCenter) => void) {
    this.#show = show;
  }

  /** Where it is going; null while nothing moves. */
  get goal(): ViewCenter | null {
    return this.#goal?.to ?? null;
  }

  /** From one place to another. On its way already: to the new place from there, not from the start again. */
  go(from: ViewCenter, to: ViewCenter): void {
    if (this.#goal) {
      this.#goal.to = to;
      return;
    }
    const goal = { to };
    this.#goal = goal;
    const start = performance.now();
    const step = (now: number) => {
      const t = Math.min(1, Math.max(0, now - start) / GLIDE_MS);
      this.#show(interpolateView(from, goal.to, ease(t)));
      // Stopped by what was shown.
      if (this.#goal !== goal) return;
      if (t < 1) this.#frame = requestAnimationFrame(step);
      else this.#goal = null;
    };
    this.#frame = requestAnimationFrame(step);
  }

  stop(): void {
    if (this.#goal) cancelAnimationFrame(this.#frame);
    this.#goal = null;
  }
}
