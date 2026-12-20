import { describe, expect, it } from 'vitest';

// A worker started straight from a script's address runs under no policy at
// all (see spawn.ts). Nothing but spawn.ts may start one, and pdf.js is given
// blob: addresses to start its own from.

// Every source file but the tests, by its path from src/. The glob's keys are
// relative to this folder: './spawn.ts', '../ui/App.tsx'.
const sources = import.meta.glob<string>(['../**/*.{ts,tsx}', '!../**/*.test.{ts,tsx}'], {
  query: '?raw',
  import: 'default',
  eager: true,
});
const files = Object.entries(sources).map(([path, text]) => ({
  path: path.replace(/^\.\//, 'worker/').replace(/^\.\.\//, ''),
  text,
}));

describe('workers', () => {
  it('are all started through spawn.ts', () => {
    expect(files.length).toBeGreaterThan(50);
    const starting = files.filter(({ path, text }) => path !== 'worker/spawn.ts' && /new\s+(Shared)?Worker\s*\(/.test(text));
    expect(starting.map(({ path }) => path)).toEqual([]);
  });

  it('of pdf.js are started from blob: addresses', () => {
    const assignments = files.flatMap(({ text }) =>
      [...text.matchAll(/GlobalWorkerOptions\.(\w+)\s*=\s*([^;]+);/g)].map((m) => ({ option: m[1], value: m[2]!.trim() })),
    );
    expect(assignments.length).toBeGreaterThan(0);
    for (const { option, value } of assignments) {
      expect(option).toMatch(/^(workerSrc|rendererSrc)$/);
      expect(value).toMatch(/^workerUrl\(/);
    }
  });
});
