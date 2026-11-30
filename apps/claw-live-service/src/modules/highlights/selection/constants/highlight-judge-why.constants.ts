/** An ASCII letter or digit beside an id makes it part of another word. One class, so linear. */
export const HIGHLIGHT_WHY_WORD_CHAR_PATTERN = /[a-z0-9]/iu;
/** What starts a clause that can be cut off a sentence, in the scripts the app writes. */
export const HIGHLIGHT_WHY_CLAUSE_SEPARATORS: readonly string[] = [
  ',',
  ';',
  ':',
  '(',
  ' - ',
  ' – ',
  ' — ',
  '،',
  '؛',
  '，',
  '、',
  '；',
];
/** A shorter head than this says nothing on its own. */
export const HIGHLIGHT_WHY_MIN_CLAUSE_CHARS = 20;
export const HIGHLIGHT_WHY_WIDE_STOP = '。';
