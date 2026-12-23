import { FileErrorCode } from './file-error-code.enum';

/**
 * Whose fault it was that a file try ended with no file (ADR-319), in ONE table. A try whose end is ours gets the model
 * tokens it was charged back; every other end keeps them. The key is what a service says when it gives its slot back:
 * a release cause, or the error code of the failure. `true` is our fault: our renderer, worker, scanner, storage or
 * model was away, full, crashed or refused what our model wrote, our service restarted, or a timeout of ours.
 *
 * The table is typed on both sides, so an error code added without a decision does not compile, and
 * `file-try-end.spec.ts` lists every code that exists. A code this table does not know is never refunded.
 */
type OwnTryEnd =
  // Release causes (`FeatureReleaseReason`; BUSY is also an error code, below).
  | 'HANDED_OVER'
  | 'CANCELLED'
  // Said by the services.
  | 'ABANDONED'
  | 'INTERNAL_ERROR'
  | 'WRITER_FAILED'
  | 'WRITER_DECLINED'
  | 'NO_CONTENT'
  | 'CANNOT_WRITE'
  | 'TOO_LONG'
  // file-generation-service's own failure codes (`GENERATION_FAILURES`, `FileRenderErrorCode`).
  | 'EMPTY_CONTENT'
  | 'CONTENT_TRUNCATED'
  | 'CONVERSION_FAILURE'
  | 'STORAGE_TIMEOUT'
  // file-service: the user's own file was refused by the scanner (our model never wrote it).
  | 'SOURCE_SCAN_REFUSED';

export type FileTryEndCode = FileErrorCode | OwnTryEnd;

export const FILE_TRY_END_CODES = {
  // The user ended it, or the work went to another hold.
  CANCELLED: false,
  HANDED_OVER: false,
  // The model answered with words of its own: that answer is what the user was given.
  WRITER_DECLINED: false,
  // More than one answer holds, or the user's own input is the reason.
  TOO_LONG: false,
  CONTENT_TRUNCATED: false,
  SOURCE_SCAN_REFUSED: false,
  [FileErrorCode.UNSUPPORTED_FORMAT]: false,
  [FileErrorCode.UNSUPPORTED_SOURCE]: false,
  [FileErrorCode.SOURCE_MISSING]: false,
  [FileErrorCode.NOT_READY]: false,
  [FileErrorCode.EXPIRED]: false,
  [FileErrorCode.SOURCE_CORRUPT]: false,
  [FileErrorCode.PASSWORD_REQUIRED]: false,
  [FileErrorCode.WRONG_PASSWORD]: false,
  [FileErrorCode.PROTECTED_CONTENT]: false,
  [FileErrorCode.LIMIT_EXCEEDED]: false,
  [FileErrorCode.PLAN_LIMIT]: false,
  [FileErrorCode.CREDIT]: false,
  [FileErrorCode.REFUSED_UNSAFE]: false,
  [FileErrorCode.LINK_IS_A_PAGE]: false,
  [FileErrorCode.BLOCKED_BY_SITE]: false,
  [FileErrorCode.BLOCKED_ADDRESS]: false,
  [FileErrorCode.UNREACHABLE]: false,
  // The user was given at least one file.
  [FileErrorCode.PARTIAL]: false,
  // The request cannot be met by any renderer.
  [FileErrorCode.NO_AUDIO_TRACK]: false,
  [FileErrorCode.NO_SUBTITLE_TRACK]: false,
  [FileErrorCode.TARGET_SIZE_UNREACHABLE]: false,
  [FileErrorCode.XFA_FORM]: false,
  [FileErrorCode.NEEDS_CONFIRM]: false,
  // Ours: away, full, crashed, restarted, timed out, or it refused what our model wrote.
  [FileErrorCode.BUSY]: true,
  ABANDONED: true,
  INTERNAL_ERROR: true,
  WRITER_FAILED: true,
  NO_CONTENT: true,
  CANNOT_WRITE: true,
  EMPTY_CONTENT: true,
  CONVERSION_FAILURE: true,
  STORAGE_TIMEOUT: true,
  [FileErrorCode.VERIFY_FAILED]: true,
  [FileErrorCode.SCAN_REFUSED]: true,
  [FileErrorCode.SCANNER_UNAVAILABLE]: true,
  [FileErrorCode.TIMEOUT]: true,
  [FileErrorCode.ENGINE_UNAVAILABLE]: true,
  [FileErrorCode.CONVERSION_FAILED]: true,
  [FileErrorCode.STORAGE_FAILED]: true,
} as const satisfies Record<FileTryEndCode, boolean>;

// A map, so a code such as `constructor` is looked up as data and never reaches the prototype.
const END_VERDICTS: ReadonlyMap<string, boolean> = new Map(Object.entries(FILE_TRY_END_CODES));

/** True when the end of a try is our fault. No code, or a code nobody decided on, is never ours. */
export function fileTryEndVerdict(code: string | null | undefined): boolean {
  return typeof code === 'string' && END_VERDICTS.get(code) === true;
}

/** The message and the regenerate counter of a turn: all the model calls of one try carry them in their name. */
export type FileTryTurn = { userMessageId: string; regenerateCounter: number };

// invariant(wire): the longest id auth-service accepts for a charged call (the credit request id is the narrower)
const CHARGE_ID_MAX_LENGTH = 128;

const CHARGE_ID_HEAD = 'filetry';

function isIdPart(part: string): boolean {
  return part !== '' && !part.includes(':');
}

/** Everything one try may have been charged for starts with this. */
export function fileTryChargePrefix({ userMessageId, regenerateCounter }: FileTryTurn): string {
  if (!isIdPart(userMessageId) || !Number.isInteger(regenerateCounter) || regenerateCounter < 0) {
    throw new RangeError('A file try needs a message id and a non-negative regenerate counter');
  }
  return `${CHARGE_ID_HEAD}:${userMessageId}:${String(regenerateCounter)}:`;
}

/**
 * The name of one paid model call of a file try, which is also the id of its credit hold. Built only from server facts
 * and a tag the caller makes unique per call, never from anything a user or a model typed.
 */
export function fileTryChargeId(turn: FileTryTurn, tag: string): string {
  const id = `${fileTryChargePrefix(turn)}${tag}`;
  if (!isIdPart(tag) || id.length > CHARGE_ID_MAX_LENGTH) {
    throw new RangeError('A charged call needs a tag without a colon that keeps its id short');
  }
  return id;
}

/** Whether a request id names a charged call of a file try. */
export function isFileTryChargeId(requestId: string): boolean {
  return requestId.startsWith(`${CHARGE_ID_HEAD}:`);
}

const HOLD_KEY = /^file:([^:]+):(\d+):(\d+)$/u;

/** The turn a file slot belongs to, read from its key (`fileReservationKey`). Null for any other request id. */
export function parseFileHoldKey(requestId: string): FileTryTurn | null {
  const match = HOLD_KEY.exec(requestId);
  const message = match?.[1];
  const counter = match?.[3];
  return message === undefined || counter === undefined
    ? null
    : { userMessageId: message, regenerateCounter: Number(counter) };
}

/** What auth-service answers when asked for the refund of a try. */
export type FileTryRefund =
  | {
      /** Recorded, once. The figures are all that was ever given back for this try, by this call or an earlier one. */
      state: 'REFUNDED';
      tokens: number;
      creditMicroUsd: number;
    }
  | { state: 'NOT_OWED' }
  /** A hold of the turn is still open, or the credit refund cannot yet be made. Nothing was said or promised. */
  | { state: 'PENDING' }
  /** Owed, and withheld because the user had too many refunds within the hour. */
  | { state: 'CAPPED' };

function isCount(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
}

/**
 * Reads an answer of auth-service. Anything that is not exactly one of the four shapes is `PENDING`: it says nothing,
 * so nothing is told to the user on the strength of it.
 */
export function parseFileTryRefund(raw: unknown): FileTryRefund {
  if (typeof raw !== 'object' || raw === null) {
    return { state: 'PENDING' };
  }
  const state: unknown = Reflect.get(raw, 'state');
  if (state === 'NOT_OWED' || state === 'CAPPED') {
    return { state };
  }
  const tokens: unknown = Reflect.get(raw, 'tokens');
  const creditMicroUsd: unknown = Reflect.get(raw, 'creditMicroUsd');
  return state === 'REFUNDED' && isCount(tokens) && isCount(creditMicroUsd)
    ? { state, tokens, creditMicroUsd }
    : { state: 'PENDING' };
}
