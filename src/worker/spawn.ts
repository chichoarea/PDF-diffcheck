// Every worker of this page is started from a blob: URL whose script does
// nothing but import the real one.
//
// The page's Content-Security-Policy is a <meta> element (see vite.config.ts):
// a static host such as GitHub Pages sends no headers of our choosing. A
// worker started straight from a script's address takes its policy from the
// response that delivered that script, which carries none, so it could
// connect anywhere; and the workers are where the files are read. A worker
// started from a blob: URL takes the policy of whoever started it instead:
// the page's, and in a worker started by a worker, that worker's, which is
// again the page's. So no worker may connect to anything but the page's own
// origin either.

/** Blob URLs already made, by the address of the script they import. */
const made = new Map<string, string>();

/**
 * A blob: URL for a module worker that runs the script at `url`, which is
 * resolved against `base` (a module's `import.meta.url`: inside a worker
 * started this way, `location` is the blob's address, against which nothing
 * can be resolved). One URL per script, kept for the page's lifetime: pdf.js
 * starts a worker from the same one for every document it opens.
 */
export function workerUrl(url: string, base: string): string {
  const script = new URL(url, base).href;
  let blob = made.get(script);
  if (blob === undefined) {
    blob = URL.createObjectURL(new Blob([`import ${JSON.stringify(script)};\n`], { type: 'text/javascript' }));
    made.set(script, blob);
  }
  return blob;
}

/** A module worker running the script at `url` (see workerUrl), under its starter's policy. */
export function startWorker(url: string, base: string): Worker {
  return new Worker(workerUrl(url, base), { type: 'module' });
}
