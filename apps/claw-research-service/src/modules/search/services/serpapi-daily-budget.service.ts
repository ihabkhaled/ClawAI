import { Injectable, Logger, Optional } from '@nestjs/common';
import { CachedSettingsReader } from '@claw/shared-settings';

import {
  SEARCH_REDIS_TIMEOUT_MS,
  SERPAPI_DAILY_KEY_PREFIX,
  SERPAPI_DAILY_KEY_TTL_SECONDS,
} from '../../../common/constants/search.constants';
import { describeErrorForLog } from '../../../common/utilities/describe-fetch-failure.utility';
import { RedisService } from '../../../infrastructure/redis/redis.service';
import { researchSettingsRegistry } from '../../tunable-settings/settings/research.settings';
import { readResearchSetting } from '../../tunable-settings/utilities/research-tunables.utility';

/**
 * How many SerpAPI searches all replicas together may still send today (UTC): `research.search.serpApiDailyCallCap`.
 * The vendor counts per account, so every SerpAPI row shares the one counter. A counter that cannot be read refuses:
 * the other providers still answer, and a monthly quota is never spent blind.
 */
@Injectable()
export class SerpApiDailyBudgetService {
  private readonly logger = new Logger(SerpApiDailyBudgetService.name);

  constructor(
    private readonly redis: RedisService,
    @Optional() private readonly settings?: CachedSettingsReader,
  ) {}

  /** Takes one call from today's budget; false when none is left. */
  async tryTake(now: Date = new Date()): Promise<boolean> {
    const cap = readResearchSetting(
      this.settings,
      researchSettingsRegistry.settings.serpApiDailyCallCap,
    );
    try {
      const used = await this.redis.addToCounterBounded(
        `${SERPAPI_DAILY_KEY_PREFIX}${now.toISOString().slice(0, 10)}`,
        1,
        SERPAPI_DAILY_KEY_TTL_SECONDS,
        SEARCH_REDIS_TIMEOUT_MS,
      );
      return used <= cap;
    } catch (error) {
      this.logger.warn(`search.serpapi_budget_unreadable ${describeErrorForLog(error)}`);
      return false;
    }
  }
}
