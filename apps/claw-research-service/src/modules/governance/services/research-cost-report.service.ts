import { Injectable } from '@nestjs/common';

import { ResearchCostGroupBy } from '../enums/research-cost-group-by.enum';
import { ResearchThreadRefKind } from '../enums/research-thread-ref-kind.enum';
import { ResearchCostEntryRepository } from '../repositories/research-cost-entry.repository';
import {
  bySpend,
  reportSince,
  sumsOf,
  toThreadRow,
  toUserRow,
} from '../utilities/cost-report.utility';
import { hasAnyPrice } from '../utilities/spend-cost.utility';
import { ResearchGovernanceSettingsService } from './research-governance-settings.service';
import type {
  CostReport,
  CostReportRequest,
  ThreadCostRow,
  UserCostRow,
} from '../types/research-governance.types';

/** What research cost, per user or per Thread, over the last N UTC days. */
@Injectable()
export class ResearchCostReportService {
  constructor(
    private readonly entries: ResearchCostEntryRepository,
    private readonly settings: ResearchGovernanceSettingsService,
  ) {}

  async report(request: CostReportRequest): Promise<CostReport> {
    const since = reportSince(request.days, new Date());
    const byUser = request.groupBy === ResearchCostGroupBy.USER;
    const [totals, runs, deepRuns, { settings }, users, threads] = await Promise.all([
      this.entries.totalsSince(since),
      this.entries.countRunsSince(since, false),
      this.entries.countRunsSince(since, true),
      this.settings.current(),
      byUser ? this.userRows(since, request.limit) : Promise.resolve([]),
      byUser ? Promise.resolve([]) : this.threadRows(since, request.limit),
    ]);
    return {
      days: request.days,
      since: since.toISOString(),
      totals: { ...sumsOf(totals), runs, deepRuns },
      pricesSet: hasAnyPrice(settings.unitCosts),
      users,
      threads,
    };
  }

  private async userRows(since: Date, limit: number): Promise<UserCostRow[]> {
    const records = await this.entries.topUsers(since, limit);
    const ids = records.map((record) => record.ref ?? '');
    const [runs, deep] = await Promise.all([
      this.entries.runCountsByUser(since, ids, false),
      this.entries.runCountsByUser(since, ids, true),
    ]);
    return records.map((record) => toUserRow(record, runs, deep));
  }

  /** Chat threads and background jobs (Threads generation) in one list, dearest first. */
  private async threadRows(since: Date, limit: number): Promise<ThreadCostRow[]> {
    const [threads, jobs] = await Promise.all([
      this.entries.topThreads(since, limit),
      this.entries.topJobs(since, limit),
    ]);
    const threadIds = threads.map((record) => record.ref ?? '');
    const jobRefs = jobs.map((record) => record.ref ?? '');
    const [threadRuns, threadDeep, jobRuns, jobDeep] = await Promise.all([
      this.entries.runCountsByThread(since, threadIds, false),
      this.entries.runCountsByThread(since, threadIds, true),
      this.entries.runCountsByJob(since, jobRefs, false),
      this.entries.runCountsByJob(since, jobRefs, true),
    ]);
    return [
      ...threads.map((record) =>
        toThreadRow(ResearchThreadRefKind.CHAT_THREAD, record, threadRuns, threadDeep),
      ),
      ...jobs.map((record) => toThreadRow(ResearchThreadRefKind.JOB, record, jobRuns, jobDeep)),
    ]
      .sort(bySpend)
      .slice(0, limit);
  }
}
