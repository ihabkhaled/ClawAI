import { Inject, Injectable, Logger } from '@nestjs/common';
import { ENTITLEMENTS_ADAPTER, type EntitlementsAdapter } from '@claw/shared-entitlements';

import { RESEARCH_PLAN_LOOKUP_BUDGET_MS } from '../../../common/constants/research-run-budget.constants';
import { ResearchWorkflowKind } from '../../../common/enums/research-workflow-kind.enum';
import { waitAtMost } from '../../../common/utilities/wait-at-most.utility';
import {
  ALWAYS_ALLOWED_DEPTH,
  COST_HOLD_TTL_MS,
  DEEP_MIN_DEPTH,
  SAFE_MAX_DEPTH,
} from '../constants/research-governance.constants';
import { ResearchDepthLimitReason } from '../enums/research-depth-limit-reason.enum';
import { ResearchCostEntryRepository } from '../repositories/research-cost-entry.repository';
import { decideDepthCap, decideWithUsage } from '../utilities/depth-admission.utility';
import { runLedgerKey, utcMonthStart, worstCaseRunCost } from '../utilities/spend-cost.utility';
import { ResearchGovernanceSettingsService } from './research-governance-settings.service';
import type {
  DepthDecision,
  GovernanceSettings,
  OpenRunEntry,
  PlanDepthFacts,
  PlanLimit,
  ResearchAdmission,
  ResearchAdmissionInput,
} from '../types/research-governance.types';

/**
 * Decides the depth a research run really gets, before any call is spent, and
 * opens its ledger row. This is the one place the plan's research bounds are
 * enforced: every caller (chat, Threads, the admin run page) goes through
 * `ResearchManager.run`. It never fails a run: what it cannot check, it does not
 * allow beyond level 3.
 */
@Injectable()
export class ResearchAdmissionService {
  private readonly logger = new Logger(ResearchAdmissionService.name);

  constructor(
    private readonly settings: ResearchGovernanceSettingsService,
    private readonly entries: ResearchCostEntryRepository,
    @Inject(ENTITLEMENTS_ADAPTER) private readonly entitlements: EntitlementsAdapter,
  ) {}

  async admit(input: ResearchAdmissionInput): Promise<ResearchAdmission> {
    // A crawl has no depth: its budget is `maxPages`.
    const requested =
      input.dto.workflow === ResearchWorkflowKind.SITE_CRAWL ? null : (input.dto.depth ?? null);
    const { settings, plans } = await this.settings.current();
    if (requested === null || requested <= ALWAYS_ALLOWED_DEPTH) {
      return this.openUnchecked(
        input,
        requested,
        { depth: requested ?? 0, reason: null },
        null,
        settings,
      );
    }
    const facts = await this.planFacts(input.userId, plans);
    const capped = decideDepthCap(requested, facts, settings);
    return facts.isAdmin
      ? this.openUnchecked(input, requested, capped, facts.planSlug, settings)
      : this.openWithinMonth(input, requested, capped, facts, settings);
  }

  /** No monthly bound applies (a shallow run, a crawl, an admin): the row is written as is. */
  private async openUnchecked(
    input: ResearchAdmissionInput,
    requested: number | null,
    decision: DepthDecision,
    planSlug: string | null,
    settings: GovernanceSettings,
  ): Promise<ResearchAdmission> {
    const admission = this.admissionOf(input, requested, decision, planSlug, settings);
    try {
      await this.entries.createRun(this.entryOf(input, admission, 0));
      return admission;
    } catch (error) {
      this.warnLedger(input.runId, error);
      return this.withoutLedger(requested, decision, planSlug, settings);
    }
  }

  /** The monthly deep-run and money bounds, decided while the user's ledger is locked. */
  private async openWithinMonth(
    input: ResearchAdmissionInput,
    requested: number,
    capped: DepthDecision,
    facts: PlanDepthFacts,
    settings: GovernanceSettings,
  ): Promise<ResearchAdmission> {
    const worst = this.worstCase(capped.depth, settings);
    try {
      return await this.entries.openRunLocked(
        {
          userId: input.userId,
          monthStart: utcMonthStart(input.now),
          heldSince: new Date(input.now.getTime() - COST_HOLD_TTL_MS),
        },
        (usage) => {
          const bounded = decideWithUsage(capped.depth, facts.limit, usage, worst);
          const admission = this.admissionOf(
            input,
            requested,
            { depth: bounded.depth, reason: bounded.reason ?? capped.reason },
            facts.planSlug,
            settings,
          );
          const budgeted = (facts.limit?.monthlyBudgetMicroUsd ?? null) !== null;
          const holds = budgeted && bounded.depth >= DEEP_MIN_DEPTH;
          return { entry: this.entryOf(input, admission, holds ? worst : 0), result: admission };
        },
      );
    } catch (error) {
      this.warnLedger(input.runId, error);
      return this.withoutLedger(requested, capped, facts.planSlug, settings);
    }
  }

  /** With no ledger the monthly bounds cannot be checked, so no deep level is allowed. */
  private withoutLedger(
    requested: number | null,
    decision: DepthDecision,
    planSlug: string | null,
    settings: GovernanceSettings,
  ): ResearchAdmission {
    const lowered = requested !== null && decision.depth > SAFE_MAX_DEPTH;
    const depth = lowered ? SAFE_MAX_DEPTH : decision.depth;
    return {
      requestedDepth: requested,
      effectiveDepth: requested === null ? null : depth,
      reason: lowered ? ResearchDepthLimitReason.LEDGER_UNAVAILABLE : decision.reason,
      planSlug,
      level: requested === null ? null : (settings.levelBudgets.at(depth) ?? null),
      ledgerKey: null,
    };
  }

  private admissionOf(
    input: ResearchAdmissionInput,
    requested: number | null,
    decision: DepthDecision,
    planSlug: string | null,
    settings: GovernanceSettings,
  ): ResearchAdmission {
    return {
      requestedDepth: requested,
      effectiveDepth: requested === null ? null : decision.depth,
      reason: decision.reason,
      planSlug,
      level: requested === null ? null : (settings.levelBudgets.at(decision.depth) ?? null),
      ledgerKey: runLedgerKey(input.runId),
    };
  }

  private entryOf(
    input: ResearchAdmissionInput,
    admission: ResearchAdmission,
    heldMicroUsd: number,
  ): OpenRunEntry {
    const { dto } = input;
    return {
      ledgerKey: runLedgerKey(input.runId),
      userId: input.userId,
      runId: input.runId,
      threadId: dto.threadId ?? null,
      // Only kept when there is no chat thread: chat sends its thread id as the correlation id too.
      jobRef: dto.threadId === undefined ? (dto.correlationId ?? null) : null,
      planSlug: admission.planSlug,
      requestedDepth: admission.requestedDepth,
      effectiveDepth: admission.effectiveDepth,
      deep: (admission.effectiveDepth ?? 0) >= DEEP_MIN_DEPTH,
      heldMicroUsd,
      startedAt: input.now,
    };
  }

  private worstCase(depth: number, settings: GovernanceSettings): number {
    const level = settings.levelBudgets.at(depth);
    return level === undefined ? 0 : worstCaseRunCost(depth, level, settings.unitCosts);
  }

  private async planFacts(userId: string, plans: readonly PlanLimit[]): Promise<PlanDepthFacts> {
    try {
      const lookup = await waitAtMost(
        this.entitlements.getEntitlements(userId, { enforceTrial: false }),
        RESEARCH_PLAN_LOOKUP_BUDGET_MS,
      );
      if (!lookup.done) {
        throw new Error('plan lookup ran out of time');
      }
      const entitlements = lookup.value;
      const planSlug = entitlements.plan?.slug ?? null;
      return {
        readable: true,
        isAdmin: entitlements.isAdmin === true,
        planSlug,
        limit: plans.find((plan) => plan.planSlug === planSlug) ?? null,
      };
    } catch (error) {
      this.logger.warn(
        `research.governance plan unreadable: ${error instanceof Error ? error.message : 'unknown'}`,
      );
      return { readable: false, isAdmin: false, planSlug: null, limit: null };
    }
  }

  private warnLedger(runId: string, error: unknown): void {
    this.logger.warn(
      `research.cost ledger not written run=${runId}: ${error instanceof Error ? error.message : 'unknown'}`,
    );
  }
}
