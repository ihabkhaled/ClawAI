import type { HighlightPlanPolicy, HighlightPolicySettings } from '@claw/shared-types';

import {
  HIGHLIGHT_ADMIN_PLAN_SLUG,
  HIGHLIGHT_CLAMD_MAX_STREAM_BYTES,
  HIGHLIGHT_FREE_PLAN_SLUG,
  HIGHLIGHT_HOURS_PER_DAY,
} from '../../contracts/constants/highlight-policy.constants';
import type { HighlightFreeUploadPolicyFacts } from '../../contracts/types/highlight-upload.types';
import { highlightResultRetentionHours } from '../../contracts/utilities/highlight-result-retention.utility';
import { highlightUploadMaxBytes } from '../../contracts/utilities/highlight-upload-limit.utility';
import type { HighlightPolicyRuleIssue } from '../types/highlight-policy.types';

function issue(path: (string | number)[], message: string): HighlightPolicyRuleIssue {
  return { path, message };
}

/** An enabled plan must be priced, unless it is the free plan. */
function planIssues(slug: string, plan: HighlightPlanPolicy): HighlightPolicyRuleIssue[] {
  const issues: HighlightPolicyRuleIssue[] = [];
  const unpriced = plan.priceMicroUsdPerSourceMinute === 0 || plan.priceMicroUsdPerRendition === 0;
  if (plan.enabled && unpriced && slug !== HIGHLIGHT_FREE_PLAN_SLUG) {
    issues.push(issue(['plans', slug], 'only the free plan may have a zero price'));
  }
  return issues;
}

/**
 * A user's open uploads must have room for the largest file. Held up to clamd's stream limit only:
 * above it a stored version written before ADR-272 must stay valid (the admin editor asks for all of it).
 */
function openUploadCapHolds(config: HighlightPolicySettings, cap: number | undefined): boolean {
  const largest = Math.min(highlightUploadMaxBytes(config), HIGHLIGHT_CLAMD_MAX_STREAM_BYTES);
  return cap === undefined || cap >= largest;
}

function orderIssues(
  config: HighlightPolicySettings & HighlightFreeUploadPolicyFacts,
): HighlightPolicyRuleIssue[] {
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
      openUploadCapHolds(config, config.maxOpenUploadBytesPerUser),
      'maxOpenUploadBytesPerUser',
      'is below the largest upload',
    ],
    [
      openUploadCapHolds(config, config.freeMaxOpenUploadBytesPerUser),
      'freeMaxOpenUploadBytesPerUser',
      'is below the largest upload',
    ],
    // A job row must outlive the results people may still download.
    [
      highlightResultRetentionHours(config) <= config.jobRetentionDays * HIGHLIGHT_HOURS_PER_DAY,
      'jobRetentionDays',
      'is shorter than the result retention',
    ],
  ];
  return rules.filter(([holds]) => !holds).map(([, path, message]) => issue([path], message));
}

/** The rules that need more than one field. */
export function highlightPolicyRuleIssues(
  config: HighlightPolicySettings,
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
