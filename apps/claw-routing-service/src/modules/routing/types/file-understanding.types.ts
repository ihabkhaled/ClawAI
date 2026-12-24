import type {
  FileFormat,
  FileInputFamily,
  FileIntent,
  FileSourceHandle,
  TurnIntentPayload,
} from '@claw/shared-types';
import type { z } from 'zod';
import type { fileIntentAnswerSchema } from '../constants/file-intent-answer.constants';

/** One file or link the turn can act on. Server-made: the model only ever names the handle. */
export interface FileManifestItem {
  handle: FileSourceHandle;
  /** Sanitised file name, or a link's host and path (never its query string). */
  name: string;
  family: FileInputFamily | null;
  mimeType?: string;
  sizeBytes?: number;
  pages?: number;
  durationSec?: number;
}

/** What chat-service sends as `fileManifest` on `message.created`. Its presence switches v2 on. */
export interface FileManifest {
  items: FileManifestItem[];
  /** The question the assistant is still waiting on, if any. */
  pendingQuestion?: string;
}

export interface FileUnderstandingLimits {
  enabled: boolean;
  maxOps: number;
  maxSources: number;
  askConfidence: number;
  fallbackMaxChars: number;
  fallbackMaxWords: number;
  fallbackMaxCreateWords: number;
}

/** A format word found in a message, with its position in the normalised text. */
export interface FileFormatMention {
  format: FileFormat;
  start: number;
  end: number;
  /** An everyday word ("word", "text"): counts only next to a verb or a target marker. */
  soft: boolean;
  /** Not an extension or an English name, so the English keyword lists cannot see it. */
  native: boolean;
}

/** A listed word or phrase and where it stands in the normalised text. */
export interface FileWordSpan {
  term: string;
  start: number;
  end: number;
}

export interface FileFallbackRequest {
  message: string;
  manifest: FileManifest;
  previousTurnKind?: string;
}

/** The published turn intent with the file contract on it (`file` is additive on the wire). */
export type FileAwareTurnIntentPayload = TurnIntentPayload & { file?: FileIntent };

/** The answer of the internal turn-intent route. Null = answer in chat. */
export interface TurnIntentReading {
  turnIntent: FileAwareTurnIntentPayload | null;
}

/** The `file` object of a classifier answer after its schema. */
export type ModelFileAnswer = z.infer<typeof fileIntentAnswerSchema>;
