import { existsSync, readdirSync, readFileSync } from 'node:fs';
import react from '@vitejs/plugin-react';
import { licensePlugin, type LicenseInfo } from 'rolldown-license-plugin';
import type { Plugin } from 'vite';
import { defineConfig } from 'vitest/config';

// No external connections at all: everything is same-origin, and the page may
// not talk to anything else. The one frame it can have is public/ai.html, the
// way out to an AI service for whoever fills one in; that has a policy of its
// own. 'wasm-unsafe-eval' only lets pdf.js instantiate
// its own (same-origin) image/colour decoders; it does not allow eval().
// Workers are started from blob: URLs, which is what puts them under this
// policy too (see src/worker/spawn.ts); the scripts they import are 'self'.
const CSP = [
  "default-src 'none'",
  "script-src 'self' 'wasm-unsafe-eval'",
  "worker-src 'self' blob:",
  "style-src 'self'",
  "img-src 'self' blob: data:",
  "font-src 'self' blob: data:",
  "connect-src 'self'",
  "frame-src 'self'",
  "base-uri 'none'",
  "form-action 'none'",
].join('; ');

// Build only: the dev server needs inline scripts and a websocket for HMR.
function csp(): Plugin {
  return {
    name: 'pdf-sabun:csp',
    apply: 'build',
    transformIndexHtml() {
      return [
        {
          tag: 'meta',
          attrs: { 'http-equiv': 'Content-Security-Policy', content: CSP },
          injectTo: 'head-prepend',
        },
      ];
    },
  };
}

// ---- Third-party licences ----
// The built page carries the licence of everything it bundled from
// node_modules, in one plain-text file beside index.html. A licence not on this
// list (GPL, AGPL, LGPL, one not known here, or none at all) stops the build,
// so a new dependency's licence is looked at before it ships.
const PERMITTED = new Set(['MIT', 'ISC', 'BSD-2-Clause', 'BSD-3-Clause', 'Apache-2.0', '0BSD']);
const LICENCES_FILE = 'THIRD-PARTY-LICENSES.txt';

// An SPDX expression: "MIT", "(MIT OR GPL-3.0)" (MIT can be chosen), "(MIT AND
// Zlib)" (both apply). Nested or mixed expressions are left to a person.
function permitted(expression: string): boolean {
  const ids = expression.trim().replace(/^\((.*)\)$/, '$1');
  if (/[()]/.test(ids) || (/ AND /.test(ids) && / OR /.test(ids))) return false;
  if (/ OR /.test(ids)) return ids.split(' OR ').some((id) => PERMITTED.has(id.trim()));
  return ids.split(' AND ').every((id) => PERMITTED.has(id.trim()));
}

// The workers are bundled while the page's own code is transformed, so what
// they bundled is in before the page's build writes the file.
const bundled = new Map<string, LicenseInfo>();

function licences(writes: boolean): Plugin {
  const plugin = licensePlugin({
    allow: ({ license }) => permitted(license),
    failOnViolation: true,
    failOnUnlicensed: true,
    done(found, context) {
      for (const one of found) bundled.set(`${one.name}@${one.version}`, one);
      if (!writes) return;
      context.emitFile({ type: 'asset', fileName: LICENCES_FILE, source: licenceFile([...bundled.values()]) });
    },
  });
  return {
    ...plugin,
    name: writes ? 'pdf-sabun:licences' : 'pdf-sabun:licences-worker',
    apply: 'build',
    buildStart() {
      if (writes) bundled.clear();
    },
  } as Plugin;
}

const OCTICONS = `MIT License

Copyright (c) 2026 GitHub Inc.

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.`;

function licenceFile(found: LicenseInfo[]): string {
  const rule = '='.repeat(72);
  const parts = [
    'PDF-diffcheck: third-party licences',
    '',
    'This page includes the software below, each with its licence. PDF-diffcheck',
    'itself is licensed under the Apache License 2.0: see LICENSE and NOTICE in',
    repository.url,
  ];
  // Copied into src/ui/GitHubMark.tsx: not a package, so the plugin does not see it.
  parts.push('', rule, 'Octicons 19.44.0, the GitHub mark (MIT)', rule, '', OCTICONS);
  const byName = (a: LicenseInfo, b: LicenseInfo) => a.name.localeCompare(b.name) || a.version.localeCompare(b.version);
  for (const one of found.sort(byName)) {
    parts.push('', rule, `${one.name} ${one.version} (${one.license})`, rule, '', one.licenseText.trim());
  }
  // pdf.js's data files (character maps, fonts, colour profiles, image
  // decoders) are copied in as they are, each folder with its own licences.
  const pdfjs = new URL('./public/pdfjs/', import.meta.url);
  if (!existsSync(pdfjs)) throw new Error('public/pdfjs is missing: `npm run build` copies it in first');
  for (const dir of readdirSync(pdfjs, { withFileTypes: true }).filter((e) => e.isDirectory())) {
    for (const file of readdirSync(new URL(`${dir.name}/`, pdfjs)).sort()) {
      if (!/^licen[cs]e/i.test(file)) continue;
      const text = readFileSync(new URL(`${dir.name}/${file}`, pdfjs), 'utf8');
      parts.push('', rule, `pdfjs/${dir.name}/${file} (pdf.js data files)`, rule, '', text.trim());
    }
  }
  return `${parts.join('\n')}\n`;
}

const { version, repository } = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')) as {
  version: string;
  repository: { url: string };
};

export default defineConfig(({ command }) => {
  // A build is always a production build, even if the shell that runs it has
  // NODE_ENV=development set (Vite would otherwise bundle React's dev build).
  if (command === 'build') process.env.NODE_ENV = 'production';
  return {
    base: './',
    plugins: [react(), csp(), licences(true)],
    define: { __APP_VERSION__: JSON.stringify(version), __REPOSITORY__: JSON.stringify(repository.url) },
    build: { target: 'es2023' },
    // The pipeline worker is an ES module (it imports pdf.js and starts a
    // nested module worker).
    worker: { format: 'es', plugins: () => [licences(false)] },
    test: {
      environment: 'node',
      include: ['src/**/*.test.ts'],
      // Style sheets are empty in a test unless they are named: this one is read as text (palette.test.ts).
      css: { include: [/app\.css/] },
    },
  };
});
