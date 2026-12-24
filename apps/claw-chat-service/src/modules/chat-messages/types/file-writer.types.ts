import type { ThreadSettings } from './execution.types';
import type { FileHold, FileSlot } from './file-render.types';

/** One FILE_WRITER candidate as routing-service serves it. */
export interface FileWriterCandidate {
  provider: string;
  modelAlias: string;
  timeoutMs: number;
  maxTokens: number;
}

/** A candidate in chat-service's provider vocabulary. */
export interface FileContentCandidate {
  provider: string;
  model: string;
}

/** How a file's writer list is shaped for one request (F6, ADR-119). */
export interface FileContentCandidateOptions {
  /** The model the user picked; it writes first. Manual mode only. */
  preferred?: FileContentCandidate;
  /** LOCAL_ONLY / PRIVACY_FIRST: hosted writers are not allowed. */
  localOnly?: boolean;
  /** The format a MODEL FILE intent named (ADR-218); wins over the keyword detection. */
  format?: string;
}

export interface CachedFileWriterCandidates {
  candidates: readonly FileWriterCandidate[];
  expiresAt: number;
}

/** A file format named in a request, and whether it was named as the target ("as a pdf"). */
export type FormatMention = { format: string; index: number; targeted: boolean };

/** One file being written, with everything a retry of a part needs. */
export type WriterJob = {
  /** Whose Stop key ends the work. */
  threadId: string;
  prompt: string;
  format: string;
  startTime: number;
  usedFallback: boolean;
  threadSettings: ThreadSettings | undefined;
  fileWriters: FileContentCandidateOptions | undefined;
  slot: FileSlot;
  /** The slot held for the file, before any token is spent on it. */
  hold: FileHold;
};
