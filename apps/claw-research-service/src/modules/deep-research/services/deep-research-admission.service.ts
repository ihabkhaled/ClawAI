import { Injectable, Logger } from '@nestjs/common';

import { BusinessException } from '../../../common/errors/business.exception';
import { ResearchGovernanceSettingsService } from '../../governance/services/research-governance-settings.service';
import {
  hasAnyPrice,
  utcDayStart,
  utcMonthStart,
} from '../../governance/utilities/spend-cost.utility';
import {
  DEEP_JOB_REFUSAL_CODE_PREFIX,
  DEEP_JOB_REFUSAL_MESSAGE_KEY,
  DEEP_JOB_TTL_MS,
} from '../constants/deep-research.constants';
import { DeepJobRefusal } from '../enums/deep-job-refusal.enum';
import { ResearchJobRepository } from '../repositories/research-job.repository';
import {
  accessRefusalOf,
  allowingPlanOf,
  effectiveCaps,
  loadRefusalOf,
  reserveFor,
} from '../utilities/deep-job-admission.utility';
import { refusalStatusOf } from '../utilities/deep-job-refusal.utility';
import { initialPlanState } from '../utilities/deep-job-query-planner.utility';
import { toJobView } from '../utilities/deep-job-view.utility';
import { DeepResearchFactsService } from './deep-research-facts.service';
import { DeepResearchSettingsService } from './deep-research-settings.service';
import type { StartDeepJobDto } from '../dto/deep-job.dto';
import type {
  DeepJobAdmissionContext,
  DeepJobAdmissionInput,
  DeepJobEligibility,
  DeepJobOpenInput,
  DeepJobUsage,
  DeepJobUsageWindow,
  DeepJobView,
} from '../types/deep-research.types';

/** Whether a user may start a background research job, and starting it. */
@Injectable()
export class DeepResearchAdmissionService {
  private readonly logger = new Logger(DeepResearchAdmissionService.name);

  constructor(
    private readonly settings: DeepResearchSettingsService,
    private readonly facts: DeepResearchFactsService,
    private readonly governance: ResearchGovernanceSettingsService,
    private readonly jobs: ResearchJobRepository,
  ) {}

  /** What the start page shows. Reads only. */
  async eligibility(userId: string, now: Date = new Date()): Promise<DeepJobEligibility> {
    const context = await this.contextOf(userId);
    const caps = effectiveCaps(context.settings, context.facts.isAdmin ? null : context.plan, {});
    const usage = await this.jobs.usage(this.windowOf(userId, now));
    const reserve = reserveFor(caps, context.prices);
    const reason =
      accessRefusalOf(context.settings, context.facts, context.plan) ??
      loadRefusalOf(this.admissionOf(context, usage, reserve));
    const visible = accessRefusalOf(context.settings, context.facts, context.plan) === null;
    return {
      available: reason === null,
      reason,
      caps: visible ? caps : null,
      monthlyJobs: context.facts.isAdmin ? null : (context.plan?.monthlyJobs ?? 0),
      jobsUsedThisMonth: usage.userMonthJobs,
      estimatedMaxCostMicroUsd: visible ? reserve : 0,
      pricesSet: hasAnyPrice(context.prices),
    };
  }

  /** Only a person asking starts a job: there is no internal or model-callable route. */
  async start(userId: string, dto: StartDeepJobDto, now: Date = new Date()): Promise<DeepJobView> {
    const context = await this.contextOf(userId);
    const refused = accessRefusalOf(context.settings, context.facts, context.plan);
    if (refused !== null) {
      throw this.refusal(refused);
    }
    const input = this.openInput(userId, dto, context, now);
    const result = await this.jobs.openLocked(this.windowOf(userId, now), (usage) => {
      const busy = loadRefusalOf(this.admissionOf(context, usage, input.reserveMicroUsd));
      return busy === null ? { refusal: null, input } : { refusal: busy };
    });
    if (result.job === null) {
      throw this.refusal(result.refusal);
    }
    this.logger.log(
      `research.deep started job=${result.job.id} plan=${input.planSlug ?? 'none'} ` +
        `maxQueries=${String(input.caps.maxQueries)} maxPages=${String(input.caps.maxPages)} ` +
        `maxMinutes=${String(input.caps.maxMinutes)} reserveMicroUsd=${String(input.reserveMicroUsd)}`,
    );
    return toJobView(result.job, now);
  }

  private openInput(
    userId: string,
    dto: StartDeepJobDto,
    context: DeepJobAdmissionContext,
    now: Date,
  ): DeepJobOpenInput {
    const caps = effectiveCaps(context.settings, context.facts.isAdmin ? null : context.plan, dto);
    const questions = dto.questions ?? [];
    return {
      userId,
      topic: dto.topic,
      questions,
      threadId: dto.threadId ?? null,
      planSlug: context.facts.planSlug,
      caps,
      reserveMicroUsd: reserveFor(caps, context.prices),
      planState: initialPlanState({ topic: dto.topic, questions }),
      now,
      expiresAt: new Date(now.getTime() + DEEP_JOB_TTL_MS),
    };
  }

  private async contextOf(userId: string): Promise<DeepJobAdmissionContext> {
    const [{ settings, plans }, facts, governance] = await Promise.all([
      this.settings.current(),
      this.facts.of(userId),
      this.governance.current(),
    ]);
    const research = governance.plans.find((plan) => plan.planSlug === facts.planSlug);
    return {
      settings,
      facts,
      plan: allowingPlanOf(facts, plans),
      prices: governance.settings.unitCosts,
      userBudgetMicroUsd: research?.monthlyBudgetMicroUsd ?? null,
    };
  }

  private admissionOf(
    context: DeepJobAdmissionContext,
    usage: DeepJobUsage,
    reserveMicroUsd: number,
  ): DeepJobAdmissionInput {
    const { settings, facts, plan, userBudgetMicroUsd } = context;
    return { settings, facts, plan, usage, reserveMicroUsd, userBudgetMicroUsd };
  }

  private windowOf(userId: string, now: Date): DeepJobUsageWindow {
    return { userId, dayStart: utcDayStart(now), monthStart: utcMonthStart(now) };
  }

  private refusal(reason: DeepJobRefusal): BusinessException {
    return new BusinessException(
      DEEP_JOB_REFUSAL_MESSAGE_KEY,
      `${DEEP_JOB_REFUSAL_CODE_PREFIX}${reason}`,
      refusalStatusOf(reason),
    );
  }
}
