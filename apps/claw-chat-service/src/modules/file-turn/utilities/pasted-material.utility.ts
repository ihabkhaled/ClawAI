import { type FileFormat, resolveFileFormat } from '@claw/shared-types';

import { type ChatMessage, MessageRole } from '../../../generated/prisma';
import { FORMAT_TOKEN_PATTERN } from '../../chat-messages/constants/link-file.constants';
import { concernsFilePassword } from '../../chat-messages/utilities/password-purpose.utility';
import { PASTED_FENCE } from '../constants/file-turn.constants';
import {
  CONNECTING_WORDS,
  FILE_NOUNS,
  FILE_NOUNS_UNSPACED,
  INSTRUCTION_MAX_CHARS,
  LEADING_BLANK_LINES,
  MATERIAL_START,
  PASTE_BOUNDARY,
  PASTE_WORD,
  REQUEST_FRAME,
  REQUEST_VERBS,
  REQUEST_VERBS_UNSPACED,
  TARGET_WORDS,
  UNSPACED_REQUEST_MAX_CHARS,
} from '../constants/pasted-text.constants';
import { PasteCutStrength } from '../enums/paste-cut-strength.enum';
import type { PasteCut, PasteSentence, PasteWord } from '../types/pasted-text.types';
import { answerText } from './answer-text.utility';
import { spokenFormatOf } from './answer-words.utility';

/**
 * The material of a message exactly as it was pasted, without the sentence that asks for the file.
 * Only a sentence at the start or the end that is recognised as the request is left out; when none
 * is, everything stays: an extra line in a file can be seen, a missing one cannot. Empty when the
 * message is nothing but the request.
 */
export function pastedText(content: string, formats: readonly string[] = []): string {
  const fenced = soleFence(content);
  if (fenced !== null) {
    return fenced;
  }
  const text = content.replace(LEADING_BLANK_LINES, '').trimEnd();
  const wanted = new Set(formats.flatMap((name) => resolveFileFormat(name) ?? []));
  const cuts = [cutAtStart(text, wanted), cutAtEnd(text, wanted)]
    .filter((cut) => cut !== null)
    // The start wins between equals: a request is mostly written first.
    .sort((left, right) => right.strength - left.strength);
  return cuts[0]?.rest ?? text;
}

/**
 * "as yaml" under a paste of its own message: the newest earlier message that is plainly material, so
 * several lines or a long text. One that carries a file's password is left alone.
 */
export function earlierPaste(
  messages: readonly ChatMessage[],
  latest: ChatMessage,
  formats: readonly string[],
): string {
  return (
    messages
      .slice(0, Math.max(0, messages.lastIndexOf(latest)))
      .filter(({ role, content }) => role === MessageRole.USER && !concernsFilePassword(content))
      .map(({ content }) => pastedText(content, formats))
      .reverse()
      .find((text) => text.trim().includes('\n') || text.length > INSTRUCTION_MAX_CHARS) ?? ''
  );
}

/** The inside of the only fenced block, when no more than a line of talk stands on either side. */
function soleFence(content: string): string | null {
  const match = PASTED_FENCE.exec(content);
  const inside = match?.[1]?.trim() ?? '';
  if (match === null || inside === '') {
    return null;
  }
  const around = [content.slice(0, match.index), content.slice(match.index + match[0].length)];
  const isTalk = around.every((part) => {
    const said = part.trim();
    return !said.includes('\n') && !said.includes('```') && said.length <= INSTRUCTION_MAX_CHARS;
  });
  return isTalk ? inside : null;
}

function cutAtStart(text: string, wanted: ReadonlySet<FileFormat>): PasteCut | null {
  const line = text.split('\n', 1)[0] ?? '';
  let start = 0;
  for (const end of [...boundariesOf(line), line.length]) {
    const sentence = readSentence(line.slice(start, end), wanted);
    if (sentence.namesFile) {
      return cutLead(text, start, end, sentence);
    }
    if (sentence.words.some((word) => !word.isKnown)) {
      return null;
    }
    // "Hi, please." before the request itself.
    start = end;
  }
  return null;
}

function cutLead(
  text: string,
  start: number,
  end: number,
  sentence: PasteSentence,
): PasteCut | null {
  const { words, isLead } = sentence;
  const firstOther = words.findIndex((word) => !word.isKnown);
  const following = withoutLead(text.slice(end));
  if (firstOther === -1) {
    return asksForFile(words, isLead || words.length <= 3)
      ? { strength: PasteCutStrength.SURE, rest: following }
      : null;
  }
  const run = words.slice(0, firstOther);
  const at = start + (words.at(firstOther)?.start ?? 0);
  const marks = /["“«([#*•]+$/u.exec(text.slice(0, at))?.[0] ?? '';
  const material = `${marks}${text.slice(at)}`;
  const opens = asksForFile(run, isLead);
  const belongs = run.at(-1)?.connects === true;
  if (opens && !belongs && (MATERIAL_START.test(material) || following === '')) {
    // "make this a pdf Visit https://...": the material starts with no mark before it.
    return { strength: PasteCutStrength.SURE, rest: material };
  }
  const names = words.some((word) => word.isFormat) && (opens || isLead);
  return following !== '' && (names || sentence.asksUnspaced)
    ? { strength: PasteCutStrength.LIKELY, rest: following }
    : null;
}

function cutAtEnd(text: string, wanted: ReadonlySet<FileFormat>): PasteCut | null {
  const lineStart = text.lastIndexOf('\n') + 1;
  const line = text.slice(lineStart);
  const start = boundariesOf(line)
    .reverse()
    .find((end) => line.slice(end).trim() !== '');
  const at = lineStart + (start ?? 0);
  const sentence = readSentence(text.slice(at), wanted);
  const { words } = sentence;
  if (!sentence.namesFile) {
    return null;
  }
  const before = text.slice(0, at).trimEnd();
  const lastOther = words.map((word) => word.isKnown).lastIndexOf(false);
  if (lastOther === -1) {
    return asksForFile(words, words.length <= 3)
      ? { strength: PasteCutStrength.SURE, rest: before }
      : null;
  }
  const run = words.slice(lastOther + 1);
  const runStart = at + (run[0]?.start ?? 0);
  const kept = text.slice(0, runStart);
  const opening = words.slice(
    0,
    words.findIndex((word) => !word.isKnown),
  );
  const opens = opening.some((word) => word.isVerb) && words.some((word) => word.isFormat);
  if (before !== '' && (opens || sentence.asksUnspaced)) {
    return { strength: PasteCutStrength.LIKELY, rest: before };
  }
  const isApart = /[,،、，–—-]\s*$/u.test(kept);
  return asksForFile(run, isApart)
    ? { strength: PasteCutStrength.SURE, rest: kept.replace(/[\s,،、，–—-]+$/u, '') }
    : null;
}

/** Where each sentence of a line ends, its mark included. */
function boundariesOf(line: string): number[] {
  return [...line.matchAll(PASTE_BOUNDARY)].map((match) => match.index + match[0].length);
}

/** The first line keeps its own indentation when it stands on its own line. */
function withoutLead(text: string): string {
  return /^[^\S\n]*\n/u.test(text) ? text.replace(LEADING_BLANK_LINES, '') : text.trimStart();
}

/**
 * A run of request words that asks for the file: "make it a pdf", "pdf please", "put it in a file".
 * "send the file" is what a letter says too, so the bare word needs a target or a mark next to it.
 */
function asksForFile(run: readonly PasteWord[], isApart: boolean): boolean {
  const does = run.some((word) => word.isVerb || word.isTarget);
  return run.some((word) => word.isFormat)
    ? does || isApart
    : run.some((word) => word.isFile) && (isApart || run.some((word) => word.isTarget));
}

function readSentence(sentence: string, wanted: ReadonlySet<FileFormat>): PasteSentence {
  const words = wordsOf(sentence, wanted);
  const isShort = sentence.length <= INSTRUCTION_MAX_CHARS;
  const namesUnspaced = isShort && namesFormat(sentence, wanted);
  return {
    words,
    namesFile: words.some((word) => word.isFile) || namesUnspaced,
    isLead: isShort && /[:：]\s*$/u.test(sentence),
    asksUnspaced: namesUnspaced && REQUEST_VERBS_UNSPACED.test(sentence),
  };
}

function wordsOf(sentence: string, wanted: ReadonlySet<FileFormat>): PasteWord[] {
  return [...sentence.matchAll(PASTE_WORD)].map((match) => {
    const word = answerText(match[0]);
    const format = spokenFormatOf(word) ?? resolveFileFormat(word);
    // "转成pdf" is one word here and says both.
    const isPhrase =
      match[0].length <= UNSPACED_REQUEST_MAX_CHARS &&
      REQUEST_VERBS_UNSPACED.test(match[0]) &&
      namesFormat(match[0], wanted);
    const isFormat = isPhrase || isWanted(format, wanted);
    const isFile = isFormat || FILE_NOUNS.has(word);
    const isVerb = isPhrase || REQUEST_VERBS.has(word);
    return {
      start: match.index,
      isFormat,
      isFile,
      isVerb,
      isTarget: TARGET_WORDS.has(word),
      connects: CONNECTING_WORDS.has(word),
      isKnown: isFile || isVerb || REQUEST_FRAME.has(word),
    };
  });
}

/** The asked type or "file", also next to letters of another script: "转成pdf". */
function namesFormat(sentence: string, wanted: ReadonlySet<FileFormat>): boolean {
  return (
    FILE_NOUNS_UNSPACED.test(sentence) ||
    [...sentence.matchAll(FORMAT_TOKEN_PATTERN)].some((match) =>
      isWanted(resolveFileFormat(match[1] ?? ''), wanted),
    )
  );
}

/** Any type counts while the request named none. */
function isWanted(format: FileFormat | null, wanted: ReadonlySet<FileFormat>): boolean {
  return format !== null && (wanted.size === 0 || wanted.has(format));
}
