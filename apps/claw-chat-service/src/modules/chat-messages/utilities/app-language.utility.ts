import { AsyncLocalStorage } from 'node:async_hooks';

import { APP_LANGUAGES } from '../constants/harness-language.constants';

/**
 * The language the app is shown in for the current request. The work log ("harness") is written in it; the answer is
 * not: that follows the user's message. Undefined for a client that named none.
 */
const languageStorage = new AsyncLocalStorage<{ readonly language: string | undefined }>();

/**
 * The app language an `Accept-Language` header names. Our page sends exactly one bare tag ("ar"). A list, a region or a
 * weight ("en-US,en;q=0.9") is the browser's own default, sent by a page that is not ours or older than the header, and
 * says nothing about the language the app is shown in.
 */
export function appLanguageOf(header: string | undefined): string | undefined {
  const tag = (header ?? '').trim().toLowerCase();
  return APP_LANGUAGES.has(tag) ? tag : undefined;
}

/** Runs `work`, and everything it starts, for a page shown in `language`. */
export function runWithAppLanguage<T>(language: string | undefined, work: () => T): T {
  return languageStorage.run({ language }, work);
}

export function currentAppLanguage(): string | undefined {
  return languageStorage.getStore()?.language;
}
