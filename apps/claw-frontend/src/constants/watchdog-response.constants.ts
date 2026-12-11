import { WatchdogAiAssessment } from '@/enums/watchdog-ai-assessment.enum';
import { WatchdogAiFailure } from '@/enums/watchdog-ai-failure.enum';
import { WatchdogBlockStatus } from '@/enums/watchdog-block-status.enum';
import { WatchdogBlockerState } from '@/enums/watchdog-blocker-state.enum';
import { WatchdogEnforcement } from '@/enums/watchdog-enforcement.enum';
import { WatchdogSkipReason } from '@/enums/watchdog-skip-reason.enum';

export const WATCHDOG_BLOCKS_REFRESH_MS = 15_000;

/** One stable empty list while the AI overview is loading. */
export const WATCHDOG_AI_NO_PROVIDERS: readonly string[] = [];

export const WATCHDOG_BLOCK_STATUS_LABEL_KEYS: Readonly<Record<WatchdogBlockStatus, string>> = {
  [WatchdogBlockStatus.ACTIVE]: 'adminWatchdog.response.status.active',
  [WatchdogBlockStatus.LIFTED]: 'adminWatchdog.response.status.lifted',
  [WatchdogBlockStatus.EXPIRED]: 'adminWatchdog.response.status.expired',
  [WatchdogBlockStatus.SKIPPED]: 'adminWatchdog.response.status.skipped',
};

export const WATCHDOG_SKIP_REASON_LABEL_KEYS: Readonly<Record<WatchdogSkipReason, string>> = {
  [WatchdogSkipReason.PROTECTED_NETWORK]: 'adminWatchdog.response.skip.protectedNetwork',
  [WatchdogSkipReason.OWN_ADDRESS]: 'adminWatchdog.response.skip.ownAddress',
  [WatchdogSkipReason.SEARCH_CRAWLER]: 'adminWatchdog.response.skip.searchCrawler',
  [WatchdogSkipReason.CRAWLER_RANGES_UNAVAILABLE]:
    'adminWatchdog.response.skip.crawlerListUnavailable',
  [WatchdogSkipReason.RECENT_ADMIN]: 'adminWatchdog.response.skip.recentAdmin',
  [WatchdogSkipReason.ADMIN_CHECK_UNAVAILABLE]: 'adminWatchdog.response.skip.adminCheckUnavailable',
  [WatchdogSkipReason.UNBLOCKED_BY_ADMIN]: 'adminWatchdog.response.skip.unblockedByAdmin',
  [WatchdogSkipReason.ACTIVE_CAP]: 'adminWatchdog.response.skip.activeCap',
  [WatchdogSkipReason.HOURLY_CAP]: 'adminWatchdog.response.skip.hourlyCap',
};

export const WATCHDOG_ENFORCEMENT_LABEL_KEYS: Readonly<Record<WatchdogEnforcement, string>> = {
  [WatchdogEnforcement.APPLIED]: 'adminWatchdog.response.enforcement.applied',
  [WatchdogEnforcement.WAITING]: 'adminWatchdog.response.enforcement.waiting',
  [WatchdogEnforcement.REFUSED]: 'adminWatchdog.response.enforcement.refused',
};

export const WATCHDOG_BLOCKER_STATE_LABEL_KEYS: Readonly<Record<WatchdogBlockerState, string>> = {
  [WatchdogBlockerState.OK]: 'adminWatchdog.response.helper.ok',
  [WatchdogBlockerState.MISSING]: 'adminWatchdog.response.helper.missing',
  [WatchdogBlockerState.STALE]: 'adminWatchdog.response.helper.stale',
  [WatchdogBlockerState.JAIL_MISSING]: 'adminWatchdog.response.helper.jailMissing',
  [WatchdogBlockerState.FAILING]: 'adminWatchdog.response.helper.failing',
};

export const WATCHDOG_AI_ASSESSMENT_LABEL_KEYS: Readonly<Record<WatchdogAiAssessment, string>> = {
  [WatchdogAiAssessment.LIKELY_REAL]: 'adminWatchdog.ai.assessment.likelyReal',
  [WatchdogAiAssessment.LIKELY_FALSE_POSITIVE]: 'adminWatchdog.ai.assessment.likelyFalsePositive',
  [WatchdogAiAssessment.UNCLEAR]: 'adminWatchdog.ai.assessment.unclear',
};

export const WATCHDOG_AI_FAILURE_LABEL_KEYS: Readonly<Record<WatchdogAiFailure, string>> = {
  [WatchdogAiFailure.CONNECTOR_UNAVAILABLE]: 'adminWatchdog.ai.failure.connectorUnavailable',
  [WatchdogAiFailure.MODEL_UNREACHABLE]: 'adminWatchdog.ai.failure.modelUnreachable',
  [WatchdogAiFailure.MODEL_REFUSED]: 'adminWatchdog.ai.failure.modelRefused',
  [WatchdogAiFailure.UNREADABLE_REPLY]: 'adminWatchdog.ai.failure.unreadableReply',
};

/** The refusal codes of `POST /admin/watchdog/ai/settings` that have their own sentence. */
export const WATCHDOG_AI_SAVE_ERROR_LABEL_KEYS: ReadonlyMap<string, string> = new Map([
  ['AI_MODEL_UNKNOWN', 'adminWatchdog.ai.error.modelUnknown'],
  ['AI_CATALOG_UNAVAILABLE', 'adminWatchdog.ai.error.catalogUnavailable'],
]);
