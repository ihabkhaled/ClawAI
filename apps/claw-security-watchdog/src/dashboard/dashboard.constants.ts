import type { AttackOutcome } from '../outcome/attack-outcome.constants';

export const DASHBOARD_PATH = '/api/admin/watchdog/dashboard';

export const TOP_ATTACKER_LIMIT = 10;
export const FAMILY_NAME_LIMIT = 8;
export const OTHER_FAMILY = 'other';
export const NEEDS_ATTENTION_LIMIT = 20;
/** Resolved or snoozed alerts left out of that list; any beyond this many are shown again. */
export const HIDDEN_ALERTS_LIMIT = 5_000;

/** (bucket, family) rows read for the timeline; at most 30 buckets, so this is far above real use. */
export const FAMILY_ROW_LIMIT = 5_000;
/** The median is taken over the most recent acknowledgements, up to this many. */
export const ACK_SAMPLE_LIMIT = 5_000;

export const FAMILY_NAME_MAX_LENGTH = 80;
export const EXPLANATION_MAX_LENGTH = 500;

export const SELF_PROBE_KIND = 'self-probe';

/** Outcomes that are never read as safe, worst first. */
export const ATTENTION_OUTCOMES: readonly AttackOutcome[] = ['served', 'server-error', 'unknown'];

export const DASHBOARD_QUERY_MAX_TIME_MS = 15_000;
