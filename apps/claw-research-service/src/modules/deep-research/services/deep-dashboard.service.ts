import { Injectable } from '@nestjs/common';

import { utcDayStart, utcMonthStart } from '../../governance/utilities/spend-cost.utility';
import { DEEP_DASHBOARD_MS_PER_DAY } from '../constants/deep-dashboard.constants';
import { VendorDaySpendPort } from '../ports/vendor-day-spend.port';
import { ResearchJobDashboardRepository } from '../repositories/research-job-dashboard.repository';
import { ResearchJobRepository } from '../repositories/research-job.repository';
import { DeepResearchSettingsService } from './deep-research-settings.service';
import { buildOverview, toAdminJobRow } from '../utilities/deep-dashboard.utility';
import type { DeepAdminJobsQueryDto, DeepDashboardQueryDto } from '../dto/deep-dashboard.dto';
import type { DeepAdminJobsPage, DeepDashboardOverview } from '../types/deep-dashboard.types';

/** Admin only, read only: the overview of every user's Deep research jobs, and a paged table of their metadata. */
@Injectable()
export class DeepDashboardService {
  constructor(
    private readonly dashboard: ResearchJobDashboardRepository,
    private readonly jobs: ResearchJobRepository,
    private readonly settings: DeepResearchSettingsService,
    private readonly vendorSpend: VendorDaySpendPort,
  ) {}

  async overview(
    query: DeepDashboardQueryDto,
    now: Date = new Date(),
  ): Promise<DeepDashboardOverview> {
    const from = new Date(now.getTime() - query.days * DEEP_DASHBOARD_MS_PER_DAY);
    const [state, usage, queue, grouped, coverage, failed, routes, refunds, vendorToday] =
      await Promise.all([
        this.settings.current(),
        this.jobs.adminUsage(utcDayStart(now), utcMonthStart(now)),
        this.dashboard.queue(),
        this.dashboard.statusByPlan(from),
        this.dashboard.coverage(from),
        this.dashboard.failureReasons(from),
        this.dashboard.readRoutes(from),
        this.dashboard.refunds(from),
        this.vendorSpend.today(now),
      ]);
    return buildOverview(query.days, from, now, {
      settings: state.settings,
      usage,
      queue,
      grouped,
      coverage,
      failed,
      routes,
      refunds,
      vendorToday,
    });
  }

  async listJobs(query: DeepAdminJobsQueryDto, now: Date = new Date()): Promise<DeepAdminJobsPage> {
    const { rows, total } = await this.dashboard.listPage(query, now);
    return {
      data: rows.map((row) => toAdminJobRow(row)),
      meta: {
        total,
        page: query.page,
        limit: query.limit,
        totalPages: Math.max(1, Math.ceil(total / query.limit)),
      },
    };
  }
}
