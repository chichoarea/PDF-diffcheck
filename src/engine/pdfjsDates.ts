import type { PDFDocumentProxy } from 'pdfjs-dist';
import type { FileDates } from '../core/engine';

/** pdf.js's reader of PDF dates ("D:20251203…"), from whichever build is in use. */
export interface PdfDateReader {
  toDateObject(input: string): Date | null;
}

/** The first PDF was written in 1993: a file that says it is older does not know its date. */
const FIRST_PDF = Date.UTC(1993, 0, 1);

/**
 * The dates the document information dictionary gives, where they can be
 * read. The same for the pipeline, which writes them into the Report, and
 * for the page, which puts two files dropped together in order by them.
 */
export async function datesOf(doc: PDFDocumentProxy, reader: PdfDateReader): Promise<FileDates> {
  const info = await doc.getMetadata().then(
    ({ info }) => info as Record<string, unknown>,
    () => ({}) as Record<string, unknown>,
  );
  const read = (value: unknown) => {
    const date = typeof value === 'string' ? reader.toDateObject(value) : null;
    return date && !Number.isNaN(date.getTime()) && date.getTime() >= FIRST_PDF ? date.toISOString() : null;
  };
  return { created: read(info['CreationDate']), modified: read(info['ModDate']) };
}
