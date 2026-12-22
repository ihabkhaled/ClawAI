import type { HighlightPolicySettings } from '@claw/shared-types';

import * as defaults from '../../contracts/constants/highlight-policy.constants';
import { HIGHLIGHT_SCHEDULE_MS_PER_MINUTE } from '../../youtube/constants/highlight-youtube-upload.constants';
import type {
  HighlightTiktokLimitValues,
  HighlightTiktokPlanRules,
} from '../types/highlight-tiktok.types';

export function highlightTiktokLimits(policy: HighlightPolicySettings): HighlightTiktokLimitValues {
  return {
    maxGapMinutes:
      policy.tiktokScheduleMaxGapMinutes ?? defaults.HIGHLIGHT_DEFAULT_TIKTOK_MAX_GAP_MINUTES,
    defaultGapMinutes:
      policy.tiktokDefaultGapMinutes ?? defaults.HIGHLIGHT_DEFAULT_TIKTOK_GAP_MINUTES,
    maxHoldHours:
      policy.tiktokScheduleMaxHoldHours ?? defaults.HIGHLIGHT_DEFAULT_TIKTOK_MAX_HOLD_HOURS,
    lateGraceMinutes:
      policy.tiktokScheduleLateGraceMinutes ?? defaults.HIGHLIGHT_DEFAULT_TIKTOK_LATE_GRACE_MINUTES,
    dailyPosts: policy.tiktokDailyPostsPerAccount ?? defaults.HIGHLIGHT_DEFAULT_TIKTOK_DAILY_POSTS,
    maxAccounts: policy.tiktokMaxAccountsPerUser ?? defaults.HIGHLIGHT_DEFAULT_TIKTOK_MAX_ACCOUNTS,
    maxPendingPosts:
      policy.tiktokMaxPendingPostsPerUser ?? defaults.HIGHLIGHT_DEFAULT_TIKTOK_PENDING_POSTS,
    maxHeldBytes: policy.tiktokMaxHeldBytes ?? defaults.HIGHLIGHT_DEFAULT_TIKTOK_HELD_BYTES,
    pullUrlMinutes:
      policy.tiktokPullUrlMinutes ?? defaults.HIGHLIGHT_DEFAULT_TIKTOK_PULL_URL_MINUTES,
    maxAttempts: policy.tiktokMaxPostAttempts ?? defaults.HIGHLIGHT_DEFAULT_TIKTOK_POST_ATTEMPTS,
    processingTimeoutHours:
      policy.tiktokProcessingTimeoutHours ?? defaults.HIGHLIGHT_DEFAULT_TIKTOK_PROCESSING_HOURS,
    retryDelayMinutes:
      policy.tiktokRetryDelayMinutes ?? defaults.HIGHLIGHT_DEFAULT_TIKTOK_RETRY_MINUTES,
  };
}

export function highlightTiktokPlanRules(
  limits: HighlightTiktokLimitValues,
): HighlightTiktokPlanRules {
  return {
    graceMs: limits.lateGraceMinutes * HIGHLIGHT_SCHEDULE_MS_PER_MINUTE,
    maxGapMs: limits.maxGapMinutes * HIGHLIGHT_SCHEDULE_MS_PER_MINUTE,
    dailyLimit: limits.dailyPosts,
  };
}
