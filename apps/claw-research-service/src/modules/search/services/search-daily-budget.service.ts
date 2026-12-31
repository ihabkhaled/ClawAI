import { Injectable, Logger, Optional } from '@nestjs/common';
import { CachedSettingsReader } from '@claw/shared-settings';

import {
  SEARCH_DAILY_KEY_PREFIX,
  SEARCH_DAILY_KEY_TTL_SECONDS,
  SEARCH_REDIS_TIMEOUT_MS,
  SERPAPI_DAILY_KEY_PREFIX,
} from '../../../common/constants/search.constants';
import { SearchProviderKind } from '../../../common/enums/search-provider-kind.enum';
import { describeErrorForLog } from '../../../common/utilities/describe-fetch-failure.utility';
import { RedisService } from '../../../infrastructure/redis/redis.service';
import { researchSettingsRegistry } from '../../tunable-settings/settings/research.settings';
import { readResearchSetting } from '../../tunable-settings/utilities/research-tunables.utility';
import { isPaidSearchProvider, searchVendorOf } from '../utilities/paid-search-provider.utility';
import type { BilledProviderRow } from '../types/search-provider-selection.types';

/**
 * How many paid searches all replicas together may still send today (UTC). Every paid vendor has its own counter:
 * SerpAPI under `research.search.serpApiDailyCallCap`, every other one under `research.search.paidProviderDailyCallCap`.
 * A vendor counts per account, so its rows share the counter. A counter that cannot be read refuses: the free
 * providers still answer, and paid money is never spent blind.
 */
@Injectable()
export class SearchDailyBudgetService {
  private readonly logger = new Logger(SearchDailyBudgetService.name);

  constructor(
    private readonly redis: RedisService,
    @Optional() private readonly settings?: CachedSettingsReader,
  ) {}

  /** Takes `calls` billed calls from the vendor's budget for today, all or none. A free provider takes nothing. */
  async tryTake(provider: BilledProviderRow, now: Date = new Date(), calls = 1): Promise<boolean> {
    if (!isPaidSearchProvider(provider)) {
      return true;
    }
    const serpApi = String(provider.kind) === String(SearchProviderKind.SERPAPI);
    const { serpApiDailyCallCap, paidProviderDailyCallCap } = researchSettingsRegistry.settings;
    const cap = readResearchSetting(
      this.settings,
      serpApi ? serpApiDailyCallCap : paidProviderDailyCallCap,
    );
    const prefix = serpApi
      ? SERPAPI_DAILY_KEY_PREFIX
      : `${SEARCH_DAILY_KEY_PREFIX}${searchVendorOf(provider)}:`;
    const key = `${prefix}${now.toISOString().slice(0, 10)}`;
    try {
      const used = await this.add(key, calls);
      if (used <= cap) {
        return true;
      }
      // Given back, so the counter stays the number of calls sent and a raised cap works the same day.
      await this.add(key, -calls);
      return false;
    } catch (error) {
      this.logger.warn(`search.daily_budget_unreadable ${describeErrorForLog(error)}`);
      return false;
    }
  }

  private add(key: string, delta: number): Promise<number> {
    return this.redis.addToCounterBounded(
      key,
      delta,
      SEARCH_DAILY_KEY_TTL_SECONDS,
      SEARCH_REDIS_TIMEOUT_MS,
    );
  }
}
