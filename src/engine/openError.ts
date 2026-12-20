import { PdfOpenError } from '../core/engine';

/**
 * Classifies a pdf.js loading failure. By name, not `instanceof`: the display
 * and the extraction side each load their own copy of pdf.js.
 */
export function toOpenError(error: unknown): PdfOpenError {
  if (error instanceof PdfOpenError) return error;
  const name = (error as { name?: unknown } | null)?.name;
  if (name === 'PasswordException') return new PdfOpenError('encrypted', { cause: error });
  if (name === 'InvalidPDFException') return new PdfOpenError('corrupt', { cause: error });
  return new PdfOpenError('unknown', { cause: error });
}
