import { getConnectorPreset } from '@claw/shared-utilities';

/** The vendor name used in a failure the user may read. */
export const OPENROUTER_VIDEO_LABEL = 'OpenRouter';

export const OPENROUTER_VIDEO_DEFAULT_BASE_URL =
  getConnectorPreset('OPENROUTER')?.defaultBaseUrl ?? '';

export const OPENROUTER_VIDEO_STATUS_COMPLETED = 'completed';

/** Terminal states other than completed: the job will never produce a clip. */
export const OPENROUTER_VIDEO_DEAD_STATUSES: readonly string[] = ['failed', 'cancelled', 'expired'];

/** `error.metadata.reason` values of a 402 that mean "wait, the account's in-flight budget is full". */
export const OPENROUTER_VIDEO_BUDGET_REASONS: readonly string[] = [
  'in_flight_budget_exhausted',
  'weight_exceeds_budget',
];

/** The seeded defaults of `media.openrouterVideo.maxBytes`, `startSeconds`, `pollSeconds` and `downloadSeconds`. */
export const OPENROUTER_VIDEO_FALLBACK_LIMITS = {
  // invariant(math): the fallback of its registry setting, used only when the registry cannot be read
  startTimeoutMs: 60_000,
  // invariant(math): the fallback of its registry setting, used only when the registry cannot be read
  pollTimeoutMs: 30_000,
  // invariant(math): the fallback of its registry setting, used only when the registry cannot be read
  downloadTimeoutMs: 180_000,
  // invariant(math): the fallback of its registry setting, used only when the registry cannot be read
  maxBytes: 40 * 1024 * 1024,
} as const;
