/**
 * Why a transcription was refused by the PAYG credit check (multimodal batch 4).
 *
 * The values are spelled exactly like the matching members of
 * `FileTranscribeFailureReasonCode` in `@claw/shared-types`, so the manager can
 * publish them on `file.transcribe_failed` without a lookup table drifting.
 */
export enum TranscriptionCreditRefusalCode {
  /** The uploader's credit cannot cover the clip (a 402, or a clamped hold). */
  INSUFFICIENT_CREDIT = 'INSUFFICIENT_CREDIT',
  /** The plan's monthly usage limit is reached and no bought credit covers the clip. */
  PLAN_LIMIT_REACHED = 'PROVIDER_COST_BUDGET_EXCEEDED',
  /** The check itself could not run — meter unreachable, model unpriced. Fails closed. */
  CREDIT_CHECK_UNAVAILABLE = 'CREDIT_CHECK_UNAVAILABLE',
  /** The trial is over and only a call that takes no hold was left to make. */
  TRIAL_EXPIRED = 'PLAN_TRIAL_EXPIRED',
}
