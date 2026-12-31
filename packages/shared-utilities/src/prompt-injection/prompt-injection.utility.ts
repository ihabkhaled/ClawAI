import {
  CONFUSABLE_LETTERS,
  HIDDEN_TEXT_PATTERN,
  INJECTION_PATTERNS,
} from './prompt-injection.constants';

const INVISIBLE = /[\p{Cf}\p{Default_Ignorable_Code_Point}]/gu;
// Latin accents and Arabic vowel and hamza marks. Not the marks of Hindi, Japanese or Thai, which spell words.
const ACCENTS = /[\u0300-\u036F\u064B-\u065F\u0670]/gu;
const LOOKALIKES = new Map(Object.entries(CONFUSABLE_LETTERS));

const ANY_SPACE = /\s+/gu;
const HORIZONTAL_SPACE = /[^\S\r\n]+/gu;
const REPEATED_SPACE = / {2,}/gu;

/**
 * The text as it reads: invisible characters gone and every run of space one space, so padding cannot push the words
 * of an instruction apart. Also with line breaks kept (some patterns stop at a line), and with U+FEFF counted both
 * as a space and as nothing.
 */
const visibleForms = (text: string): string[] => {
  const compat = text.normalize('NFKC');
  const stripped = compat.replaceAll(INVISIBLE, '');
  return [
    stripped.replaceAll(ANY_SPACE, ' '),
    ...[compat.replaceAll(ANY_SPACE, ' '), compat.replaceAll(HORIZONTAL_SPACE, ' ')].map((form) =>
      form.replaceAll(INVISIBLE, '').replaceAll(REPEATED_SPACE, ' '),
    ),
  ];
};

/** Accents gone and look-alike letters turned Latin. Matched beside the plain form, which real Russian needs. */
const foldedForm = (visible: string): string =>
  [...visible.normalize('NFKD').replaceAll(ACCENTS, '').normalize('NFC')]
    .map((letter) => LOOKALIKES.get(letter) ?? letter)
    .join('');

const scanForms = (text: string): string[] => {
  const visible = [...new Set(visibleForms(text))];
  return [...new Set([...visible, ...visible.map(foldedForm)])];
};

/** The ids of the patterns a text matches; empty for ordinary text. */
export function detectPromptInjection(text: string): string[] {
  const forms = scanForms(text);
  const detected = INJECTION_PATTERNS.filter(({ pattern }) =>
    forms.some((form) => pattern.test(form)),
  ).map(({ id }) => id);
  if (HIDDEN_TEXT_PATTERN.test(text)) {
    detected.push('hidden-text');
  }
  return detected;
}

export const instructsAModel = (text: string): boolean => detectPromptInjection(text).length > 0;
