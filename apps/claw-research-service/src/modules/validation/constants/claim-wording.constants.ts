/** A sentence that asks is not a claim and supports nothing. */
export const CLAIM_QUESTION_END_PATTERN = /[?\uFF1F\u061F]["')\]\u00BB\u201D]*$/u;

/** Markdown an extracted page carries. Each class is bounded, so every scan is linear. */
export const MARKDOWN_IMAGE_PATTERN = /!\[[^\]\n]{0,300}\]\([^)\n]{0,2048}\)/gu;
/** A footnote link, `[\[9\]](url)`: its label has brackets of its own and is no word of the text. */
export const MARKDOWN_FOOTNOTE_PATTERN = /\[\\\[[^\]\n]{0,60}\]\]\([^)\n]{0,2048}\)/gu;
export const MARKDOWN_LINK_PATTERN = /\[([^\]\n]{0,300})\]\([^)\n]{0,2048}\)/gu;
export const MARKDOWN_EMPHASIS_PATTERN = /\*\*|__/gu;
export const MARKDOWN_LINE_PREFIX_PATTERN = /^[>#*\s-]{1,12}/gmu;

/**
 * Words that deny a statement or call it a myth. A figure repeated by sentences
 * worded like this does not verify the statement: the sources may be quoting it
 * to reject it. Written as they look after `normaliseText`.
 */
export const CLAIM_REFUTATION_WORDS: ReadonlySet<string> = new Set([
  'myth',
  'myths',
  'false',
  'untrue',
  'debunk',
  'debunked',
  'debunks',
  'misconception',
  'misconceptions',
  'hoax',
  'rumor',
  'rumour',
  'incorrect',
  'mythe',
  'faux',
  'infox',
  'mito',
  'falso',
  'falsa',
  'bulo',
  'boato',
  'mythos',
  'falsch',
  'irrtum',
  'gerücht',
  'bufala',
  'миф',
  'неправда',
  'ложь',
  'фейк',
  'خرافه',
  'خرافة',
  'شائعه',
  'شائعة',
  'اشاعه',
  'اشاعة',
  'كاذب',
  'مزاعم',
]);
export const CLAIM_REFUTATION_PHRASES: readonly string[] = [
  'not true',
  'no evidence',
  'idée reçue',
  'pas vrai',
  'no es cierto',
  'não é verdade',
  'nicht wahr',
  'non è vero',
  'غير صحيح',
  'لا صحه',
  'لا صحة',
  '谣言',
  '误区',
  'デマ',
];

/**
 * A figure given as a bound ("less than 10 hours") is not a measurement another
 * figure can disagree with. Written as they look after `normaliseText`.
 */
export const CLAIM_BOUND_PHRASES: readonly string[] = [
  'less than',
  'more than',
  'fewer than',
  'at least',
  'at most',
  'up to',
  'moins de',
  'plus de',
  'au moins',
  'menos de',
  'más de',
  'mais de',
  'weniger als',
  'mehr als',
  'meno di',
  'più di',
  'اقل من',
  'اكثر من',
  'ما لا يقل',
  'менее',
  'более',
];

/** A Latin word long enough that a final "s" is a plural: "brains" matches "brain". */
export const CLAIM_PLURAL_PATTERN = /^[a-z]{4,}s$/u;

/** Function words that make unrelated sentences look alike (beyond the English filler list). */
export const CLAIM_FUNCTION_WORDS: ReadonlySet<string> = new Set([
  // fr
  'les',
  'des',
  'une',
  'que',
  'qui',
  'dans',
  'pour',
  'sur',
  'par',
  'avec',
  'est',
  'sont',
  'elle',
  'ils',
  'ses',
  'son',
  'pas',
  'plus',
  'mais',
  'aux',
  'ces',
  'cette',
  'leur',
  'selon',
  'alors',
  // es / pt / it
  'los',
  'las',
  'del',
  'por',
  'para',
  'con',
  'una',
  'uno',
  'como',
  'más',
  'pero',
  'sus',
  'este',
  'esta',
  'son',
  'fue',
  'não',
  'uma',
  'dos',
  'das',
  'com',
  'mais',
  'che',
  'gli',
  'della',
  'delle',
  // de
  'der',
  'die',
  'das',
  'und',
  'ist',
  'ein',
  'eine',
  'von',
  'mit',
  'für',
  'auf',
  'nicht',
  'sich',
  'den',
  'dem',
  'auch',
  'laut',
  // ar (after normalisation)
  'التي',
  'الذي',
  'على',
  'الى',
  'إلى',
  'عن',
  'هذا',
  'هذه',
  'بين',
  'بعد',
  'قبل',
  'حيث',
  'كان',
  'كما',
  'وقد',
]);
