import { describe, expect, it } from 'vitest';
import { choosePaging, withPaging } from './paging';

describe('choosePaging', () => {
  it('has the pages of a document follow one another unless the address asks for one at a time', () => {
    expect(choosePaging('')).toBe('continuous');
    expect(choosePaging('?lang=ja&colors=support')).toBe('continuous');
    expect(choosePaging('?lang=ja&pages=single')).toBe('single');
    expect(choosePaging('?pages=')).toBe('continuous');
    expect(choosePaging('?pages=two')).toBe('continuous');
  });
});

describe('withPaging', () => {
  it('writes the choice into the address, and leaves the rest', () => {
    expect(withPaging('https://example.test/tool/?lang=ja&colors=support#top', 'single')).toBe(
      'https://example.test/tool/?lang=ja&colors=support&pages=single#top',
    );
  });

  it('takes it out again: page after page needs no word', () => {
    expect(withPaging('https://example.test/tool/?lang=ja&pages=single', 'continuous')).toBe('https://example.test/tool/?lang=ja');
    expect(withPaging('https://example.test/tool/', 'continuous')).toBe('https://example.test/tool/');
  });
});
