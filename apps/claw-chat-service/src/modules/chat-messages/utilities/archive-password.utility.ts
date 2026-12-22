import {
  ARCHIVE_CANDIDATE_MAX_CHARS,
  ARCHIVE_PASSWORD_REDACTION,
  ARCHIVE_SECRET_PREFIX,
} from '../constants/archive-turn.constants';
import {
  ARCHIVE_ARTICLE_END_PATTERN,
  ARCHIVE_CLAUSE_END_PATTERN,
  ARCHIVE_CLAUSE_JOINERS,
  ARCHIVE_CLOSING_WORDS,
  ARCHIVE_CODE_CALL_PATTERN,
  ARCHIVE_CODE_NAME_PATTERN,
  ARCHIVE_COMPOUND_PATTERN,
  ARCHIVE_DIGITS_PATTERN,
  ARCHIVE_FILE_NAME_PATTERN,
  ARCHIVE_FORMAT_WORD_PATTERN,
  ARCHIVE_GIVING_END_PATTERN,
  ARCHIVE_GIVING_WORDS,
  ARCHIVE_LINK_ARTICLES,
  ARCHIVE_LINK_OR_MAIL_PATTERN,
  ARCHIVE_LIST_PATTERN,
  ARCHIVE_MIXED_SYMBOL_PATTERN,
  ARCHIVE_NO_PASSWORD_READING,
  ARCHIVE_NOT_PASSWORD_PATTERNS,
  ARCHIVE_PASSWORD_CONNECTOR_PATTERN,
  ARCHIVE_PASSWORD_COPULAS,
  ARCHIVE_PASSWORD_FILLERS,
  ARCHIVE_PASSWORD_LABEL_PATTERNS,
  ARCHIVE_PASSWORD_MIN_CHARS,
  ARCHIVE_PASSWORD_STOPWORDS,
  ARCHIVE_PASSWORD_WINDOW_CHARS,
  ARCHIVE_PHRASE_MAX_WORDS,
  ARCHIVE_QUESTION_CHAR_PATTERN,
  ARCHIVE_QUESTION_PATTERN,
  ARCHIVE_QUOTED_PATTERNS,
  ARCHIVE_REPLY_LEADINS,
  ARCHIVE_REPLY_STOPWORDS,
  ARCHIVE_REPLY_TAILS,
  ARCHIVE_REPLY_TALK,
  ARCHIVE_SECRET_MARK_PATTERN,
  ARCHIVE_SENTENCE_TAIL_PATTERN,
  ARCHIVE_SHORT_LABEL_PATTERN,
  ARCHIVE_TOKEN_LABEL_PATTERN,
  ARCHIVE_TOKEN_PATTERN,
  ARCHIVE_UNSPACED_SCRIPT_PATTERN,
  ARCHIVE_VALUE_AFTER_COLON_PATTERN,
  ARCHIVE_VALUE_LINKS,
  ARCHIVE_WHOLE_QUOTED_PATTERN,
  ARCHIVE_WORD_CHAR_PATTERN,
  ARCHIVE_WORD_PATTERN,
  ARCHIVE_WORDS_AFTER_LABEL,
  ARCHIVE_WRAPPER_END_CHAR_PATTERN,
  ARCHIVE_WRAPPER_START_PATTERN,
} from '../constants/archive-password.constants';
import {
  ARCHIVE_EXTRACT_PATTERNS,
  ARCHIVE_REPACK_PATTERNS,
} from '../constants/archive-planner.constants';
import type { LabelPlace, PasswordReading, PasswordValues } from '../types/archive-password.types';

/**
 * Reads a password out of what the user typed (ADR-312). A word is a password only where the user
 * handed it over: next to a password label, or as the reply to our password question. No word is
 * taken for its shape alone. The same reading masks passwords before any text reaches a model.
 */

export function hasPasswordLabel(text: string): boolean {
  return ARCHIVE_PASSWORD_LABEL_PATTERNS.some((pattern) => text.search(pattern) !== -1);
}

/** Everything the message says about a password; `answersQuestion` when we had just asked for one. */
export function readPasswords(text: string, answersQuestion = false): PasswordReading {
  const reply = answersQuestion ? readReply(text) : ARCHIVE_NO_PASSWORD_READING;
  const labelled = readLabelled(text, answersQuestion);
  const tried = answersQuestion || hasPasswordLabel(text) ? mixedWords(text, answersQuestion) : [];
  const readings = [reply, ...labelled];
  const clear = unique(readings.flatMap((reading) => reading.clear));
  return {
    clear,
    hidden: unique([...clear, ...readings.flatMap((reading) => reading.hidden), ...tried]),
    // A reply to our question is confirmed; anything else follows the thread only by its shape.
    kept: unique([
      ...reply.hidden,
      ...[...labelled.flatMap((reading) => reading.hidden), ...tried].filter(isShaped),
    ]),
  };
}

export function findPasswordCandidates(text: string): string[] {
  return readPasswords(text).hidden;
}

export function findClearPasswords(text: string): string[] {
  return readPasswords(text).clear;
}

/** The message read as the reply to our password question. */
export function wholeMessageCandidate(text: string): string[] {
  return unique(readReply(text).hidden);
}

/** `SECRET_n` in place of each candidate (n is its position in `candidates`). */
export function maskPasswords(text: string, candidates: readonly string[]): string {
  return replaceAll(text, candidates, (index) => `${ARCHIVE_SECRET_PREFIX}${String(index + 1)}`);
}

/** The text as it may leave this turn: every password it hands over replaced. */
export function redactArchivePasswords(text: string, answersQuestion = false): string {
  return redactCandidates(text, readPasswords(text, answersQuestion).hidden);
}

export function redactCandidates(text: string, candidates: readonly string[]): string {
  return replaceAll(text, candidates, () => ARCHIVE_PASSWORD_REDACTION);
}

// One pass over the text, so a large paste with many values costs no more than one with few.
function replaceAll(
  text: string,
  candidates: readonly string[],
  replacement: (index: number) => string,
): string {
  const values = new Map(candidates.map((candidate, index) => [candidate, replacement(index)]));
  // Longest first, so a candidate that contains another is replaced whole.
  const lengths = [...new Set(candidates.map((candidate) => candidate.length))]
    .filter((length) => length > 0)
    .sort((a, b) => b - a);
  let result = '';
  let copied = 0;
  let at = 0;
  while (at < text.length) {
    const found = isWordEdge(text.charAt(at - 1))
      ? wholeValueAt(text, at, values, lengths)
      : undefined;
    if (found === undefined) {
      at += 1;
      continue;
    }
    result += `${text.slice(copied, at)}${values.get(found) ?? ''}`;
    at += found.length;
    copied = at;
  }
  return result + text.slice(copied);
}

/** The value standing here on its own, never one inside a longer word. */
function wholeValueAt(
  text: string,
  at: number,
  values: ReadonlyMap<string, string>,
  lengths: readonly number[],
): string | undefined {
  for (const length of lengths) {
    const found = text.slice(at, at + length);
    if (values.has(found) && isWordEdge(text.charAt(at + length))) {
      return found;
    }
  }
  return undefined;
}

function isWordEdge(neighbour: string): boolean {
  return (
    !ARCHIVE_WORD_CHAR_PATTERN.test(neighbour) || ARCHIVE_UNSPACED_SCRIPT_PATTERN.test(neighbour)
  );
}

// Every word that mixes letters and digits with a password symbol: tried on the source, never set as new.
function mixedWords(text: string, answersQuestion: boolean): string[] {
  const replying = answersQuestion && !ARCHIVE_QUESTION_PATTERN.test(text);
  return (
    [...text.matchAll(ARCHIVE_TOKEN_PATTERN)]
      // Nothing longer can be tried, and trimming a huge word is quadratic.
      .filter(([token]) => token.length <= ARCHIVE_PASSWORD_WINDOW_CHARS)
      .map(([token]) =>
        trimTail(
          clean(token).replace(ARCHIVE_TOKEN_LABEL_PATTERN, ''),
          ARCHIVE_QUESTION_CHAR_PATTERN,
        ),
      )
      .filter(
        (word) =>
          /\p{L}/u.test(word) &&
          /\d/u.test(word) &&
          (replying || ARCHIVE_MIXED_SYMBOL_PATTERN.test(word)) &&
          !isNeverAPassword(word),
      )
  );
}

function isNeverAPassword(word: string): boolean {
  return (
    ARCHIVE_NOT_PASSWORD_PATTERNS.some((pattern) => pattern.test(word)) ||
    ARCHIVE_FILE_NAME_PATTERN.test(word) ||
    ARCHIVE_LINK_OR_MAIL_PATTERN.test(word) ||
    ARCHIVE_FORMAT_WORD_PATTERN.test(word) ||
    ARCHIVE_CODE_CALL_PATTERN.test(word) ||
    isMemberAccess(word)
  );
}

// Worth hiding wherever it appears: a plain dictionary word is not.
function isShaped(value: string): boolean {
  return looksLikePassword(value) || (/\s/u.test(value) && ARCHIVE_SECRET_MARK_PATTERN.test(value));
}

function readLabelled(text: string, answersQuestion: boolean): PasswordValues[] {
  const besideArchive = ARCHIVE_WORD_PATTERN.test(text);
  const labelled = ARCHIVE_PASSWORD_LABEL_PATTERNS.flatMap((pattern) => [...text.matchAll(pattern)])
    .sort((a, b) => a.index - b.index)
    .flatMap((match) => {
      const end = match.index + match[0].length;
      const before = text.slice(
        Math.max(0, match.index - ARCHIVE_PASSWORD_WINDOW_CHARS),
        match.index,
      );
      const rest = text.slice(end, end + ARCHIVE_PASSWORD_WINDOW_CHARS);
      const after = readAfterLabel(rest, {
        giving: isGiving(before),
        answersQuestion,
        // A value may end a message that talks about an archive, and only then.
        mayEndMessage: besideArchive && end + ARCHIVE_PASSWORD_WINDOW_CHARS >= text.length,
      });
      const colon = after.hidden.length > 0 ? ARCHIVE_NO_PASSWORD_READING : shapedAfterColon(rest);
      return [readBeforeLabel(before), after, colon];
    });
  return besideArchive ? [...labelled, ...readShortLabelled(text)] : labelled;
}

function readShortLabelled(text: string): PasswordValues[] {
  return [...text.matchAll(ARCHIVE_SHORT_LABEL_PATTERN)].map((match) => shapedWord(match[1] ?? ''));
}

function readAfterLabel(rest: string, place: LabelPlace): PasswordValues {
  if (ARCHIVE_COMPOUND_PATTERN.test(rest)) {
    return ARCHIVE_NO_PASSWORD_READING;
  }
  const listed = ARCHIVE_LIST_PATTERN.test(rest);
  const { tail, assigned } = skipLeadIn(rest);
  const quoted = quotedAtStart(tail, place.giving || assigned);
  if (quoted !== null) {
    return certain([quoted]);
  }
  const clause = readClause(tail.split('\n')[0] ?? '');
  const first = clause.words[0] ?? '';
  const value = clean(first);
  if (first === '' || isNotAValue(first, value)) {
    return ARCHIVE_NO_PASSWORD_READING;
  }
  if (looksLikePassword(value)) {
    return certain([value, first]);
  }
  if (clause.words.length === 1) {
    const after = tail.slice(tail.indexOf(first) + first.length);
    const accepted = clause.closed && acceptsPlainWord(value, after, assigned, listed, place);
    return accepted ? certain([value, first]) : ARCHIVE_NO_PASSWORD_READING;
  }
  return listed && !assigned ? ARCHIVE_NO_PASSWORD_READING : unsurePhrase(clause, assigned);
}

// "add the password column" names a thing: a plain word is taken only where it was handed over.
function acceptsPlainWord(
  value: string,
  after: string,
  assigned: boolean,
  listed: boolean,
  { giving, answersQuestion, mayEndMessage }: LabelPlace,
): boolean {
  if (assigned || answersQuestion) {
    return true;
  }
  const endsIt =
    mayEndMessage &&
    after.split(/[^\p{L}\p{N}]+/u).every((word) => word === '' || ARCHIVE_CLOSING_WORDS.has(word));
  return giving && !listed && (endsIt || ARCHIVE_DIGITS_PATTERN.test(value));
}

function isNotAValue(written: string, value: string): boolean {
  return (
    ARCHIVE_PASSWORD_STOPWORDS.has(value.toLowerCase()) ||
    ARCHIVE_CODE_CALL_PATTERN.test(written) ||
    isMemberAccess(written)
  );
}

function isMemberAccess(written: string): boolean {
  const parts = written.split('.');
  return parts.length > 1 && parts.every((part) => ARCHIVE_CODE_NAME_PATTERN.test(part));
}

// "Summer 2024!" without quotes: too unsure to set, still tried and hidden whole.
function unsurePhrase(
  { words, phrase, closed }: ReturnType<typeof readClause>,
  assigned: boolean,
): PasswordValues {
  const isSecret =
    closed &&
    (assigned || words.length < ARCHIVE_PHRASE_MAX_WORDS) &&
    ARCHIVE_SECRET_MARK_PATTERN.test(words.at(-1) ?? '') &&
    !isRequest(phrase);
  return isSecret ? { clear: [], hidden: [clean(phrase), phrase] } : ARCHIVE_NO_PASSWORD_READING;
}

/** Steps over "for the file", "is", ":" to where the value would start. */
function skipLeadIn(rest: string): { tail: string; assigned: boolean } {
  let tail = rest;
  let assigned = false;
  for (let step = 0; step < ARCHIVE_WORDS_AFTER_LABEL; step += 1) {
    tail = tail.replace(/^[\s,，]+/u, '');
    const connector = ARCHIVE_PASSWORD_CONNECTOR_PATTERN.exec(tail)?.[0];
    if (connector !== undefined) {
      tail = tail.slice(connector.length);
      assigned = true;
      continue;
    }
    const word = /^[^\s，。、：:=]+/u.exec(tail)?.[0] ?? '';
    const bare = word.toLowerCase().replace(/,+$/u, '');
    const isCopula = ARCHIVE_PASSWORD_COPULAS.has(bare);
    if (!isCopula && !ARCHIVE_PASSWORD_FILLERS.has(bare) && !ARCHIVE_FILE_NAME_PATTERN.test(bare)) {
      break;
    }
    assigned = assigned || isCopula;
    tail = tail.slice(word.length);
  }
  return { tail, assigned };
}

/** A quoted value may hold spaces; a bracketed one is taken only when it can be nothing else. */
function quotedAtStart(tail: string, handedOver: boolean): string | null {
  const match = ARCHIVE_QUOTED_PATTERNS.map((pattern) => [...tail.matchAll(pattern)][0]).find(
    (found) => found?.index === 0,
  );
  const value = match?.[1];
  if (value === undefined || ARCHIVE_FILE_NAME_PATTERN.test(value)) {
    return null;
  }
  const bracketed = /^[(（]/u.test(tail);
  // "password (optional)" and "password (the usual)" are remarks, not values.
  const isRemark =
    ARCHIVE_PASSWORD_STOPWORDS.has(value.toLowerCase()) ||
    (!handedOver && !looksLikePassword(value));
  return bracketed && isRemark ? null : value;
}

/** The words of the value, up to punctuation, a joining word or the line's end. */
function readClause(line: string): { words: string[]; phrase: string; closed: boolean } {
  const found = [...line.matchAll(/\S+/gu)];
  const words: string[] = [];
  let end = 0;
  let closed = true;
  for (const match of found) {
    const word = match[0];
    if (words.length > 0 && ARCHIVE_CLAUSE_JOINERS.has(clean(word).toLowerCase())) {
      break;
    }
    if (words.length === ARCHIVE_PHRASE_MAX_WORDS) {
      closed = false;
      break;
    }
    words.push(word);
    end = match.index + word.length;
    if (ARCHIVE_CLAUSE_END_PATTERN.test(word)) {
      break;
    }
  }
  const start = found[0]?.index ?? 0;
  return { words, phrase: line.slice(start, end), closed };
}

/** Is this where a user hands a password over, and not a thing named after one? */
function isGiving(before: string): boolean {
  const lead = before.replace(ARCHIVE_ARTICLE_END_PATTERN, '').trimEnd();
  const lastWord = lead.split(/\s+/u).at(-1)?.toLowerCase() ?? '';
  return ARCHIVE_GIVING_END_PATTERN.test(lead) || ARCHIVE_GIVING_WORDS.has(lastWord);
}

function readBeforeLabel(before: string): PasswordValues {
  const words = before.trim().split(/\s+/u);
  if (ARCHIVE_LINK_ARTICLES.has(words.at(-1)?.toLowerCase() ?? '')) {
    words.pop();
  }
  const isLinked = ARCHIVE_VALUE_LINKS.has(words.pop()?.toLowerCase() ?? '');
  const written = clean(isLinked ? (words.pop() ?? '') : '');
  return looksLikePassword(written) ? certain([written]) : ARCHIVE_NO_PASSWORD_READING;
}

function shapedAfterColon(rest: string): PasswordValues {
  return shapedWord(ARCHIVE_VALUE_AFTER_COLON_PATTERN.exec(rest)?.[1] ?? '');
}

function shapedWord(written: string): PasswordValues {
  return looksLikePassword(clean(written))
    ? certain([clean(written), written])
    : ARCHIVE_NO_PASSWORD_READING;
}

function readReply(text: string): PasswordValues {
  const reply = text.trim();
  if (reply === '' || reply.length > ARCHIVE_PASSWORD_WINDOW_CHARS) {
    return ARCHIVE_NO_PASSWORD_READING;
  }
  const sole = soleSecret(reply);
  if (sole !== null) {
    return certain([clean(sole), sole]);
  }
  if (isReadByLabel(reply)) {
    return ARCHIVE_NO_PASSWORD_READING;
  }
  const quoted = ARCHIVE_WHOLE_QUOTED_PATTERN.exec(reply)?.[1];
  if (quoted !== undefined) {
    return certain([quoted]);
  }
  // "it is X please": only these may be stepped over before a plain word.
  const found = withoutTalk(reply, ARCHIVE_REPLY_LEADINS, ARCHIVE_REPLY_TAILS);
  const first = found[0]?.[0] ?? '';
  const last = found.at(-1);
  if (last === undefined) {
    return ARCHIVE_NO_PASSWORD_READING;
  }
  if (found.length === 1) {
    return isTalk(first) ? ARCHIVE_NO_PASSWORD_READING : certain([clean(first), first]);
  }
  // "MyS3cret!, try again": the password, then what to do with it.
  if (/[,;،]$/u.test(first) && looksLikePassword(clean(first))) {
    return certain([clean(first), first]);
  }
  const phrase = reply.slice(found[0]?.index ?? 0, last.index + last[0].length);
  const isSecret =
    found.length <= ARCHIVE_PHRASE_MAX_WORDS &&
    ARCHIVE_SECRET_MARK_PATTERN.test(phrase) &&
    !phrase.endsWith('?') &&
    !isRequest(phrase) &&
    !ARCHIVE_REPLY_STOPWORDS.has(clean(first).toLowerCase());
  return isSecret ? certain([clean(phrase), phrase]) : ARCHIVE_NO_PASSWORD_READING;
}

/** The one password-shaped word left once the talk around it is taken off. */
function soleSecret(reply: string): string | null {
  const found = withoutTalk(reply, ARCHIVE_REPLY_TALK);
  const word = found[0]?.[0] ?? '';
  const isSole = found.length === 1 && !hasPasswordLabel(word) && looksLikePassword(clean(word));
  return isSole ? word : null;
}

/** A label in the reply means the label reads it, unless the word itself is all there is. */
function isReadByLabel(reply: string): boolean {
  // "password" alone can be the password.
  const saysMore = (): boolean =>
    /\s/u.test(reply) || readLabelled(reply, true).some((reading) => reading.hidden.length > 0);
  return hasPasswordLabel(reply) && saysMore();
}

function withoutTalk(
  reply: string,
  ...talk: ReadonlyArray<ReadonlySet<string>>
): RegExpExecArray[] {
  const found = [...reply.matchAll(/\S+/gu)];
  const [leading, trailing = leading] = talk;
  const bare = (match: RegExpExecArray | undefined): string =>
    clean(match?.[0] ?? '').toLowerCase();
  while (leading?.has(bare(found[0]))) {
    found.shift();
  }
  while (trailing?.has(bare(found.at(-1)))) {
    found.pop();
  }
  return found;
}

/** A single word that answers nothing: a format, "thanks", "why?". */
function isTalk(word: string): boolean {
  return (
    ARCHIVE_FORMAT_WORD_PATTERN.test(word) ||
    ARCHIVE_REPLY_STOPWORDS.has(clean(word).toLowerCase()) ||
    (/[?？]$/u.test(word) && !looksLikePassword(clean(word)))
  );
}

function isRequest(text: string): boolean {
  return [ARCHIVE_WORD_PATTERN, ...ARCHIVE_EXTRACT_PATTERNS, ...ARCHIVE_REPACK_PATTERNS].some(
    (pattern) => text.search(pattern) !== -1,
  );
}

function certain(values: string[]): PasswordValues {
  return { clear: values, hidden: values };
}

function clean(word: string): string {
  return trimTail(
    word.replace(ARCHIVE_WRAPPER_START_PATTERN, ''),
    ARCHIVE_WRAPPER_END_CHAR_PATTERN,
  ).replace(ARCHIVE_SENTENCE_TAIL_PATTERN, '');
}

// A loop, not an end-anchored "+" pattern: that one rescans a long run of marks once per position.
function trimTail(word: string, mark: RegExp): string {
  let end = word.length;
  while (end > 0 && mark.test(word.charAt(end - 1))) {
    end -= 1;
  }
  return word.slice(0, end);
}

function looksLikePassword(word: string): boolean {
  // "what is in report.7z?" asks about a file name, question mark and all.
  const name = trimTail(word, /[?!]/u);
  if (
    word.length < 4 ||
    ARCHIVE_NOT_PASSWORD_PATTERNS.some((pattern) => pattern.test(name)) ||
    ARCHIVE_FILE_NAME_PATTERN.test(name) ||
    ARCHIVE_LINK_OR_MAIL_PATTERN.test(name)
  ) {
    return false;
  }
  const hasLetter = /[a-z]/iu.test(word);
  const hasDigit = /\d/u.test(word);
  const hasSymbol =
    /[!@#$%^&*+=?~|\\]/u.test(word.slice(0, -1)) || /^[^a-z]*[@#$%^&*]/iu.test(word);
  return (hasSymbol && (hasLetter || hasDigit)) || (hasLetter && hasDigit && word.length >= 6);
}

function unique(candidates: readonly string[]): string[] {
  return [...new Set(candidates)].filter(
    (candidate) =>
      candidate.length >= ARCHIVE_PASSWORD_MIN_CHARS &&
      candidate.length <= ARCHIVE_CANDIDATE_MAX_CHARS,
  );
}
