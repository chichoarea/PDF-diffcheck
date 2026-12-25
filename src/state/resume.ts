import type { CompareMode } from '../core/report';
import type { SavedRecord } from '../core/resume';

/**
 * A record of an earlier review put in: the data (JSON) exported then (see
 * readRecord). It is kept until the comparison of the same two files is
 * done, and put back then. Or why a file put in as one was not taken.
 * `switched`: the files are compared as the record says, not as they look.
 */
export type Resume =
  | { kind: 'record'; name: string; record: SavedRecord; switched: boolean }
  | { kind: 'notRecord'; name: string }
  | { kind: 'several' };

/** What the list says of it (see matchRecord). */
export type ResumeNote =
  | { kind: 'applied'; name: string; applied: number; written: number; missing: number; switched: boolean }
  | { kind: 'otherFiles' | 'reversed'; name: string }
  | { kind: 'otherMode'; name: string; mode: CompareMode }
  | { kind: 'notRecord'; name: string }
  | { kind: 'several' };

/** A file put in that may be such a record, by its type or its name. */
export const isRecordFile = (file: File): boolean =>
  file.type === 'application/json' || /\.json$/i.test(file.name);

/**
 * Two PDFs put in with a record, in its order: the one named as its old
 * file first. Null where their names do not say which is which.
 */
export function inRecordOrder<T extends { name: string }>(files: readonly T[], record: SavedRecord): T[] | null {
  const [a, b] = files;
  const { old: older, new: newer } = record.files;
  if (files.length !== 2 || !a || !b || older.name === newer.name) return null;
  if (a.name === older.name && b.name === newer.name) return [a, b];
  if (a.name === newer.name && b.name === older.name) return [b, a];
  return null;
}
