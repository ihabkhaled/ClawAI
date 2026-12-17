import { Injectable } from '@nestjs/common';

import { utcDayStart } from '../../governance/utilities/spend-cost.utility';
import { DeepVendorSpendSource } from '../enums/deep-vendor-spend-source.enum';
import { VendorDaySpendPort } from '../ports/vendor-day-spend.port';
import { ResearchJobDashboardRepository } from '../repositories/research-job-dashboard.repository';
import type { DeepVendorDaySpend } from '../types/deep-dashboard.types';

/**
 * Today's vendor spend from the jobs' own ledger. The daily cap is not known here (it is a setting of the vendor
 * read slice), so it is null until that slice provides a live `VendorDaySpendPort`.
 */
@Injectable()
export class DeepVendorLedgerSpendService extends VendorDaySpendPort {
  constructor(private readonly jobs: ResearchJobDashboardRepository) {
    super();
  }

  async today(now: Date): Promise<DeepVendorDaySpend> {
    return {
      spentMicroUsd: await this.jobs.vendorSpendSince(utcDayStart(now)),
      capMicroUsd: null,
      source: DeepVendorSpendSource.JOBS_LEDGER,
    };
  }
}
