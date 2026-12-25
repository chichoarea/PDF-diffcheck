import { describe, expect, it } from 'vitest';
import { LANGUAGES, chooseLanguage, draftLanguage, languageShown, messages, withLanguage } from './index';

describe('chooseLanguage', () => {
  it('takes the language the address names', () => {
    expect(chooseLanguage('?lang=zh', ['ja'])).toBe('zh');
    expect(chooseLanguage('?a=1&lang=en', ['ja'])).toBe('en');
    expect(chooseLanguage('?lang=ja', ['en-US'])).toBe('ja');
  });

  it('goes by the browser where the address names none, or one there is not', () => {
    expect(chooseLanguage('', ['ja-JP', 'en'])).toBe('ja');
    expect(chooseLanguage('?lang=fr', ['ja'])).toBe('ja');
    expect(chooseLanguage('?lang=', ['zh-CN'])).toBe('zh');
  });

  it('shows simplified Chinese in a traditional Chinese browser too', () => {
    expect(chooseLanguage('', ['zh-TW'])).toBe('zh');
    expect(chooseLanguage('', ['zh-Hant-HK', 'en'])).toBe('zh');
  });

  it('takes the first of the browser languages that there is', () => {
    expect(chooseLanguage('', ['fr-FR', 'fr', 'ja', 'en'])).toBe('ja');
    expect(chooseLanguage('', ['EN-gb'])).toBe('en');
  });

  it('shows English for anything else', () => {
    expect(chooseLanguage('', ['fr-FR', 'de'])).toBe('en');
    expect(chooseLanguage('', [])).toBe('en');
    // "jam" is not Japanese.
    expect(chooseLanguage('', ['jam'])).toBe('en');
  });
});

describe('draftLanguage', () => {
  it('goes by the sheets, and by the page where they do not tell', () => {
    expect(draftLanguage('ja', 'zh')).toBe('ja');
    expect(draftLanguage('en', 'ja')).toBe('en');
    expect(draftLanguage(undefined, 'ja')).toBe('ja');
    expect(LANGUAGES.map((shown) => draftLanguage('han', shown))).toEqual(['ja', 'zh', 'zh']);
  });

  it('knows which language some messages are in', () => {
    expect(LANGUAGES.map((language) => languageShown(messages[language]))).toEqual(LANGUAGES);
  });
});

describe('withLanguage', () => {
  it('writes the language into the address and leaves the rest', () => {
    expect(withLanguage('https://example.test/tool/', 'en')).toBe('https://example.test/tool/?lang=en');
    expect(withLanguage('https://example.test/tool/?lang=ja#top', 'zh')).toBe(
      'https://example.test/tool/?lang=zh#top',
    );
    expect(withLanguage('http://localhost:5173/?a=1', 'ja')).toBe('http://localhost:5173/?a=1&lang=ja');
  });
});

/** Every entry of a language, by its path: 'list.page' → 'function'. */
function shape(value: unknown, path = ''): string[] {
  if (Array.isArray(value)) return [`${path}: ${value.length} strings`];
  if (typeof value === 'object' && value !== null) {
    return Object.entries(value).flatMap(([key, inner]) => shape(inner, path ? `${path}.${key}` : key));
  }
  return [`${path}: ${typeof value}`];
}

describe('messages', () => {
  it('has the same entries in every language', () => {
    for (const language of LANGUAGES) {
      expect(shape(messages[language]), language).toEqual(shape(messages.ja));
    }
  });

  it('leaves no entry empty', () => {
    const texts = (value: unknown): string[] =>
      typeof value === 'string'
        ? [value]
        : typeof value === 'object' && value !== null
          ? Object.values(value).flatMap(texts)
          : [];
    for (const language of LANGUAGES) {
      expect(texts(messages[language]).filter((text) => text.trim() === ''), language).toEqual([]);
    }
  });

  it('counts pages in each language', () => {
    expect(messages.ja.list.page(44, 43)).toBe('旧 44 → 新 43 ページ目');
    // Not "New page 1": that would read as a page that was added.
    expect(messages.en.list.page(44, 43)).toBe('Page 44 (old) → 43 (new)');
    expect(messages.en.list.page(null, 1)).toBe('Page 1 (new)');
    expect(messages.en.list.page(2, null)).toBe('Page 2 (old)');
    expect(messages.zh.list.page(44, 43)).toBe('旧 44 → 新 43 页');
    expect(messages.en.list.page(3, 3)).toBe('Page 3');
    expect(messages.zh.list.page(null, 3)).toBe('新版第 3 页');
    expect(messages.zh.list.page(2, null)).toBe('旧版第 2 页');
    expect(messages.en.slot.pageCount(1)).toBe('1 page');
    expect(messages.en.slot.pageCount(12)).toBe('12 pages');
  });

  it('names an export by how the files were compared, and by the two files', () => {
    const name = (language: (typeof LANGUAGES)[number], oldName: string, newName: string) =>
      messages[language].export.fileName(oldName, newName, messages[language].mode.options.flow.short);
    expect(name('ja', 'spec-r4.pdf', 'spec-r7.pdf')).toBe('差分_文書_spec-r4_spec-r7');
    expect(name('en', 'spec-r4.pdf', 'spec-r7.pdf')).toBe('diff_documents_spec-r4_spec-r7');
    expect(name('zh', 'spec.pdf', 'spec.pdf')).toBe('差异_文档_spec');
    expect(messages.ja.export.fileName('a.pdf', 'b.pdf', messages.ja.mode.options.fixed.short)).toBe('差分_図面_a_b');
  });

  it('says which file is nothing but pictures, and what that does to the list', () => {
    const old = { old: true, new: false };
    const both = { old: true, new: true };
    expect(messages.ja.list.imageOnly(old)).toBe('旧のPDFは画像だけで、文字も線も読み取れません。新の文字と線は、すべて追加として並びます');
    expect(messages.en.list.imageOnly({ old: false, new: true })).toBe(
      'The new PDF is only pictures: no text or lines can be read from it. All the text and lines of the old PDF are listed as removed',
    );
    expect(messages.zh.list.imageOnly(old)).toBe('旧版 PDF 只有图像，读不出文字和线条。新版的文字和线条都会列成新增');
    expect(messages.ja.list.imageOnly(both)).toBe('2つのPDFはどちらも画像だけで、文字も線も読み取れません。ページの見た目の違いだけを比べます');
    expect(messages.en.list.imageOnly(both)).toBe(
      'Both PDFs are only pictures: no text or lines can be read from them. Only how the pages look is compared',
    );
    expect(messages.zh.list.imageOnly(both)).toBe('两个 PDF 都只有图像，读不出文字和线条。只比较页面的样子');
  });

  it('writes the dates a note gives as each language writes a day', () => {
    // Noon in UTC is the same day wherever the test runs.
    const [old, now] = ['2025-03-14T12:00:00.000Z', '2024-11-02T12:00:00.000Z'];
    expect(messages.ja.list.swapped(old, now)).toContain('（旧 2025年3月14日、新 2024年11月2日）');
    expect(messages.en.list.swapped(old, now)).toContain('(old 14 Mar 2025, new 2 Nov 2024)');
    expect(messages.zh.list.swapped(old, now)).toContain('（旧 2025年3月14日，新 2024年11月2日）');
  });
});
