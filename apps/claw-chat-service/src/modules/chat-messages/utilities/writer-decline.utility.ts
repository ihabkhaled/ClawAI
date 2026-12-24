import {
  WRITER_DECLINE_FOLDED_LETTERS,
  WRITER_DECLINE_FOLDED_PATTERN,
  WRITER_DECLINE_MARKDOWN_EDGE,
  WRITER_DECLINE_MATCHERS,
  WRITER_DECLINE_MAX_CHARS,
  WRITER_DECLINE_MAX_SENTENCES,
  WRITER_DECLINE_NO_SOUND,
  WRITER_DECLINE_SENTENCE_END,
} from '../constants/writer-decline.constants';

function normalised(text: string): string {
  return text
    .normalize('NFKC')
    .replaceAll(WRITER_DECLINE_NO_SOUND, '')
    .replaceAll(
      WRITER_DECLINE_FOLDED_PATTERN,
      (letter) => WRITER_DECLINE_FOLDED_LETTERS.get(letter) ?? letter,
    )
    .replaceAll(WRITER_DECLINE_MARKDOWN_EDGE, '')
    .replaceAll(/\s+/gu, ' ')
    .toLowerCase();
}

/**
 * Whether a writer model's answer is a refusal ("I'm sorry, I can't help with that request.") and
 * not file content: short, and it opens with a refusal to help or to do what was asked, in any of
 * the 13 interface languages and in spoken Arabic. A letter of apology opens with a salutation or
 * says what was done wrong, so it is content. Text the user asked for in so many words is content too.
 */
export function isWriterDecline(answer: string, request: string): boolean {
  const text = normalised(answer);
  if (text === '' || text.length > WRITER_DECLINE_MAX_CHARS) {
    return false;
  }
  const sentences = text.split(WRITER_DECLINE_SENTENCE_END).filter((part) => part.trim() !== '');
  const isContent =
    sentences.length > WRITER_DECLINE_MAX_SENTENCES || normalised(request).includes(text);
  return !isContent && WRITER_DECLINE_MATCHERS.some((pattern) => pattern.test(text));
}
