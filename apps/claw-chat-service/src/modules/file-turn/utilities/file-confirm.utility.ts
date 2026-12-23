import {
  FileAction,
  type FileIntent,
  FileMissing,
  type FileOp,
  resolveFileFormat,
} from '@claw/shared-types';

import { instructionOf } from '../../chat-messages/utilities/link-file-planner.utility';
import { FILE_LIBRARY_ACTIONS } from '../constants/file-turn.constants';
import { AnswerWord } from '../enums/answer-word.enum';
import { ConfirmQuestion } from '../enums/confirm-question.enum';
import { FilePendingKind } from '../enums/file-pending-kind.enum';
import { FileRefOrigin } from '../enums/file-ref-origin.enum';
import type { ShortAnswer } from '../types/file-answer.types';
import type { FilePending, FileRef } from '../types/file-turn.types';
import { answerText } from './answer-text.utility';
import { readShortAnswer } from './answer-words.utility';

/**
 * Yes, no, or null when the message is neither: then it is a request of its own. A yes is a plain
 * agreement and nothing else. A condition, a question, a denial, another file type or one word that
 * is not known is never a yes, so nothing is deleted or recorded as confirmed on doubt.
 */
export function readConfirmation(
  text: string,
  question: ConfirmQuestion,
  /** The types the question itself named: "yes mp3" agrees, "yes mp4" asks for something else. */
  asked: readonly string[] = [],
): boolean | null {
  const answer = /[?？؟]/u.test(text) ? null : readShortAnswer(text);
  if (answer === null || answer.positions.length > 0) {
    return null;
  }
  const { words, formats } = answer;
  // "it is mine" agrees about rights and says nothing about deleting.
  const agrees =
    question === ConfirmQuestion.DELETE
      ? words.has(AnswerWord.DELETE) || (words.has(AnswerWord.YES) && !words.has(AnswerWord.OWN))
      : words.has(AnswerWord.YES) || words.has(AnswerWord.OWN);
  const isAnswer = agrees || words.has(AnswerWord.NO);
  const elsewhere =
    (question === ConfirmQuestion.RIGHTS && words.has(AnswerWord.DELETE)) ||
    formats.some((format) => !asked.includes(format));
  if (!isAnswer || elsewhere) {
    return null;
  }
  if (words.has(AnswerWord.NO)) {
    return false;
  }
  return words.has(AnswerWord.CONDITION) ? null : true;
}

/**
 * The stored request finished by an answer that can be read exactly, so it needs no model: a named
 * type, a listed file, its number, or the file that was asked for. Null: routing reads it.
 */
export function completePending(
  pending: FilePending,
  text: string,
  current: readonly FileRef[],
): { intent: FilePending['intent']; sources: FileRef[] } | null {
  const { intent, refs } = pending;
  const missing = intent.ambiguity?.missing;
  if (intent.action === FileAction.ASK) {
    // What to do was not settled either: only routing can read the two messages together.
    return null;
  }
  const known = intent.sources.flatMap((handle) => refs.filter((ref) => ref.handle === handle));
  const done = { ...intent, ambiguity: null };
  const answer = plainAnswer(instructionOf(text));
  const brought = current.filter((ref) => ref.origin === FileRefOrigin.NOW);
  if (missing === FileMissing.FORMAT) {
    const outputFormats = answer === null ? [] : answeredFormats(answer, intent.ambiguity?.choices);
    // A file sent with the answer is the one it is about, not the older one.
    return outputFormats.length === 0
      ? null
      : { intent: { ...done, outputFormats }, sources: brought.length > 0 ? brought : known };
  }
  if (missing === FileMissing.SOURCE) {
    const source = answeredSource(pending, text, answer, brought);
    return source === null ? null : { intent: done, sources: [...known, ...source] };
  }
  return null;
}

/** Is the message still about the open question's request? A request of its own replaces it. */
export function continuesPending(pending: FilePending, intent: FileIntent): boolean {
  const { action, outputFormats } = pending.intent;
  const formats = new Set(intent.outputFormats);
  return (
    takesAnOffer(pending, intent) ||
    (pending.kind === FilePendingKind.QUESTION &&
      (action === intent.action || action === FileAction.ASK || intent.action === FileAction.ASK) &&
      (formats.size === 0 || outputFormats.every((format) => formats.has(format))))
  );
}

/** "zip then", after "I cannot lock a Word file, I can make PDF, ZIP": one of the offered types. */
export function takesAnOffer({ kind, intent: asked }: FilePending, intent: FileIntent): boolean {
  const offered = (asked.ambiguity?.choices ?? []).map((name) => resolveFileFormat(name));
  return (
    kind === FilePendingKind.QUESTION &&
    asked.ambiguity?.missing === FileMissing.FORMAT &&
    intent.outputFormats.length > 0 &&
    intent.outputFormats.every((name) => {
      const format = resolveFileFormat(name);
      return format !== null && offered.includes(format);
    })
  );
}

/** An offer was made for the whole request: what else was asked goes on with the type he picked. */
export function withOfferedOps(ops: readonly FileOp[], pending: FilePending): FileOp[] {
  const said = new Set(ops.map(({ type }) => type));
  return [...pending.intent.ops.filter(({ type }) => !said.has(type)), ...ops];
}

/** Null for a denial, a condition, or anything that says more than the answer. */
function plainAnswer(text: string): ShortAnswer | null {
  const answer = readShortAnswer(text);
  const settles =
    answer !== null &&
    ![AnswerWord.NO, AnswerWord.CONDITION, AnswerWord.DELETE].some((word) =>
      answer.words.has(word),
    );
  return settles ? answer : null;
}

/** The named types, else the listed one the number stands for. */
function answeredFormats(
  { formats, positions }: ShortAnswer,
  choices: readonly string[] = [],
): string[] {
  const [position, ...more] = positions;
  if (formats.length > 0) {
    return positions.length === 0 ? [...new Set(formats)] : [];
  }
  const chosen =
    position === undefined || more.length > 0
      ? null
      : resolveFileFormat(choices.at(position - 1) ?? '');
  return chosen === null ? [] : [chosen];
}

function answeredSource(
  { intent, refs }: FilePending,
  text: string,
  answer: ShortAnswer | null,
  brought: readonly FileRef[],
): FileRef[] | null {
  const listed = intent.ambiguity?.choices ?? [];
  // A file to delete or send is one of those listed, never one that arrived with the answer.
  const takesNewFile = !FILE_LIBRARY_ACTIONS.has(intent.action);
  if (takesNewFile && brought.length > 0) {
    const saysMore =
      answer === null || answer.formats.some((format) => !intent.outputFormats.includes(format));
    return saysMore ? null : [...brought];
  }
  const [position, ...more] = answer?.formats.length === 0 ? answer.positions : [];
  const picked = more.length > 0 || position === undefined ? undefined : listed.at(position - 1);
  const wanted = answerText(picked ?? text);
  const isWanted = (ref: FileRef | undefined): boolean =>
    ref !== undefined && wanted !== '' && answerText(ref.name) === wanted;
  // By its place in the list first: two files may share a name.
  const atPlace = picked === undefined ? undefined : refs.at((position ?? 0) - 1);
  const found = isWanted(atPlace) ? atPlace : refs.find((ref) => isWanted(ref));
  return found === undefined ? null : [found];
}
