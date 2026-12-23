import {
  FILE_CODE_EXTENSIONS,
  FILE_CODE_PHRASES,
  FILE_ENGLISH_NO,
  FILE_FOR_ME_PHRASES,
  FILE_IBERIAN_HINTS,
  FILE_NEGATION_PHRASES,
  FILE_NEVER_ASSUME_PHRASES,
  FILE_PASTE_MARKS,
  FILE_SENTENCE_END,
  FILE_VERB_FINAL_SCRIPT,
} from '../constants/file-mention.constants';
import {
  FILE_AS_WORD_SET,
  FILE_COMPLAINT_SET,
  FILE_CONVERTING_VERB_SET,
  FILE_GAP_WORD_SET,
  FILE_MAX_GAP_CHARS,
  FILE_MAX_GAP_WORDS,
  FILE_NAME_SET,
  FILE_QUESTION_SET,
  FILE_VERB_SET,
} from '../constants/file-mention-sets.constants';
import type { FileWordSpan } from '../types/file-understanding.types';
import { containsAny, findTerm } from './file-text.utility';
import { normalizeFileText } from './file-normalize.utility';

/** Every place one of `terms` stands in the text, in reading order. */
function spansOf(text: string, terms: Iterable<string>): FileWordSpan[] {
  const spans: FileWordSpan[] = [];
  for (const term of terms) {
    if (!text.includes(term)) continue;
    for (const start of findTerm(text, term)) spans.push({ term, start, end: start + term.length });
  }
  return spans.sort((left, right) => left.start - right.start || right.end - left.end);
}

/** The spans that share no character with `covers`. Both lists are in reading order: one pass. */
function outside(spans: readonly FileWordSpan[], covers: readonly FileWordSpan[]): FileWordSpan[] {
  let next = 0;
  let coveredTo = 0;
  return spans.filter((span) => {
    for (let cover = covers.at(next); cover !== undefined && cover.start < span.end;) {
      coveredTo = Math.max(coveredTo, cover.end);
      next += 1;
      cover = covers.at(next);
    }
    return span.start >= coveredTo;
  });
}

/** Only a few small words ("a", "to", "as") stand between the two positions. */
function isNextTo(text: string, end: number, start: number): boolean {
  if (start - end > FILE_MAX_GAP_CHARS) return false;
  const between = text.slice(end, start).split(/[\s"'(]+/u);
  const words = between.filter((word) => word.length > 0);
  return words.length <= FILE_MAX_GAP_WORDS && words.every((word) => FILE_GAP_WORD_SET.has(word));
}

/** "salva isso como pdf", "сохрани как pdf": the word is "as", not "how". */
function isAsWord(text: string, word: FileWordSpan, files: readonly FileWordSpan[]): boolean {
  if (!FILE_AS_WORD_SET.has(word.term)) return false;
  const file = files.find((candidate) => candidate.start >= word.end);
  return file !== undefined && isNextTo(text, word.end, file.start);
}

/**
 * Whether a sentence with a question word still asks for a file:
 * - a verb and then the format before the question: "make a pdf on how to bake bread";
 * - a verb before the question and a format after it that the question is not about: "write a guide
 *   on how to bake bread as a pdf", but not "give me the steps to create a zip";
 * - a verb after the format in a verb-final language.
 */
function asksDespiteQuestion(
  text: string,
  question: FileWordSpan,
  verbs: readonly FileWordSpan[],
  files: readonly FileWordSpan[],
): boolean {
  const firstVerb = verbs[0]?.start ?? Number.POSITIVE_INFINITY;
  const before = files.filter((file) => file.start < question.start);
  if (before.some((file) => file.start > firstVerb)) return true;
  const after = files.find((file) => file.start >= question.end);
  const finals = verbs.filter((verb) => FILE_VERB_FINAL_SCRIPT.test(verb.term));
  const firstFile = before[0]?.start ?? Number.POSITIVE_INFINITY;
  if (finals.some((verb) => verb.start > firstFile && verb.start < question.start)) return true;
  if (after === undefined) return false;
  if (finals.some((verb) => verb.start > after.start)) return true;
  if (firstVerb > question.start || isNextTo(text, question.end, after.start)) return false;
  const between = verbs.filter((verb) => verb.start >= question.end && verb.end <= after.start);
  return !between.some(
    (verb) => FILE_CONVERTING_VERB_SET.has(verb.term) || isNextTo(text, verb.end, after.start),
  );
}

/** A request, a mention, or neither (null) for one sentence. */
function readSentence(text: string): 'REQUEST' | 'MENTION' | null {
  const files = spansOf(text, FILE_NAME_SET);
  if (files.length === 0) return null;
  const questions = spansOf(text, FILE_QUESTION_SET);
  const verbs = outside(spansOf(text, FILE_VERB_SET), questions);
  const question = questions.find((word) => !isAsWord(text, word, files));
  if (question === undefined) {
    return verbs.some((verb) => files.some((file) => file.start !== verb.start)) ? 'REQUEST' : null;
  }
  return containsAny(text, FILE_FOR_ME_PHRASES) || asksDespiteQuestion(text, question, verbs, files)
    ? 'REQUEST'
    : 'MENTION';
}

function isQuestionOnly(text: string): boolean {
  if (![...FILE_QUESTION_SET].some((phrase) => text.includes(phrase))) return false;
  const read = text.split(FILE_SENTENCE_END).map(readSentence);
  return read.includes('MENTION') && !read.includes('REQUEST');
}

/** "the pdf is broken" is a remark; with a verb and a file of its own the message asks for one. */
function isComplaintOnly(text: string): boolean {
  const complaints = spansOf(text, FILE_COMPLAINT_SET);
  if (complaints.length === 0) return false;
  const verbs = outside(spansOf(text, FILE_VERB_SET), complaints);
  return verbs.length === 0 || outside(spansOf(text, FILE_NAME_SET), complaints).length === 0;
}

/** A code extension next to "fix" or "error", unless a file was asked for before that word. */
function isCodeQuestion(text: string): boolean {
  if (!FILE_CODE_EXTENSIONS.some((extension) => text.includes(extension))) return false;
  const code = spansOf(text, FILE_CODE_PHRASES.map(normalizeFileText))[0];
  if (code === undefined) return false;
  const verb = spansOf(text, FILE_VERB_SET)[0]?.start ?? Number.POSITIVE_INFINITY;
  const names = FILE_CODE_EXTENSIONS.map((extension) => text.indexOf(extension));
  const files = [...names, ...spansOf(text, FILE_NAME_SET).map((file) => file.start)];
  return !files.some((start) => start > verb && start < code.start);
}

/**
 * A question about files, a complaint about one, or a coding question. Takes normalised text. A
 * question word alone proves nothing: "make a pdf on how to bake bread" asks for a file.
 */
export function isFileMentionOnly(text: string): boolean {
  return isComplaintOnly(text) || isCodeQuestion(text) || isQuestionOnly(text);
}

export function isNegatedFileRequest(text: string): boolean {
  return (
    containsAny(text, FILE_NEGATION_PHRASES) ||
    (containsAny(text, [FILE_ENGLISH_NO]) && !containsAny(text, FILE_IBERIAN_HINTS))
  );
}

export function isPasted(text: string): boolean {
  return FILE_PASTE_MARKS.some((mark) => text.includes(mark));
}

/** Something a keyword reading must leave to a model. */
export function isNeverAssumed(text: string): boolean {
  return containsAny(text, FILE_NEVER_ASSUME_PHRASES);
}
