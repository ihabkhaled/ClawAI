import { type FileErrorCode, type FileErrorParams } from '@claw/shared-types';

import { type FileFormat, type FileGenerationKind } from '../../../generated/prisma';
import { type TokenFinalize } from '../../document-translation';
import { type FILE_ALLOWANCE_FEATURES } from '../constants/file-generation-queue.constants';

/** The daily count a file is held under. */
export type FileAllowanceFeature = (typeof FILE_ALLOWANCE_FEATURES)[number];

export type FileVerificationInput = {
  buffer: Buffer;
  format: FileFormat;
  kind: FileGenerationKind;
  prompt: string;
  provider: string;
};

export type FileVerificationResult =
  { ok: true } | { ok: false; code: FileErrorCode; params: FileErrorParams };

/** The verification hook: reopens an output before it is reported as done. */
export type FileOutputVerifier = {
  verify(input: FileVerificationInput): Promise<FileVerificationResult>;
};

export type FileAllowanceOutcome = 'CONSUME' | 'RELEASE';

/** The answer of auth-service. `existing`: the state this request id was already in. */
export type FileAllowanceReservation =
  | {
      allowed: true;
      reservationId: string | null;
      existing?: 'RESERVED' | 'CONSUMED' | null;
      /** What it was reserved as; written on the job with it. */
      feature?: FileAllowanceFeature;
    }
  | {
      allowed: false;
      used?: number;
      limit?: number | null;
      /** What ran out: `HOUR` means too many failed files, not the day's allowance. */
      window?: string | null;
    };

/** `settled: false`: the hold was no longer open. An older auth-service answers with no body. */
export type FileAllowanceSettlement = { settled?: boolean } | undefined;

/** A reservation still to be settled, as stored on the job's event log. */
export type PendingReservation = {
  eventId: string;
  reservationId: string;
  /** What it was reserved as; undefined on a hold from before it was written down. */
  feature: FileAllowanceFeature | undefined;
  /** Its file was delivered: it is counted, whatever a later rebuild does. */
  delivered: boolean;
  /** Its job ended without being started, for want of a place: given back as busy, not as a failed file. */
  turnedAway: boolean;
};

/** The token reservation of one attempt, as stored on the job's event log. */
export type TokenHoldPayload = {
  tokenHold: string;
  tokensOpen: boolean;
  /** Written before auth-service is asked, so an unanswered reservation is given back too. */
  estimate?: number;
  /** Written before it is settled, so spent tokens survive a crash or an auth-service that is down. */
  usage?: TokenFinalize;
};
