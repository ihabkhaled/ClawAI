import { FeatureDenialReason } from '@claw/shared-types';

/**
 * Threads has no platform-wide switch of its own for generation: only the role and the plan
 * decide. A switch added later is passed to the shared rule here, and applies to administrators.
 */
export const THREAD_GENERATION_PLATFORM_OPEN = true;

/**
 * What a person reads for each refusal. Every one says that only creating stops, and none of them
 * speaks of an allowance: nothing was used up.
 */
export const THREAD_GENERATION_REFUSAL_MESSAGES: ReadonlyMap<FeatureDenialReason, string> = new Map(
  [
    [
      FeatureDenialReason.ROLE,
      'Your account role does not include creating Threads. Ask an administrator to enable it. Your existing Threads stay available.',
    ],
    [
      FeatureDenialReason.PLAN_LOCKED,
      'Your plan does not include creating Threads. Upgrade your plan to create new ones. Your existing Threads stay available.',
    ],
    [
      FeatureDenialReason.PLAN_HIDDEN,
      'Creating Threads is not available on your plan. Your existing Threads stay available.',
    ],
    [
      FeatureDenialReason.PLATFORM_CLOSED,
      'Creating Threads is turned off right now. Your existing Threads stay available.',
    ],
  ],
);

export const THREAD_GENERATION_ACCESS_UNAVAILABLE_MESSAGE =
  'Access to Thread creation could not be checked right now. Please try again in a moment.';
