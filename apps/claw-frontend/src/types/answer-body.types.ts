import type { ReactNode } from 'react';

import type { AnswerMessageRef } from '@/types/answer-pictures.types';
import type { MessageCitation } from '@/types/chat.types';
import type { MediaGenerationView } from '@/types/media-generation.types';
import type { QuestionSetView } from '@/types/question-set.types';
import type { ResearchTranscript } from '@/types/research-transcript.types';

/** What an answer shows besides its text, read from the metadata already stored on the message. */
export type AnswerBodyView = {
  /** Sources an inline `[n]` may link to. */
  citations: MessageCitation[];
  /** Files handed back with the reply. */
  deliveredFileIds: string[];
  /** Media the model made with a tool. */
  mediaGenerations: MediaGenerationView[];
  /** Questions the answer ends with (`metadata.blocks`). */
  questions: QuestionSetView | null;
  /** Pages the answer used: our own research, else the provider's own search. */
  sources: ResearchTranscript | null;
};

/** The slice of a Compare lane result the shared answer body reads. */
export type AnswerLane = {
  mediaGenerations?: unknown;
  message?: { metadata?: unknown };
};

export type AnswerTextProps = {
  content: string;
  citations?: readonly MessageCitation[];
  /** Show the raw markdown as plain text, one direction per line. */
  isRaw?: boolean;
  /** Wraps the rendered markdown when the surface needs its own type styles. */
  markdownClassName?: string;
  rawClassName?: string;
};

export type AnswerBodyProps = {
  content?: string;
  /** The stored message metadata; anything that is not an object is ignored. */
  metadata?: unknown;
  /** The stored message; without it the answer has no picture cards. */
  message?: AnswerMessageRef;
  /**
   * Replaces the text for a surface with its own states (stored error, no visible answer, a card that
   * stands for the text). `null` shows no text.
   */
  textSlot?: ReactNode;
  /** `false` when the surface draws the sources elsewhere. */
  showSources?: boolean;
  isRaw?: boolean;
  /** Box around the text only (height cap, type size). */
  textClassName?: string;
  markdownClassName?: string;
  rawClassName?: string;
};

/** A finished block of a streaming answer; blocks are only appended, so its start names it. */
export type LiveMarkdownBlock = {
  key: string;
  text: string;
};

/** A streaming answer split so finished blocks are parsed once. */
export type LiveMarkdownParts = {
  /** Finished blocks, in order; they only ever grow at the end. */
  settled: LiveMarkdownBlock[];
  /** The block still being written. */
  tail: string;
};

export type LiveMarkdownScan = {
  fence: string | null;
  openDetails: number;
  openPre: number;
  openTables: number;
  openComments: number;
  hasList: boolean;
};
