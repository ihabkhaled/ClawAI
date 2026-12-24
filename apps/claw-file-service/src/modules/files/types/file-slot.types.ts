import type { FileAllowanceRunResult, FileReservationKeyParts } from '@claw/shared-entitlements';
import type { FileSlotLimit } from '@claw/shared-types';
import type { ZodType } from 'zod';

import type { FileSlotMiss } from '../../../common/enums/file-slot-miss.enum';

/** `holdId`: the caller holds the slot already. Null: it is counted elsewhere, or not at all. */
export type FileSlotReservation = FileReservationKeyParts & { holdId?: string | null | undefined };

export type FileSlotJob<T> = {
  userId: string;
  /** Null: an input of a later counted step. Absent: an older caller, counted under a one-time key. */
  reservation: FileSlotReservation | null | undefined;
  make: () => Promise<T>;
  /** True only for a file that was checked and stored. */
  isDelivered: (value: T) => boolean;
  /**
   * True only when a part of the platform was full or away and never got the file: the slot comes back and it is no
   * failed file. Work that began and then ran out of time, memory or disk is one, or a user could fail for free.
   */
  isTurnedAway?: (value: T) => boolean;
  /**
   * How an attempt that made no file ended, as an error code (ADR-319). It decides whether the model tokens of the
   * try are given back, so it names OUR faults and never the user's own file; a code left out keeps the tokens.
   */
  failureCode?: (value: T) => string | undefined;
  /** Reads a kept answer back for a repeated request. */
  answerSchema: ZodType<T>;
  /** Aborts when the caller hung up. */
  signal?: AbortSignal | undefined;
};

export type FileSlotOutcome<T> =
  { value: T } | { planLimit: FileSlotLimit } | { miss: FileSlotMiss };

export type FileSlotRefusal = Extract<
  FileAllowanceRunResult<unknown>,
  { allowed: false }
>['reservation'];

/** The part of an HTTP response that tells whether its caller is still there. */
export type CallerResponse = {
  readonly writableFinished: boolean;
  readonly destroyed: boolean;
  on(event: 'close', listener: () => void): unknown;
};
