import {
  APP_LANGUAGES,
  HARNESS_ADDRESS_MARK,
  HARNESS_ARABIC_ONLY_LETTERS,
  HARNESS_LANGUAGE_RULE,
  HARNESS_LANGUAGE_RULE_UNKNOWN,
  HARNESS_LANGUAGE_SCRIPTS,
  HARNESS_LATIN_MIN_SHARE,
  HARNESS_LATIN_SCRIPT,
  HARNESS_NON_LATIN_LETTERS,
  HARNESS_OWN_SCRIPT_MIN_SHARE,
  HARNESS_QUOTED_PATTERN,
  HARNESS_WRONG_LATIN_SCORE,
  SELF_CRAWL_NARRATIONS,
} from '../constants/harness-language.constants';
import { currentAppLanguage } from './app-language.utility';
import { languageOfText } from './deep-research-language.utility';

/** The language of this turn's work log: the app's, else (a client that names none) the message's when it is clear. */
export function harnessLanguageOf(message: string): string | undefined {
  return currentAppLanguage() ?? languageOfText(message);
}

/** "Arabic" for `ar`, as a prompt written in English names it. */
export function languageNameOf(tag: string): string {
  return new Intl.DisplayNames(['en'], { type: 'language' }).of(tag) ?? tag;
}

/** The closing rule of a prompt that writes work-log lines. */
export function harnessLanguageRule(language: string | undefined): string {
  return language === undefined
    ? HARNESS_LANGUAGE_RULE_UNKNOWN
    : HARNESS_LANGUAGE_RULE.replaceAll('{LANGUAGE}', languageNameOf(language));
}

/** A line in Latin letters is told by its common words, also when it names something in another script. */
function isInAnotherLatinLanguage(words: string, language: string, share: number): boolean {
  const latin = words.replaceAll(HARNESS_NON_LATIN_LETTERS, ' ');
  if (share < HARNESS_LATIN_MIN_SHARE) {
    return languageOfText(latin) !== language;
  }
  const read = languageOfText(latin, HARNESS_WRONG_LATIN_SCORE);
  return read !== undefined && read !== language;
}

/** True when a line is clearly not in `language`; an unsure guess is never enough to call it wrong. */
function isInAnotherLanguage(text: string, language: string): boolean {
  const words = text
    .replaceAll(HARNESS_QUOTED_PATTERN, ' ')
    .split(/\s+/u)
    .filter((word) => !HARNESS_ADDRESS_MARK.test(word))
    .join(' ');
  const letters = words.match(/\p{L}/gu)?.length ?? 0;
  if (letters === 0) {
    return false;
  }
  const script = HARNESS_LANGUAGE_SCRIPTS.get(language);
  const share = (words.match(script ?? HARNESS_LATIN_SCRIPT)?.length ?? 0) / letters;
  if (script === undefined) {
    return isInAnotherLatinLanguage(words, language, share);
  }
  if (share < HARNESS_OWN_SCRIPT_MIN_SHARE) {
    return true;
  }
  const read = languageOfText(words, HARNESS_WRONG_LATIN_SCORE);
  // A line in the right script but Latin names in the majority is read as their language; the script already spoke.
  const isOther = read !== undefined && read !== language && HARNESS_LANGUAGE_SCRIPTS.has(read);
  return language === 'fa' && read === 'ar' ? HARNESS_ARABIC_ONLY_LETTERS.test(words) : isOther;
}

/**
 * A model's work-log line, or '' when it came in another language: small planners ignore the rule now and then, and no
 * line is better than one the reader cannot read. The fixed lines of the log still say what happens.
 */
export function harnessLine(text: string, language: string | undefined): string {
  const isKnown = language !== undefined && APP_LANGUAGES.has(language);
  return isKnown && isInAnotherLanguage(text, language) ? '' : text;
}

/** Both model-written lines of a plan, a second look or a gap check, kept to the work log's language. */
export function inHarnessLanguage<T extends { thinking: string; narration: string }>(
  step: T,
  language: string | undefined,
): T {
  return {
    ...step,
    thinking: harnessLine(step.thinking, language),
    narration: harnessLine(step.narration, language),
  };
}

/** Said before the platform's own site is read. */
export function selfCrawlNarration(message: string): string {
  const lines = new Map<string, string>(Object.entries(SELF_CRAWL_NARRATIONS));
  return lines.get(harnessLanguageOf(message) ?? 'en') ?? SELF_CRAWL_NARRATIONS.en;
}
