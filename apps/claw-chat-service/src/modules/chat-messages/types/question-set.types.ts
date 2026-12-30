import type { ChatMessage, ChatThread } from '../../../generated/prisma';
import type { FileWork } from '../../file-turn/types/file-work.types';
import type { LlmResponse, MessageRoutedData } from './execution.types';
/** The `questions` message block and its answers. Field names follow the rich-answers block contract v1. */
export type QuestionOption = {
  id: string;
  label: string;
  description?: string;
  recommended?: boolean;
};

export type Question = {
  id: string;
  header?: string;
  question: string;
  options: QuestionOption[];
  allowOther: boolean;
  multi: boolean;
};

export type QuestionsBlock = {
  id: string;
  kind: 'questions';
  setId: string;
  status: 'open';
  items: Question[];
  /** What the panel enforces while answering; the server checks `otherMaxChars` again. */
  limits: { otherMaxChars: number };
};

export type TextBlock = { id: string; kind: 'text'; markdown: string };

export type MessageBlocks = { v: number; items: Array<TextBlock | QuestionsBlock> };

/** The live limits of one turn that was offered the question format. */
export type QuestionOffer = {
  maxQuestions: number;
  maxOptions: number;
  otherMaxChars: number;
};

export type QuestionAnswer = {
  questionId: string;
  optionIds: string[];
  otherText?: string;
};

/** Stored on the USER message that answers a set, and checked against the stored set first. */
export type QuestionAnswersRecord = {
  sourceMessageId: string;
  answers: QuestionAnswer[];
  note?: string;
};

export type QuestionFence = { before: string; body: string; after: string };

export type FenceScanState = {
  open: { marker: string; isQuestions: boolean; line: number } | null;
  found: { start: number; end: number } | null;
};

/** An answer ready to store: its text, and the blocks part of its metadata. */
export type ShapedAnswer = {
  llmResponse: LlmResponse;
  blocksPart: { blocks?: MessageBlocks };
};

/** What the answering turn knows when its context is assembled. */
export type AnswerContextTurn = {
  payload: MessageRoutedData;
  effectivePayload: MessageRoutedData;
  thread: ChatThread | null;
  turns: ChatMessage[];
  fileIds: string[] | undefined;
  fileWork: FileWork | undefined;
  latestUserMetadata: Record<string, unknown> | null;
};
