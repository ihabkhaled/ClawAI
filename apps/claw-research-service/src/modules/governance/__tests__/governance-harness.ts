import { type Mock, vi } from 'vitest';

import { SearchProviderKind } from '../../../common/enums/search-provider-kind.enum';
import { ResearchMetricsService } from '../../metrics/services/research-metrics.service';
import { ResearchAdmissionService } from '../services/research-admission.service';
import { ResearchGovernanceSettingsService } from '../services/research-governance-settings.service';
import { ResearchRunGovernorService } from '../services/research-run-governor.service';
import { ResearchSpendService } from '../services/research-spend.service';
import type { EntitlementsAdapter } from '@claw/shared-entitlements';
import type { ResearchGovernanceConfig, ResearchPlanLimit } from '../../../generated/prisma';
import type { ResearchCostEntryRepository } from '../repositories/research-cost-entry.repository';
import type { ResearchGovernanceConfigRepository } from '../repositories/research-governance-config.repository';
import type { ResearchPlanLimitRepository } from '../repositories/research-plan-limit.repository';
import type {
  CloseRunEntry,
  DirectSpendEntry,
  MonthlyUsage,
  MonthlyUsageWindow,
  OpenRunDecision,
  OpenRunEntry,
} from '../types/research-governance.types';

type GovernanceHarnessOptions = {
  config?: ResearchGovernanceConfig | null;
  plans?: ResearchPlanLimit[];
};

type GovernanceHarness = {
  ledger: FakeLedger;
  getEntitlements: Mock<() => Promise<{ isAdmin: boolean; plan: { slug: string } }>>;
  settings: ResearchGovernanceSettingsService;
  spend: ResearchSpendService;
  admission: ResearchAdmissionService;
  governor: ResearchRunGovernorService;
  metrics: ResearchMetricsService;
};

/** A ledger in memory with the same lock rule as the real one: one decision at a time per user. */
export class FakeLedger {
  readonly runs = new Map<string, OpenRunEntry & Partial<CloseRunEntry>>();
  readonly direct = new Map<string, DirectSpendEntry>();
  broken = false;
  private tail: Promise<unknown> = Promise.resolve();

  async createRun(entry: OpenRunEntry): Promise<void> {
    this.check();
    this.runs.set(entry.ledgerKey, { ...entry });
  }

  openRunLocked<T>(
    window: MonthlyUsageWindow,
    decide: (usage: MonthlyUsage) => OpenRunDecision<T>,
  ): Promise<T> {
    const next = this.tail.then(async () => {
      this.check();
      const mine = [...this.runs.values()].filter(
        (row) => row.userId === window.userId && row.startedAt >= window.monthStart,
      );
      const decision = decide({
        deepRuns: mine.filter((row) => row.deep && row.releaseDeep !== true).length,
        spentMicroUsd: mine.reduce((sum, row) => sum + (row.costMicroUsd ?? 0), 0),
        heldMicroUsd: mine.reduce(
          (sum, row) => sum + (row.completedAt === undefined ? row.heldMicroUsd : 0),
          0,
        ),
      });
      this.runs.set(decision.entry.ledgerKey, { ...decision.entry });
      return decision.result;
    });
    this.tail = next.catch(() => {});
    return next;
  }

  async closeRun(entry: CloseRunEntry): Promise<void> {
    this.check();
    const row = this.runs.get(entry.ledgerKey);
    if (row !== undefined) {
      this.runs.set(entry.ledgerKey, { ...row, ...entry });
    }
  }

  async addDirect(entry: DirectSpendEntry): Promise<void> {
    this.check();
    const existing = this.direct.get(entry.ledgerKey);
    this.direct.set(
      entry.ledgerKey,
      existing === undefined
        ? entry
        : {
            ...existing,
            searchCalls: existing.searchCalls + entry.searchCalls,
            pageFetches: existing.pageFetches + entry.pageFetches,
            costMicroUsd: existing.costMicroUsd + entry.costMicroUsd,
          },
    );
  }

  private check(): void {
    if (this.broken) {
      throw new Error('ledger down');
    }
  }
}

export const planRow = (patch: Partial<ResearchPlanLimit> = {}): ResearchPlanLimit => ({
  planSlug: 'pro',
  maxDepth: 4,
  monthlyDeepRuns: 2,
  monthlyBudgetMicroUsd: null,
  monthlyMediaMinutes: 0,
  updatedBy: null,
  createdAt: new Date(0),
  updatedAt: new Date(0),
  ...patch,
});

export const configRow = (
  patch: Partial<ResearchGovernanceConfig> = {},
): ResearchGovernanceConfig => ({
  id: 'default',
  level5Enabled: false,
  fallbackMaxDepth: 3,
  mediaTranscriptionEnabled: true,
  platformContentEnabled: true,
  claimCheckDailyCapMicroUsd: 1_000_000,
  levelBudgets: null,
  unitCosts: {
    search: { [SearchProviderKind.TAVILY]: 8000, [SearchProviderKind.SERPAPI]: 10_000 },
    platformCall: 0,
    pageFetch: 100,
    pageExtract: 10,
  },
  updatedBy: null,
  updatedAt: new Date(0),
  ...patch,
});

export function buildGovernance(options: GovernanceHarnessOptions = {}): GovernanceHarness {
  const ledger = new FakeLedger();
  const getEntitlements = vi.fn(async () => ({ isAdmin: false, plan: { slug: 'pro' } }));
  const settings = new ResearchGovernanceSettingsService(
    {
      find: vi.fn(async () => (options.config === undefined ? configRow() : options.config)),
      upsert: vi.fn(),
    } as unknown as ResearchGovernanceConfigRepository,
    {
      list: vi.fn(async () => options.plans ?? [planRow()]),
    } as unknown as ResearchPlanLimitRepository,
  );
  const entries = ledger as unknown as ResearchCostEntryRepository;
  const metrics = new ResearchMetricsService();
  const spend = new ResearchSpendService(settings, entries, metrics);
  const admission = new ResearchAdmissionService(settings, entries, {
    getEntitlements,
  } as unknown as EntitlementsAdapter);
  const governor = new ResearchRunGovernorService(admission, spend, settings, entries, metrics);
  return { ledger, getEntitlements, settings, spend, admission, governor, metrics };
}
