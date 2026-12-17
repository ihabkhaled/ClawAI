import {
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  type OnModuleDestroy,
  Optional,
} from '@nestjs/common';
import { CachedSettingsReader } from '@claw/shared-settings';

import { SearchProviderAuditEvent } from '../../../common/enums/search-provider-audit-event.enum';
import { describeErrorForLog } from '../../../common/utilities/describe-fetch-failure.utility';
import { currentRoleRunsApiLoops } from '../../../common/utilities/research-role.utility';
import { researchSettingsRegistry } from '../../tunable-settings/settings/research.settings';
import { readResearchSetting } from '../../tunable-settings/utilities/research-tunables.utility';
import { SearchAdapterFactory } from '../adapters/search-adapter.factory';
import {
  CREDIT_OUT_VALIDATION_ERROR,
  CREDIT_RECHECK_MS_PER_MINUTE,
  CREDIT_RECHECK_TICK_MS,
  SEARCH_PROVIDER_SYSTEM_ACTOR,
} from '../constants/search-provider-audit.constants';
import { SearchProviderRepository } from '../repositories/search-provider.repository';
import { SearchProviderAuditService } from './search-provider-audit.service';
import { SearchProviderHealthService } from './search-provider-health.service';
import { SearchProviderService } from './search-provider.service';
import type { SearchProvider } from '../../../generated/prisma';

/**
 * Brings a row back by itself when its vendor is no longer empty (a monthly quota that reset, an account topped up
 * without anyone pressing the button). Every `research.search.creditRecheckMinutes` one test call goes to each marked
 * row; a healthy answer clears the mark, anything else leaves it. The claim re-stamps the mark first, so several
 * processes never test one row twice in an interval and a row that is still empty is not tried again before the next
 * interval. No new notice: the admins were told once when the row ran out. 0 turns the recheck off.
 */
@Injectable()
export class SearchProviderCreditRecheckService implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger(SearchProviderCreditRecheckService.name);
  private timer: NodeJS.Timeout | null = null;
  private stopping = false;

  constructor(
    private readonly providers: SearchProviderRepository,
    private readonly service: SearchProviderService,
    private readonly adapters: SearchAdapterFactory,
    private readonly health: SearchProviderHealthService,
    private readonly audit: SearchProviderAuditService,
    @Optional() private readonly settings?: CachedSettingsReader,
  ) {}

  onApplicationBootstrap(): void {
    if (!currentRoleRunsApiLoops()) {
      return;
    }
    this.schedule();
  }

  onModuleDestroy(): void {
    this.stopping = true;
    if (this.timer !== null) {
      clearTimeout(this.timer);
      this.timer = null;
    }
  }

  /** One round; public so a test can run it without the timer. Returns how many rows came back. Never throws. */
  async runOnce(now: Date = new Date()): Promise<number> {
    const minutes = readResearchSetting(
      this.settings,
      researchSettingsRegistry.settings.creditRecheckMinutes,
    );
    if (minutes <= 0) {
      return 0;
    }
    let recovered = 0;
    try {
      const due = await this.providers.claimCreditRechecks(
        new Date(now.getTime() - minutes * CREDIT_RECHECK_MS_PER_MINUTE),
        now,
      );
      for (const row of due) {
        recovered += (await this.recheck(row)) ? 1 : 0;
      }
    } catch (error) {
      this.logger.warn(`search_provider.credit_recheck_failed ${describeErrorForLog(error)}`);
    }
    return recovered;
  }

  private async recheck(row: SearchProvider): Promise<boolean> {
    try {
      const context = await this.service.buildContext(row);
      const result = await this.adapters.getAdapter(row.kind).healthCheck(context);
      if (!result.healthy) {
        return false;
      }
      const switchedOffForCredit =
        !row.enabled && row.validationError === CREDIT_OUT_VALIDATION_ERROR;
      await this.providers.update(row.id, {
        creditExhaustedAt: null,
        ...(switchedOffForCredit ? { enabled: true, validationError: null } : {}),
      });
      this.health.reset(row.id);
      this.audit.record(SearchProviderAuditEvent.CREDIT_CLEARED, SEARCH_PROVIDER_SYSTEM_ACTOR, {
        providerId: row.id,
        providerName: row.name,
      });
      return true;
    } catch (error) {
      this.logger.warn(
        `search_provider.credit_recheck_row_failed provider=${row.id} ${describeErrorForLog(error)}`,
      );
      return false;
    }
  }

  private schedule(): void {
    if (this.stopping) {
      return;
    }
    this.timer = setTimeout(() => {
      void this.runOnce().finally(() => {
        this.schedule();
      });
    }, CREDIT_RECHECK_TICK_MS);
    this.timer.unref();
  }
}
