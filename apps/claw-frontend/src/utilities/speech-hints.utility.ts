import {
  STT_CONTEXT_WIRE_MAX_CHARS,
  STT_LANGUAGE_HINT_WIRE_MAX_CHARS,
} from '@/constants/composer-attachment.constants';

function primaryOf(tag: string): string {
  return tag.split('-')[0]?.toLowerCase() ?? '';
}

/**
 * The language a recording is most likely spoken in. A non-English interface names it (with the browser's regional
 * variant when it has one). An English interface only says so when the browser prefers another language; otherwise
 * nothing is sent, because a wrong hint hurts more than none.
 */
export function resolveSttLanguageHint(
  locale: string,
  browserLanguages: readonly string[],
): string | undefined {
  const usable = browserLanguages.filter((tag) => tag.length <= STT_LANGUAGE_HINT_WIRE_MAX_CHARS);
  if (primaryOf(locale) !== 'en') {
    return usable.find((tag) => primaryOf(tag) === primaryOf(locale)) ?? locale;
  }
  const [preferred] = usable;
  return preferred !== undefined && primaryOf(preferred) !== 'en' ? preferred : undefined;
}

/** The thread's recent words, newest first so the server's cut keeps the latest ones. */
export function buildSttContext(newestFirst: readonly { content: string }[]): string | undefined {
  const text = newestFirst
    .map((message) => message.content.trim())
    .filter((content) => content.length > 0)
    .join('\n')
    .slice(0, STT_CONTEXT_WIRE_MAX_CHARS);
  return text.length > 0 ? text : undefined;
}
