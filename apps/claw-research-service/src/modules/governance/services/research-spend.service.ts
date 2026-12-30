import { AsyncLocalStorage } from 'node:async_hooks';

import { Injectable, Logger, Optional } from '@nestjs/common';

import { ResearchMetricsService } from '../../metrics/services/research-metrics.service';
import { ResearchCostEntryRepository } from '../repositories/research-cost-entry.repository';
import {
  directLedgerKey,
  totalsOf,
  unitCostOf,
  utcDayStart,
} from '../utilities/spend-cost.utility';
import { ResearchGovernanceSettingsService } from './research-governance-settings.service';
import { ResearchSpendKind } from '../enums/research-spend-kind.enum';
import type {
  SpendScope,
  SpendTotals,
  SpendUnit,
  UnitCosts,
} from '../types/research-governance.types';

/**
 * The one place research-service counts what a metered call consumed. A call
 * made while a research run is executing is added to that run (an async-local
 * scope, so the fetch and search code pass nothing along); any other call goes
 * to the user's row for the day. Recording never throws and never delays the
 * call it counts.
 */
@Injectable()
export class ResearchSpendService {
  private readonly logger = new Logger(ResearchSpendService.name);
  private readonly scope = new AsyncLocalStorage<SpendScope>();
  private readonly ledgerPaid = new AsyncLocalStorage<boolean>();

  constructor(
    private readonly settings: ResearchGovernanceSettingsService,
    private readonly entries: ResearchCostEntryRepository,
    @Optional() private readonly metrics?: ResearchMetricsService,
  ) {}

  runInScope<T>(scope: SpendScope, work: () => Promise<T>): Promise<T> {
    return this.scope.run(scope, work);
  }

  /**
   * Runs calls whose money a job's own charge ledger books (Deep research): the run still counts them, at no cost
   * here, so the same money is never added to the job twice. Metrics still see the real price.
   */
  runOnLedger<T>(work: () => T): T {
    return this.ledgerPaid.run(true, work);
  }

  /** `units` calls of one kind that DELIVERED (the ones the plan allowance consumed). */
  record(
    userId: string,
    kind: ResearchSpendKind,
    units: number,
    providerKind: string | null = null,
    /** What one call of this row costs, when the row sets a price: used instead of the kind's platform-wide price. */
    costMicroUsdPerCall: number | null = null,
  ): void {
    if (units <= 0) {
      return;
    }
    this.add(userId, {
      kind,
      units,
      providerKind,
      ...(costMicroUsdPerCall === null ? {} : { costMicroUsd: units * costMicroUsdPerCall }),
    });
  }

  /**
   * A cost that was measured or estimated by the caller (a vendor read, or a search row's own price on top of its kind price).
   * It counts no unit of the plan allowance: only money.
   */
  recordCost(
    userId: string,
    kind: ResearchSpendKind,
    costMicroUsd: number,
    providerKind: string | null = null,
  ): void {
    if (costMicroUsd <= 0) {
      return;
    }
    this.add(userId, { kind, units: 0, providerKind, costMicroUsd });
  }

  /** A call of the running request that was paid from the user's credit. */
  notePaid(userId: string, costMicroUsd: number): void {
    const active = this.scope.getStore();
    if (active?.userId === userId && !active.closed) {
      active.paidMicroUsd = (active.paidMicroUsd ?? 0) + costMicroUsd;
    }
  }

  /** One speech-to-text job: the seconds read and what the provider billed the platform. */
  recordMedia(userId: string, seconds: number, costMicroUsd: number): void {
    this.add(userId, {
      kind: ResearchSpendKind.MEDIA,
      units: seconds,
      providerKind: null,
      costMicroUsd,
    });
  }

  private add(userId: string, unit: SpendUnit): void {
    const active = this.scope.getStore();
    const tallied = this.ledgerPaid.getStore() === true ? { ...unit, costMicroUsd: 0 } : unit;
    // A fetch that outlives the page phase still runs in the run's context: once the row is
    // totalled, its unit belongs to the day row.
    if (active?.userId === userId && !active.closed) {
      active.tally.push(tallied);
    } else {
      void this.recordDirect(userId, tallied);
    }
    void this.count(unit);
  }

  /** What a set of units comes to at today's prices. */
  async totalsFor(units: readonly SpendUnit[]): Promise<SpendTotals> {
    return totalsOf(units, await this.prices());
  }

  /** Adds spend that has no run row to the user's row for the day. Never throws. */
  async addToDayRow(userId: string, totals: SpendTotals): Promise<void> {
    try {
      const day = utcDayStart(new Date());
      await this.entries.addDirect({
        ledgerKey: directLedgerKey(userId, day),
        userId,
        startedAt: day,
        ...totals,
      });
    } catch (error) {
      this.logger.warn(
        `research.cost direct entry not written searches=${String(totals.searchCalls)} ` +
          `platforms=${String(totals.platformCalls)} fetches=${String(totals.pageFetches)} ` +
          `extracts=${String(totals.pageExtracts)} mediaSeconds=${String(totals.mediaSeconds)}: ` +
          `${error instanceof Error ? error.message : 'unknown'}`,
      );
    }
  }

  private async recordDirect(userId: string, unit: SpendUnit): Promise<void> {
    await this.addToDayRow(userId, totalsOf([unit], await this.prices()));
  }

  private async count(unit: SpendUnit): Promise<void> {
    const cost = unitCostOf(unit, await this.prices());
    this.metrics?.recordUnits(unit.kind, unit.units, cost);
  }

  private async prices(): Promise<UnitCosts> {
    return (await this.settings.current()).settings.unitCosts;
  }
}
