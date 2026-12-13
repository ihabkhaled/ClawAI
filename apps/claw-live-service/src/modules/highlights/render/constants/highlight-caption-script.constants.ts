/**
 * Languages written in one script count as one family: a line in Persian letters inside Arabic
 * speech is the same script, a line in Latin letters is not. Every language not listed is its own
 * family. Latin script (and mixed text) is the family `latin`.
 */
export const HIGHLIGHT_CAPTION_SCRIPT_FAMILIES: Readonly<Record<string, string>> = {
  ar: 'arabic',
  fa: 'arabic',
  ur: 'arabic',
  ru: 'cyrillic',
  uk: 'cyrillic',
  ja: 'cjk',
  zh: 'cjk',
};
export const HIGHLIGHT_CAPTION_LATIN_FAMILY = 'latin';

/**
 * The share of a clip's letters the spoken script must hold before a line in another script is
 * called wrong. Below it the clip really mixes scripts and nothing is dropped for its script.
 */
// invariant(math): a clear majority; a clip that is half one script and half another has no "wrong" one.
export const HIGHLIGHT_CAPTION_SCRIPT_MAJORITY_SHARE = 0.6;
/** A line with fewer letters than this says nothing a viewer can read. */
// invariant(unit): one letter is a stray sound; two are the shortest word that can be captioned.
export const HIGHLIGHT_CAPTION_MIN_LETTERS = 2;
/** The replacement character a speech model writes for sound it could not decode. */
export const HIGHLIGHT_CAPTION_UNDECODED_CHARACTER = '�';
