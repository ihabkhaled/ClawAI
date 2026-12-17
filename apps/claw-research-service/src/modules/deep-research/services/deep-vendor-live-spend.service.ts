import { Injectable } from '@nestjs/common';

import { VendorReadSettingsService } from '../../vendor-read/services/vendor-read-settings.service';
import { VendorSpendService } from '../../vendor-read/services/vendor-spend.service';
import { DeepVendorSpendSource } from '../enums/deep-vendor-spend-source.enum';
import { VendorDaySpendPort } from '../ports/vendor-day-spend.port';
import type { DeepVendorDaySpend } from '../types/deep-dashboard.types';
import { DeepVendorLedgerSpendService } from './deep-vendor-ledger-spend.service';

/**
 * Today's vendor spend from the live counter every vendor read is held against, with the real daily cap. When the
 * counter cannot be read the jobs' own ledger answers with no cap: the dashboard shows a lower-confidence number,
 * never a zero.
 */
@Injectable()
export class DeepVendorLiveSpendService extends VendorDaySpendPort {
  constructor(
    private readonly spend: VendorSpendService,
    private readonly settings: VendorReadSettingsService,
    private readonly ledger: DeepVendorLedgerSpendService,
  ) {
    super();
  }

  async today(now: Date): Promise<DeepVendorDaySpend> {
    const live = await this.spend.daySpent();
    if (live === null) {
      return this.ledger.today(now);
    }
    return {
      spentMicroUsd: live,
      capMicroUsd: this.settings.caps().dayMicroUsd,
      source: DeepVendorSpendSource.LIVE_COUNTER,
    };
  }
}
