import type { MarkParams } from '../params';
import type { ChangeKind } from '../report';
import type { StrokeGroup } from '../diffStrokes';
import { boundsOf } from './shape';

// The same change is made at many places of a drawing: the same window put
// in on every floor, the same post on every axis. Whoever says what one of
// them is has said it of all, and need not be asked again. They are the same
// where the same lines were taken out and the same put in, at whatever place;
// a line or two are the same all over a sheet and tell nothing.

type Lines = StrokeGroup['lines'];

interface One {
  id: string;
  /** All of its lines, by the corner of the box round them. */
  was: number[][];
  now: number[][];
}

/** The first of each kind, by how many lines there are of it. */
export type ChangedIndex = Map<string, One[]>;

/** So few lines make no shape that is known again. */
const FEW = 3;

function fromCorner({ was, now }: Lines): Omit<One, 'id'> {
  const { x, y } = boundsOf([...was, ...now].map((pts) => ({ pts })));
  const by = (list: readonly (readonly number[])[]) => list.map((pts) => pts.map((v, n) => v - (n % 2 === 0 ? x : y)));
  return { was: by(was), now: by(now) };
}

function sameLines(a: readonly (readonly number[])[], b: readonly (readonly number[])[], within: number): boolean {
  const left = [...b];
  return a.every((pts) => {
    const n = left.findIndex((other) => other.length === pts.length && other.every((v, k) => Math.abs(v - pts[k]!) <= within));
    if (n >= 0) left.splice(n, 1);
    return n >= 0;
  });
}

/** The id of the first item whose lines changed just so, with the same said of it; null where this is it. `index` takes it up then. */
export function changedBefore(index: ChangedIndex, id: string, kind: ChangeKind, lines: Lines, said: string, params: MarkParams): string | null {
  const [before, after] = [lines.was.length, lines.now.length];
  if (Math.max(before, after) < FEW || before + after > 4 * params.lines) return null;
  const one = fromCorner(lines);
  const key = `${kind}|${before}|${after}|${said}`;
  const others = index.get(key) ?? [];
  const same = others.find((other) => sameLines(one.was, other.was, params.off) && sameLines(one.now, other.now, params.off));
  if (same) return same.id;
  others.push({ id, ...one });
  index.set(key, others);
  return null;
}
