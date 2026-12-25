import { generationRequestText } from '@claw/shared-utilities';
import { trimEdgeCharacters } from '../../../common/utilities/edge-trim.utility';
import {
  FILE_INTENT_CODE_EXTENSION,
  FILE_INTENT_CREATE_VERBS,
  FILE_INTENT_DELIVERY_VERBS,
  FILE_INTENT_EXTENSION,
  FILE_INTENT_FOR_ME,
  FILE_INTENT_LATE_NEGATIONS,
  FILE_INTENT_LEADING_FORMAT_WORDS,
  FILE_INTENT_LEADING_NAMED_FILE,
  FILE_INTENT_NEGATION_WINDOW,
  FILE_INTENT_NEGATIONS,
  FILE_INTENT_PHRASES,
  FILE_INTENT_QUESTION,
  FILE_INTENT_SOFT_WORDS,
  FILE_INTENT_STRONG_WORDS,
  FILE_INTENT_WORD_EDGE_PUNCTUATION,
} from '../constants/file-intent.constants';
import { FILE_EXTRA_VERBS } from '../constants/file-format-aliases.constants';
import type { FileIntentResult } from '../types/file-intent.types';
import { describesItsContent, isOrdinaryChat } from './file-keyword-guard.utility';
import { isFileMentionOnly } from './file-mention.utility';
import { asksAboutAFile, asksForInterfacePiece } from './file-not-asked.utility';
import { containsAny, findFormatMentions, hasTargetMarker } from './file-text.utility';
import { normalizeFileText } from './file-normalize.utility';

/**
 * Does this message ask for a FILE, or for text in the chat?
 *
 * A file request needs one of:
 * - an explicit phrase ("save as", "export to", "as a file");
 * - a literal extension (".pdf", "notes.md");
 * - a strong artifact word (pdf, docx, xlsx, slides, file...) with a create
 *   or delivery verb;
 * - an unambiguous format acronym as the very first word ("pdf: a guide to
 *   sleep", "xlsx budget tracker") — a terse, verb-less shorthand real users
 *   type. Only office/data acronyms qualify: "html: how do I center a div"
 *   or "zip codes in cairo" are questions, not files;
 * - a soft format word (markdown, docs, report...) with a delivery verb.
 * A format word inside a negation ("not in markdown") never counts.
 */
export function detectFileIntent(message: string): FileIntentResult {
  // Same request filter as image detection: a negated clause ("do not
  // generate a document"), a pasted document's body and a "save this as
  // context" command are never a file request (rules/57, ADR-127).
  const lower = generationRequestText(message).toLowerCase();
  const text = normalizeFileText(lower);
  if (lower.length === 0 || isFileMentionOnly(text) || isCancelledAfterwards(text)) {
    return { isFileRequest: false, reason: 'none' };
  }
  const found = readKeywords(lower, text);
  // The word lists see a verb and a format; the word classes see that both belong to a script.
  const vetoed =
    found.isFileRequest &&
    !FILE_INTENT_CODE_EXTENSION.test(lower) &&
    (isOrdinaryChat(text) || asksForInterfacePiece(text) || asksAboutAFile(text));
  return vetoed ? { isFileRequest: false, reason: 'none' } : found;
}

/** "PDF istemiyorum, buraya yaz": the only format named is the one refused. */
function isCancelledAfterwards(text: string): boolean {
  return (
    containsAny(text, FILE_INTENT_LATE_NEGATIONS) &&
    new Set(findFormatMentions(text).map((mention) => mention.format)).size <= 1
  );
}

function readKeywords(lower: string, text: string): FileIntentResult {
  const words = tokenize(lower);
  const negated = negatedIndexes(words);
  const indexesOf = (list: readonly string[]): number[] =>
    words.flatMap((word, index) =>
      !negated.has(index) && list.includes(stripPunctuation(word)) ? [index] : [],
    );

  const phrase = FILE_INTENT_PHRASES.some((p) => lower.includes(p));
  const extension = FILE_INTENT_EXTENSION.test(lower);
  const strongAt = indexesOf(FILE_INTENT_STRONG_WORDS);
  const soft = indexesOf(FILE_INTENT_SOFT_WORDS).length > 0;
  const deliverAt = indexesOf(FILE_INTENT_DELIVERY_VERBS);
  const verbAt = [
    ...indexesOf(FILE_INTENT_CREATE_VERBS),
    ...indexesOf(FILE_EXTRA_VERBS),
    ...deliverAt,
  ];
  // "zip" is both a format and a verb; one token cannot be both halves of the
  // pair, or "zip codes in cairo" is a file request.
  const strong = strongAt.length > 0;
  const strongWithVerb = strongAt.some((s) => verbAt.some((v) => v !== s));
  const deliver = deliverAt.length > 0;
  const leadingWord = words.at(0);
  const leadingStrong =
    leadingWord !== undefined &&
    !negated.has(0) &&
    ((FILE_INTENT_LEADING_FORMAT_WORDS.includes(stripPunctuation(leadingWord)) &&
      describesItsContent(text)) ||
      opensWithNamedFile(words));

  if (FILE_INTENT_QUESTION.test(lower) && !FILE_INTENT_FOR_ME.test(lower)) {
    return { isFileRequest: false, reason: 'none' };
  }
  if (phrase) return { isFileRequest: true, reason: 'phrase' };
  if (extension) return { isFileRequest: true, reason: 'extension' };
  if (strong && strongWithVerb) return { isFileRequest: true, reason: 'strong_word_with_verb' };
  if (leadingStrong) return { isFileRequest: true, reason: 'leading_strong_word' };
  if (soft && deliver) return { isFileRequest: true, reason: 'soft_word_with_delivery_verb' };
  return asksByNativeName(text, verbAt.length > 0)
    ? { isFileRequest: true, reason: 'format_alias' }
    : { isFileRequest: false, reason: 'none' };
}

/**
 * A format named in another language ("حولها لوورد", "eine Exceltabelle"), with a verb or a target
 * marker. English names are left to the lists above. A negated message never counts.
 */
function asksByNativeName(text: string, hasVerb: boolean): boolean {
  if (containsAny(text, FILE_INTENT_NEGATIONS)) return false;
  const verb = hasVerb || containsAny(text, FILE_EXTRA_VERBS);
  return findFormatMentions(text).some(
    (mention) => mention.native && !mention.soft && (verb || hasTargetMarker(text, mention)),
  );
}

/**
 * Splits a message into words with `Intl.Segmenter`, not the old
 * `[a-z0-9'.-]` regex, which matched only Latin/ASCII characters and
 * silently dropped every Arabic, Chinese, Hindi, Japanese, Russian or Thai
 * word. A message could carry the literal format name ("pdf" in "اعمل لي
 * ملف PDF") while its own-language verb ("اعمل") never reached `has()` below
 * — the message needed an English verb to route to file generation, and
 * never had one (F6, 2026-09-24).
 *
 * `Intl.Segmenter`'s dictionary-based word breaking is needed for Chinese,
 * Japanese and Thai, which write with no spaces between words at all. It
 * also splits a hyphenated word ("fais-moi", "one-pager") into two tokens,
 * so adjacent word segments joined only by a bare hyphen are re-merged into
 * one token below, matching the old tokenizer's behaviour for those.
 */
function tokenize(lower: string): string[] {
  const segments = [...new Intl.Segmenter(undefined, { granularity: 'word' }).segment(lower)];
  const words: string[] = [];
  let i = 0;
  while (i < segments.length) {
    const current = segments.at(i);
    if (current === undefined) break;
    if (!current.isWordLike) {
      i += 1;
      continue;
    }
    let token = current.segment;
    let next = i + 1;
    for (;;) {
      const hyphen = segments.at(next);
      const after = segments.at(next + 1);
      if (hyphen === undefined || after === undefined) break;
      if (hyphen.segment !== '-' || !after.isWordLike) break;
      token += `-${after.segment}`;
      next += 2;
    }
    words.push(token);
    i = next;
  }
  return words;
}

/** "json file with…", "markdown file of…": a named file and what goes in it. */
function opensWithNamedFile(words: readonly string[]): boolean {
  const [format, file, content] = words.map(stripPunctuation);
  const { formats, files, contentWords } = FILE_INTENT_LEADING_NAMED_FILE;
  return (
    format !== undefined &&
    file !== undefined &&
    content !== undefined &&
    formats.includes(format) &&
    files.includes(file) &&
    contentWords.includes(content)
  );
}

/** Indexes of words within the window after a negation. */
function negatedIndexes(words: readonly string[]): Set<number> {
  const out = new Set<number>();
  for (const [index, word] of words.entries()) {
    if (FILE_INTENT_NEGATIONS.includes(stripPunctuation(word))) {
      for (let k = 1; k <= FILE_INTENT_NEGATION_WINDOW; k += 1) {
        out.add(index + k);
      }
    }
  }
  return out;
}

function isWordEdgePunctuation(character: string): boolean {
  return FILE_INTENT_WORD_EDGE_PUNCTUATION.includes(character);
}

/**
 * The word without leading or trailing `.`, `'` and `-`. Read in from both ends
 * once, where `/^[.'-]+|[.'-]+$/gu` was quadratic on a long interior run
 * (3.0 s at 100,000 characters, measured 2026-11-29).
 */
function stripPunctuation(word: string): string {
  return trimEdgeCharacters(word, isWordEdgePunctuation);
}
