import { describe, expect, it } from 'vitest';
import page from '../../public/ai.html?raw';
import config from '../../vite.config.ts?raw';

const [, script] = /<script>([\s\S]*?)<\/script>/.exec(page)!;
const [, policy] = /http-equiv="Content-Security-Policy" content="([^"]*)"/.exec(page)!;

describe('public/ai.html, the one way out of the page', () => {
  it('runs its own script and nothing else', async () => {
    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(script));
    const hash = btoa(String.fromCharCode(...new Uint8Array(digest)));
    expect(policy).toContain(`script-src 'sha256-${hash}';`);
    expect(policy).toContain("default-src 'none'");
    expect(policy).not.toMatch(/unsafe|'self'|script-src [^;]*https/);
    expect(page.match(/<script/g)).toHaveLength(1);
    expect(script).not.toMatch(/\bimport\b|\beval\b|localStorage|indexedDB|document\.cookie/);
  });

  it('sends no key in the clear, but to this computer', () => {
    expect(/connect-src ([^;]*)/.exec(policy!)![1]).toBe('https: http://localhost:* http://127.0.0.1:*');
  });
});

describe('the page itself', () => {
  it('still may not talk to anything', () => {
    expect(config).toContain(`"connect-src 'self'"`);
    expect(config).toContain(`"frame-src 'self'"`);
  });
});
