import type { HighlightPlanPolicy, HighlightPolicyConfig } from '@claw/shared-types';

import {
  HIGHLIGHT_ADMIN_PLAN_SLUG,
  HIGHLIGHT_FREE_PLAN_SLUG,
} from '../../contracts/constants/highlight-policy.constants';
import {
  HIGHLIGHT_FIXED_HOLD_CEILING_MICRO_USD,
  HIGHLIGHT_POLICY_BLOCK_MINUTES,
} from '../constants/highlight-policy-schema.constants';
import type { HighlightPolicyRuleIssue } from '../types/highlight-policy.types';

function issue(path: (string | number)[], message: string): HighlightPolicyRuleIssue {
  return { path, message };
}

/** An enabled plan must be priced, unless it is the free plan; no single hold passes 100 USD. */
function planIssues(slug: string, plan: HighlightPlanPolicy): HighlightPolicyRuleIssue[] {
  const issues: HighlightPolicyRuleIssue[] = [];
  const unpriced = plan.priceMicroUsdPerSourceMinute === 0 || plan.priceMicroUsdPerRendition === 0;
  if (plan.enabled && unpriced && slug !== HIGHLIGHT_FREE_PLAN_SLUG) {
    issues.push(issue(['plans', slug], 'only the free plan may have a zero price'));
  }
  const blockPrice = plan.priceMicroUsdPerSourceMinute * HIGHLIGHT_POLICY_BLOCK_MINUTES;
  if (blockPrice > HIGHLIGHT_FIXED_HOLD_CEILING_MICRO_USD) {
    issues.push(
      issue(['plans', slug, 'priceMicroUsdPerSourceMinute'], 'a 10-minute block passes 100 USD'),
    );
  }
  return issues;
}

function orderIssues(config: HighlightPolicyConfig): HighlightPolicyRuleIssue[] {
  const rules: [boolean, string, string][] = [
    [config.minClipMs <= config.defaultClipMinMs, 'defaultClipMinMs', 'is below minClipMs'],
    [
      config.defaultClipMinMs <= config.defaultClipMaxMs,
      'defaultClipMaxMs',
      'is below defaultClipMinMs',
    ],
    [config.defaultClipMaxMs <= config.maxClipMs, 'defaultClipMaxMs', 'is above maxClipMs'],
    [
      config.defaultApprovedMaxMicroUsd <= config.maxApprovedMaxMicroUsd,
      'defaultApprovedMaxMicroUsd',
      'is above maxApprovedMaxMicroUsd',
    ],
    [config.minPickedModels <= config.maxPickedModels, 'maxPickedModels', 'is below the minimum'],
    [config.minVisionModels <= config.minPickedModels, 'minVisionModels', 'is above the picks'],
    [config.minJudgeModels <= config.minPickedModels, 'minJudgeModels', 'is above the picks'],
    [
      config.clipRetentionDays <= config.jobRetentionDays,
      'jobRetentionDays',
      'is shorter than the clip retention',
    ],
  ];
  return rules.filter(([holds]) => !holds).map(([, path, message]) => issue([path], message));
}

/** The rules that need more than one field. */
export function highlightPolicyRuleIssues(
  config: HighlightPolicyConfig,
): HighlightPolicyRuleIssue[] {
  const issues = orderIssues(config);
  if (!Object.keys(config.plans).includes(HIGHLIGHT_ADMIN_PLAN_SLUG)) {
    issues.push(issue(['plans'], 'the admin plan row is required'));
  }
  for (const [slug, plan] of Object.entries(config.plans)) {
    issues.push(...planIssues(slug, plan));
  }
  // A slug with no row is refused, so the fallback can never be switched on.
  if (config.defaultPlan.enabled) {
    issues.push(issue(['defaultPlan', 'enabled'], 'the default plan must stay disabled'));
  }
  return issues;
}
