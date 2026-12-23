import type {
  FeatureReleaseReason,
  FeatureReservation,
  ReservedFeature,
} from '@claw/shared-entitlements';

import type { AccessControlService } from '../services/access-control.service';
import type { ConfirmationLocale } from './save-to-context.types';

/** Body of file-generation-service `POST internal/file-generations/generate`. */
export type FileRenderBody = {
  prompt: string;
  /** Empty only with `sourceFileId`. */
  content: string;
  /** Upper case. */
  format: string;
  provider: string;
  model: string;
  userId: string;
  kind?: string;
  contentFormat?: string;
  sourceFileId?: string;
  targetLanguage?: string;
  filename?: string;
  project?: { batches: string[]; rtl?: boolean };
  /** The allowance held for the file: consumed or released there, once the job exists. */
  reservationId?: string;
  /** What the hold was taken as, so a retry of the file takes the same one. Sent with `reservationId`. */
  reservationFeature?: FileFeature;
};

/** The two allowances of file work: written by a model, or made without one. */
export type FileFeature = Extract<ReservedFeature, 'FILE_GENERATION' | 'FILE_TRANSFORM'>;

/** Names one file of one run of one turn, so a repeated delivery never makes or counts it twice. */
export type FileSlot = {
  userMessageId: string;
  operationIndex: number;
  regenerateCounter: number;
};

/** Another service's word that the plan allows no more files, on an answer of its own. */
export type FilePlanLimit = Pick<
  Extract<FeatureReservation, { allowed: false }>,
  'used' | 'limit' | 'window'
>;

export type FileRenderResult =
  | { state: 'MADE'; generationId: string }
  | { state: 'LIMIT'; refusal: Extract<FeatureReservation, { allowed: false }> }
  /** Counted as delivered by an earlier run, and no longer there. */
  | { state: 'GONE' }
  | { state: 'FAILED' };

/** Taking, keeping and giving back an allowance slot. */
export type FileAllowance = Pick<
  AccessControlService,
  'reserveFeature' | 'settleFeature' | 'keepFeatureLease'
>;

/** Who asks for the slot, and the language its refusals are said in. */
export type FileHoldRequest = {
  userId: string;
  feature: FileFeature;
  slot: FileSlot;
  locale: ConfirmationLocale;
};

/** An allowed reservation, as auth-service answered it. */
export type FeatureSlotTaken = Extract<FeatureReservation, { allowed: true }>;

/** A slot held for work that runs now. */
export type FileHold = {
  /** Null for a user who is not metered. */
  reservationId: string | null;
  /**
   * Gives the slot back. Without a reason the work failed, which counts towards the hourly cap. `code` says how the
   * try ended (`FILE_TRY_END_CODES`), which decides whether its model tokens are given back (ADR-319).
   */
  release: (reason?: FeatureReleaseReason, code?: string) => Promise<void>;
  /** Stops saying the run is alive: the service that took the job answers for it from here. */
  stopLease: () => void;
};

export type FileHoldAnswer =
  | { state: 'HELD'; hold: FileHold }
  | Extract<FileRenderResult, { state: 'MADE' | 'LIMIT' | 'GONE' }>;
