import type { HighlightModelApiStyle, HighlightPolicyConfig } from '@claw/shared-types';

import { HIGHLIGHT_FREE_PLAN_SLUG } from '../constants/highlight-policy.constants';

/**
 * Owner decision 2026-11-30: ClawAI pays the judge and clip-copy models of a Free job. The plan is
 * the one the job was admitted under, so a plan change mid-job moves no bill.
 */
export function isHighlightPlatformPaidPlan(planSlug: string | null | undefined): boolean {
  return planSlug === HIGHLIGHT_FREE_PLAN_SLUG;
}

/**
 * How the platform calls a provider with its own key: the style a policy chain already uses for it.
 * Null means the platform has no way to call it, so a Free job may not pick it. An administrator
 * opens another provider by adding it to a chain.
 */
export function highlightPlatformStyle(
  config: HighlightPolicyConfig,
  provider: string,
): HighlightModelApiStyle | null {
  const { vision, text } = config.platformModelChains;
  return [...vision, ...text].find((ref) => ref.connector === provider)?.style ?? null;
}
