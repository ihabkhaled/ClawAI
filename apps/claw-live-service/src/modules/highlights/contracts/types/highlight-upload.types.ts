import type { HighlightPolicyAddedSettings } from '@claw/shared-types';

/** The settings the upload size rule reads; an older policy version has no `maxUploadBytes`. */
export type HighlightUploadPolicyFacts = {
  maxSourceBytes: number;
  maxUploadBytes?: number;
};

/** The setting the per-user open-bytes rule reads; an older policy version has none. */
export type HighlightOpenUploadPolicyFacts = {
  maxOpenUploadBytesPerUser?: number;
};

/**
 * Optional policy settings that keep Free accounts from filling the shared upload space. Absent means
 * the defaults: one largest file per Free account, half of `diskBudgetBytes` for Free creates. Like
 * every added key, an older live-service refuses a version that names one.
 */
export type HighlightFreeUploadPolicyFacts = Pick<
  HighlightPolicyAddedSettings,
  'freeMaxOpenUploadBytesPerUser' | 'freeUploadSharePercent'
>;

/**
 * Optional: how long the uploaded file of an unsuccessful job is kept for a retry (ADR-270).
 * Absent means 24 hours, 0 keeps nothing. Never seeded: an older live-service refuses the key.
 */
export type HighlightKeptUploadPolicyFacts = Pick<
  HighlightPolicyAddedSettings,
  'failedUploadRetentionHours'
>;

/** Optional: how long a partly received upload waits for its remaining parts. Absent means 24 hours. */
export type HighlightPartialUploadPolicyFacts = Pick<
  HighlightPolicyAddedSettings,
  'partialUploadRetentionHours'
>;
