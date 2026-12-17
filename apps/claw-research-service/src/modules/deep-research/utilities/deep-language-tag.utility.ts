const LANGUAGE_PART = /^[A-Za-z]{2,3}$/u;
const SUBTAG_PART = /^[A-Za-z0-9]{2,8}$/u;
// invariant(security): bounds the shape of a client-sent language tag before it is stored or used in a prompt.
const MAX_SUBTAGS = 3;

/** A language tag such as `en` or `pt-BR`: a language, then up to three subtags. Checked part by part, no backtracking. */
export function isLanguageTag(tag: string): boolean {
  const [language, ...subtags] = tag.split('-');
  return (
    LANGUAGE_PART.test(language ?? '') &&
    subtags.length <= MAX_SUBTAGS &&
    subtags.every((part) => SUBTAG_PART.test(part))
  );
}
