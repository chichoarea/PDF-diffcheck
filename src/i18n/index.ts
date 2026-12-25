import type { SheetLanguage } from '../core/language';
import { en } from './en';
import { ja, type Messages } from './ja';
import { zh } from './zh';

export type { Messages };

export type Language = 'ja' | 'en' | 'zh';

/** In the order the switch shows them. */
export const LANGUAGES: readonly Language[] = ['ja', 'en', 'zh'];

export const messages: Record<Language, Messages> = { ja, en, zh };

/** Each language by its own name, whatever the interface is in. */
export const LANGUAGE_NAMES: Record<Language, string> = {
  ja: '日本語',
  en: 'English',
  zh: '中文',
};

/** For the document's `lang`, which also picks the right glyphs for Han characters. */
export const LANGUAGE_TAGS: Record<Language, string> = {
  ja: 'ja',
  en: 'en',
  zh: 'zh-Hans',
};

/** The address parameter a chosen language is kept in. */
const PARAMETER = 'lang';

const isLanguage = (value: string | null): value is Language =>
  value !== null && (LANGUAGES as readonly string[]).includes(value);

/**
 * The language to show: the one the address names (`?lang=ja`), else the
 * first of the browser's languages that there is, else English. Chinese of
 * any kind is shown in simplified Chinese.
 *
 * `search` is `location.search`; `preferred` is `navigator.languages`.
 */
export function chooseLanguage(search: string, preferred: readonly string[]): Language {
  const named = new URLSearchParams(search).get(PARAMETER);
  if (isLanguage(named)) return named;
  for (const tag of preferred) {
    const primary = tag.toLowerCase().split('-')[0] ?? '';
    if (isLanguage(primary)) return primary;
  }
  return 'en';
}

/**
 * What the tool writes of the changes goes with the drawing, and so is in its
 * language, as far as the sheets tell it and there are words for it; else in
 * that of the page, `shown`. Han characters without kana are Chinese, but a
 * sheet may have so few words that Japanese ones have no kana either.
 */
export function draftLanguage(sheets: SheetLanguage | undefined, shown: Language): Language {
  if (sheets === 'han') return shown === 'en' ? 'zh' : shown;
  return sheets ?? shown;
}

/** Which language these messages are in. */
export const languageShown = (t: Messages): Language => LANGUAGES.find((language) => messages[language] === t)!;

/** The address with the language written into it; the rest of it stays. */
export function withLanguage(href: string, language: Language): string {
  const url = new URL(href);
  url.searchParams.set(PARAMETER, language);
  return url.href;
}
