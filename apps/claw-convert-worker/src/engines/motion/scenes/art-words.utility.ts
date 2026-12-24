/** One keyword as a pattern, by the way its script writes words. */
export function wordPattern(word: string): string {
  if (/\p{Script=Arabic}/u.test(word)) {
    // و ف ب ل ك and the article are written onto the word; a whole word otherwise ("ماء" is not inside "سماء").
    return `(?<![\\p{L}])(?:[وفبلك])?(?:ال|لل)?${word}(?![\\p{L}])`;
  }
  if (/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}]/u.test(word)) {
    return word;
  }
  const open = word.endsWith('*');
  const stem = open ? word.slice(0, -1) : word;
  return `(?<![\\p{L}\\p{M}])${stem}${open ? '' : '(?:s|es|ы|а|у|и)?(?![\\p{L}\\p{M}])'}`;
}
