import type { FileErrorCode, FileErrorParams, FileFormat } from '@claw/shared-types';

import type { OutputOrigin } from './output-origin.enum';

/** What the source held, measured by the host from the scanned input. Only what is set is compared. */
export type SourceFacts = {
  /** Records including the header row. */
  rowCount?: number;
  columnCount?: number;
  pageCount?: number;
  entryNames?: readonly string[];
  text?: string;
};

/** What the user asked for, from the routed intent. Each is a minimum. */
export type ExpectedCounts = {
  rows?: number;
  pages?: number;
  slides?: number;
  sheets?: number;
  entries?: number;
};

export type ExpectedOutput = {
  format: FileFormat;
  origin: OutputOrigin;
  /** The user's message, for the echo and template checks. Data only, never instructions. */
  requestText?: string;
  /** The user asked for a template or blank form. */
  allowPlaceholders?: boolean;
  /** The user asked to put their own text in a file, so output equal to it is right. */
  userSuppliedText?: boolean;
  /** The writer's finish reason, when a model wrote the content. */
  finishReason?: string;
  counts?: ExpectedCounts;
  source?: SourceFacts;
};

/** Filled from registry settings (`verifyLimitsFrom`). */
export type VerifyLimits = {
  timeoutMs: number;
  maxBytes: number;
  maxXmlPartBytes: number;
  maxArchiveEntries: number;
  maxExpandedBytes: number;
  maxExpandRatio: number;
  maxPages: number;
  minTextCoveragePercent: number;
  placeholderCheckEnabled: boolean;
  echoCheckEnabled: boolean;
};

/** What a structure verifier read back from the bytes. */
export type OutputFacts = {
  /** Text in reading order; empty for a file that holds none. */
  text: string;
  /** Something a person sees that is not text: a drawing, a picture, a non-empty entry. */
  hasVisual: boolean;
  rows?: number;
  columns?: number;
  pages?: number;
  slides?: number;
  sheets?: number;
  entries?: readonly string[];
  /** Pixels of a picture or a video. */
  width?: number;
  height?: number;
  /** Playing time of sound or video. */
  durationMs?: number;
};

export type StructureContext = {
  expected: ExpectedOutput;
  limits: VerifyLimits;
  signal: AbortSignal;
};

/** Parses the bytes or throws VerifyFailure. Engines add their own, one per format. */
export type StructureVerifier = (bytes: Buffer, context: StructureContext) => Promise<OutputFacts>;

export type StructureVerifiers = Partial<Record<FileFormat, StructureVerifier>>;

export type VerifyVerdict =
  | { ok: true; facts: OutputFacts }
  | { ok: false; errorCode: FileErrorCode; errorParams?: FileErrorParams };
