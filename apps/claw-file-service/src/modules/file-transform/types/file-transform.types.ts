import type { JobReplyHeader } from '@claw/shared-convert';
import type {
  FileEngineId,
  FileErrorCode,
  FileErrorParams,
  FileFormat,
  FileProvenance,
} from '@claw/shared-types';

import type { FileSlotJob } from '../../files/types/file-slot.types';
import type { FileTransformDto, TransformDone } from '../dto/file-transform.dto';
import type { TransformReason } from '../enums/transform-reason.enum';

export type TransformRefusal = {
  ok: false;
  errorCode: FileErrorCode;
  errorParams?: FileErrorParams;
};

/**
 * `turnedAway`: the worker was full or away, or the scanner was away, and never got the file. It stays inside this
 * service.
 */
export type TransformAttempt = TransformResult & { turnedAway?: true };

export type OutputRefusal = TransformRefusal & { turnedAway?: true };

export type DoneReply = Extract<JobReplyHeader, { ok: true }>;

export type KeptOutput = TransformDone['outputs'][number];

/** One entry per asked output format, in the asked order. */
export type TransformResult = TransformDone | (TransformRefusal & { format: FileFormat });

/** One output format to make under its daily slot. */
export type TransformSlotJob = Omit<
  FileSlotJob<TransformAttempt>,
  'answerSchema' | 'isDelivered' | 'isTurnedAway' | 'failureCode'
>;

/** Gives a running request's place back, or says why there was none. */
export type TransformPlace = (() => void) | TransformReason;

/** A request in the line for a place. */
export type TransformWaiter = {
  userId: string;
  /** Takes it out of the line with its answer. */
  end: (answer: TransformPlace) => void;
};

export type FileTransformResponse = { results: TransformResult[] };

/** What a caller needs to plan a turn and to wait long enough for it. */
export type FileTransformCapabilities = {
  engines: FileEngineId[];
  maxFormats: number;
  /** The longest honest answer for one output format. Formats run one after another. */
  maxWaitMsPerFormat: number;
};

/** An input that is the user's own, scanned, and whose format its bytes prove. */
export type TransformSource = {
  path: string;
  format: FileFormat;
  bytes: number;
  name: string;
  provenance: FileProvenance;
};

export type InlineText = FileTransformDto['texts'][number];

export type LoadedSources = { ok: true; sources: TransformSource[] } | TransformRefusal;

export type TransformJob = {
  request: FileTransformDto;
  sources: readonly TransformSource[];
  engine: FileEngineId;
  format: FileFormat;
  /** Aborted when the caller hangs up: the job stops and nothing is kept. */
  signal: AbortSignal;
};

/** One file the worker answered, waiting on disk to be scanned, verified and kept. */
export type StagedOutput = {
  path: string;
  format: FileFormat;
  bytes: number;
  filename: string;
  provenance: FileProvenance | null;
};
