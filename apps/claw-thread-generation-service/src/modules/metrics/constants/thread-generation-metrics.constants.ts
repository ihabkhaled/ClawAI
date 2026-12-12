import type { CounterDefinition } from '@claw/shared-utilities';

/** Prefix of every series this service exposes (`claw_<service>`, ADR-300). */
export const THREAD_GENERATION_METRICS_PREFIX = 'claw_threadgen';

/**
 * Claims the worker declined because the job's owner already runs the most jobs the registry allows
 * (`thread-generation.ownerMaxRunning`). The job stays queued and is published again, so this counts delay,
 * never loss. No label: an owner or job id never reaches the metrics store (rules/19).
 */
export const CLAIM_DEFERRED_METRIC: CounterDefinition = {
  name: `${THREAD_GENERATION_METRICS_PREFIX}_claim_deferred_total`,
  help: 'Generation claims deferred because the job owner is at the running-jobs cap.',
  labels: {},
};
