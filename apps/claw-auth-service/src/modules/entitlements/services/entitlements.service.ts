import { HttpStatus, Injectable, Logger } from '@nestjs/common';
import { CachedSettingsReader } from '@claw/shared-settings';
import { UserRole } from '@claw/shared-types';
import { BusinessException, EntityNotFoundException } from '../../../common/errors';
import { CreditFallbackMode, PlanModelAccessMode } from '../../../generated/prisma';
import { AuthRepository } from '../../auth/repositories/auth.repository';
import { RolesService } from '../../roles/services/roles.service';
import { PlansRepository } from '../../plans/repositories/plans.repository';
import { PlanAffordabilityService } from '../../plans/services/plan-affordability.service';
import { type CreditModelAccess } from '../../plans/types/plan-affordability.types';
import { type ActiveTrialState, type PlanWithAccess } from '../../plans/types/plans.types';
import { CreditWalletService } from '../../credit/services/credit-wallet.service';
import { boughtCreditMicroUsd } from '../../credit/utilities/bought-credit.utility';
import { SystemSettingService } from '../../system-settings/services/system-setting.service';
import { QuotaService } from '../../quota/services/quota.service';
import { type JobHoldLimits } from '../../quota/types/quota.types';
import { authSettingsRegistry } from '../../tunable-settings/settings/auth.settings';
import { type PaygWalletFacts, type UserEntitlements } from '../types/entitlements.types';
import { NO_PAYG_WALLET } from '../constants/payg-wallet.constants';
import { toPaygWalletFigures } from '../utilities/payg-wallet-figures.utility';
import {
  ADMIN_ENTITLEMENT_PLAN,
  ADMIN_FEATURE_ACCESS,
  NO_PLAN_FEATURE_ACCESS,
} from '../constants/admin-entitlements.constants';
import { toFeatureAccessMap } from '../../plans/utilities/plan-feature-access.utility';
import {
  pickAllowedModelAccess,
  pickDeepResearchAllowance,
  pickThreadAllowance,
  resolveFreeCreditCeiling,
  switchedOffModelKeys,
} from '../utilities/entitlement-projection.utility';
import { isTrialOver } from '../../plans/utilities/trial-over.utility';
import { isCreditChargingOn } from '../../credit/utilities/credit-metering.utility';
import { planMoneyLimitMicroUsd } from '../../credit/utilities/plan-money-limit.utility';

@Injectable()
export class EntitlementsService {
  private readonly logger = new Logger(EntitlementsService.name);

  constructor(
    private readonly authRepository: AuthRepository,
    private readonly rolesService: RolesService,
    private readonly plansRepository: PlansRepository,
    private readonly quotaService: QuotaService,
    private readonly creditWallets: CreditWalletService,
    private readonly settings: SystemSettingService,
    private readonly tunables: CachedSettingsReader,
    private readonly affordability: PlanAffordabilityService,
  ) {}

  // Aggregates role permissions + plan + model access + quota for a user.
  // ADMIN is unrestricted: full permissions, unlimited quota, no model gate.
  async getForUser(userId: string): Promise<UserEntitlements> {
    const user = await this.authRepository.findUserById(userId);
    if (!user) {
      throw new EntityNotFoundException('User', userId);
    }
    this.logger.debug(`getForUser: resolving entitlements for ${userId}`);

    const isAdmin = user.role === UserRole.ADMIN;
    const trial = isAdmin ? null : await this.plansRepository.findActiveTrialState(userId);
    const permissions = await this.rolesService.resolvePermissionsForUser(user.roleId, user.role);
    const plan = isAdmin ? null : await this.resolvePlan(userId, user.activePlanId);

    const quota = await this.resolveQuota(userId, isAdmin, plan);
    const modelAccess = pickAllowedModelAccess(plan);
    const wallet = isAdmin ? NO_PAYG_WALLET : await this.resolvePaygWallet(userId);

    return {
      userId,
      role: user.role,
      isAdmin,
      permissions,
      plan: this.resolveEntitlementPlan(isAdmin, plan, trial),
      featureAccess: this.resolvePlanFeatureAccess(isAdmin, plan),
      modelAccessMode: this.resolveModelAccessMode(isAdmin, plan?.modelAccessMode),
      allowedCostClasses: isAdmin
        ? []
        : ((plan?.allowedCostClasses ?? []) as UserEntitlements['allowedCostClasses']),
      ...(await this.creditModelAccess(userId, plan)),
      hasPaygCredit: wallet.hasPaygCredit,
      paygWallet: wallet.paygWallet,
      creditFallbackMode: user.creditFallbackMode ?? CreditFallbackMode.FALLBACK,
      freeCreditMaxModelOutputMicroUsd: resolveFreeCreditCeiling(isAdmin, plan),
      allowedModels: modelAccess.map((m) => ({
        provider: m.provider,
        model: m.model,
        isAllowed: m.isAllowed,
        allowAsPrimary: m.allowAsPrimary,
        allowAsFallback: m.allowAsFallback,
        allowAsJudge: m.allowAsJudge,
        allowInCompare: m.allowInCompare,
        dailyTokenLimitOverride: m.dailyTokenLimitOverride,
      })),
      allowedProviders: [...new Set(modelAccess.map((m) => m.provider))],
      quota,
    };
  }

  /**
   * What the plan's model credit plus the user's unspent bought credit hides and opens (ADR-350). An administrator
   * has no plan here, so nothing is ever hidden from one. A model switched off on the plan is hidden too, whatever
   * credit was bought: a hidden key wins over an unlocked one.
   */
  private async creditModelAccess(
    userId: string,
    plan: PlanWithAccess | null,
  ): Promise<CreditModelAccess> {
    if (plan === null) {
      return { hiddenModels: [], creditUnlockedModels: [] };
    }
    const access = await this.affordability.accessFor(plan, () => this.readBoughtCredit(userId));
    return {
      ...access,
      hiddenModels: [...new Set([...access.hiddenModels, ...switchedOffModelKeys(plan)])],
    };
  }

  private async resolveQuota(
    userId: string,
    isAdmin: boolean,
    plan: PlanWithAccess | null,
  ): Promise<UserEntitlements['quota']> {
    if (isAdmin) {
      return {
        dailyLimit: 0,
        used: 0,
        remaining: 0,
        windows: [],
        unlimited: true,
        adminBypass: true,
      };
    }
    // Two limits, whichever comes first (REQ-QUOTA-001). Only the yes/no of the money one is published, and
    // it is yes only when the user has no bought credit left to continue on.
    const [snapshot, providerCostReached] = await Promise.all([
      this.quotaService.getSnapshot(userId, {
        daily: plan?.dailyTokenQuota ?? 0,
        weekly: plan?.weeklyTokenQuota ?? null,
        monthly: plan?.monthlyTokenQuota ?? null,
      }),
      this.isMoneyLimitBlocking(userId, planMoneyLimitMicroUsd(plan)),
    ]);
    return {
      ...snapshot,
      providerCostReached,
      ...(await this.boughtCreditFlag(userId, plan)),
      unlimited: false,
      adminBypass: false,
    };
  }

  /**
   * `boughtCreditContinues` when bought credit pays past the token windows, else nothing, so a user without
   * charging or without bought credit reads exactly what they read before. The Free plan is included.
   */
  private async boughtCreditFlag(
    userId: string,
    plan: PlanWithAccess | null,
  ): Promise<{ boughtCreditContinues?: true }> {
    return plan !== null && (await this.hasBoughtCredit(userId))
      ? { boughtCreditContinues: true }
      : {};
  }

  /** The plan's monthly money limit is reached AND no bought credit can pay past it. */
  private async isMoneyLimitBlocking(userId: string, ceiling: bigint | null): Promise<boolean> {
    return (await this.quotaService.isProviderCostReached(userId, ceiling))
      ? !(await this.hasBoughtCredit(userId))
      : false;
  }

  private async hasBoughtCredit(userId: string): Promise<boolean> {
    return (await this.readBoughtCredit(userId)) > 0n;
  }

  // Fails closed: with metering off nothing can be charged, and an unreadable wallet unlocks nothing.
  private async readBoughtCredit(userId: string): Promise<bigint> {
    try {
      if (!(await isCreditChargingOn(this.settings, userId))) {
        return 0n;
      }
      const { wallet } = await this.creditWallets.getBalances(userId);
      return boughtCreditMicroUsd(wallet);
    } catch (error) {
      this.logger.warn(
        `readBoughtCredit: wallet unavailable for ${userId}: ${error instanceof Error ? error.message : 'unknown'}`,
      );
      return 0n;
    }
  }

  // Spendable PAYG credit with metering on, and the two wallet figures the AUTO credit guard reads
  // (ADR-161 amendment 2026-12-12). Fails closed: an unreadable wallet or setting means no unlock
  // and no figures, never a guess (ADR-139). The turn ceiling is the fail-closed setting
  // `auth.freeTurnCeilingMicroUsd` (ADR-296): before the registry has ever loaded it throws and the
  // whole wallet reads as NO_PAYG_WALLET.
  private async resolvePaygWallet(userId: string): Promise<PaygWalletFacts> {
    try {
      if (!(await isCreditChargingOn(this.settings, userId))) {
        return NO_PAYG_WALLET;
      }
      const balances = await this.creditWallets.getBalances(userId);
      return {
        hasPaygCredit: balances.availableMicroUsd > 0n,
        paygWallet: toPaygWalletFigures(
          balances.wallet,
          this.tunables.get(authSettingsRegistry.settings.freeTurnCeilingMicroUsd),
        ),
      };
    } catch (error) {
      this.logger.warn(
        `resolvePaygWallet: wallet unavailable for ${userId}: ${error instanceof Error ? error.message : 'unknown'}`,
      );
      return NO_PAYG_WALLET;
    }
  }

  /**
   * `creditPays`: the caller holds every paid step of this call at the credit reserve. Bought credit that is left
   * then carries an ended trial; the reserve pays it from that credit only.
   */
  async getEnforcedForUser(
    userId: string,
    options: { creditPays?: boolean } = {},
  ): Promise<UserEntitlements> {
    const user = await this.authRepository.findUserById(userId);
    if (!user) {
      throw new EntityNotFoundException('User', userId);
    }
    const carried = options.creditPays === true && (await this.hasBoughtCredit(userId));
    if (user.role !== UserRole.ADMIN && !carried) {
      await this.resolveTrialState(userId, new Date());
    }
    return this.getForUser(userId);
  }

  private resolveEntitlementPlan(
    isAdmin: boolean,
    plan: PlanWithAccess | null,
    trial: ActiveTrialState | null,
  ): UserEntitlements['plan'] {
    if (isAdmin) {
      return ADMIN_ENTITLEMENT_PLAN;
    }
    return plan === null ? null : this.toEntitlementPlan(plan, trial);
  }

  private resolvePlanFeatureAccess(
    isAdmin: boolean,
    plan: PlanWithAccess | null,
  ): UserEntitlements['featureAccess'] {
    if (isAdmin) {
      return ADMIN_FEATURE_ACCESS;
    }
    return plan === null ? NO_PLAN_FEATURE_ACCESS : toFeatureAccessMap(plan);
  }

  private async resolveTrialState(userId: string, now: Date): Promise<ActiveTrialState | null> {
    const trial = await this.plansRepository.findActiveTrialState(userId);
    if (isTrialOver(trial, now)) {
      throw new BusinessException('Plan trial expired', 'PLAN_TRIAL_EXPIRED', HttpStatus.FORBIDDEN);
    }
    return trial;
  }

  private async resolvePlan(
    userId: string,
    activePlanId: string | null,
  ): Promise<PlanWithAccess | null> {
    if (activePlanId === null) {
      return null;
    }
    const effectivePlan = await this.plansRepository.findEffectiveForUser(userId, new Date());
    return effectivePlan ?? this.plansRepository.findDefault();
  }

  private toEntitlementPlan(
    plan: PlanWithAccess,
    trial: ActiveTrialState | null,
  ): NonNullable<UserEntitlements['plan']> {
    const trialPresentation = this.resolveTrialPresentation(trial);
    return {
      id: plan.id,
      slug: plan.slug,
      name: plan.name,
      isTrial: plan.isTrial,
      isDefault: plan.isDefault,
      ...trialPresentation,
      limits: this.toEntitlementLimits(plan),
      featureGates: {
        allowCompareMode: plan.allowCompareMode,
        allowJudgeMode: plan.allowJudgeMode,
        allowResearchMode: plan.allowResearchMode,
        allowCriticReview: plan.allowCriticReview,
        allowWorkspaces: plan.allowWorkspaces,
        allowMemory: plan.allowMemory,
        allowContextPacks: plan.allowContextPacks,
        allowConsensusMode: plan.allowConsensusMode,
        allowEscalationChain: plan.allowEscalationChain,
        allowRepairLab: plan.allowRepairLab,
        allowTaskDecomposer: plan.allowTaskDecomposer,
        allowBestOfN: plan.allowBestOfN,
        allowVerifier: plan.allowVerifier,
        allowPipelineLab: plan.allowPipelineLab,
        allowCostEnsemble: plan.allowCostEnsemble,
        allowRolePack: plan.allowRolePack,
        allowImageGeneration: plan.allowImageGeneration,
        allowHelperVision: plan.allowHelperVision,
        allowTextToSpeech: plan.allowTextToSpeech,
        allowPlugins: plan.allowPlugins,
      },
    };
  }

  private toEntitlementLimits(
    plan: PlanWithAccess,
  ): NonNullable<UserEntitlements['plan']>['limits'] {
    return {
      dailyTokens: plan.dailyTokenQuota ?? null,
      weeklyTokens: plan.weeklyTokenQuota ?? null,
      monthlyTokens: plan.monthlyTokenQuota ?? null,
      chatsPerDay: plan.maxChatsPerDay ?? null,
      messagesPerDay: plan.maxMessagesPerDay ?? null,
      maxInputTokensPerCall: plan.maxInputTokensPerCall,
      workspaceConnections: plan.maxWorkspaceConnections ?? null,
      contextPacks: plan.maxContextPacks ?? null,
      memoryItems: plan.maxMemoryItems ?? null,
      maxVideoSeconds: plan.maxVideoSeconds,
      maxInstalledPlugins: plan.maxInstalledPlugins,
      maxUserMcpServers: plan.maxUserMcpServers,
      maxPluginCallsPerDay: plan.maxPluginCallsPerDay,
      ...pickThreadAllowance(plan),
      ...pickDeepResearchAllowance(plan),
    };
  }

  private resolveTrialPresentation(trial: ActiveTrialState | null): {
    trialEndsAt: string | null;
    isTrialExpired: boolean;
  } {
    const expiresAt = trial?.isTrial === true ? trial.expiresAt : null;
    return {
      trialEndsAt: expiresAt?.toISOString() ?? null,
      isTrialExpired: expiresAt !== null && new Date() >= expiresAt,
    };
  }

  private resolveModelAccessMode(
    isAdmin: boolean,
    mode: PlanModelAccessMode | undefined,
  ): PlanModelAccessMode {
    return isAdmin ? PlanModelAccessMode.ALLOW_ALL : (mode ?? PlanModelAccessMode.DENY_ALL);
  }

  // Resolves the user's daily token limit for quota reservation (0 = ADMIN /
  // unlimited handled by caller).
  /** The two limits of a long job's token hold, or the administrator bypass. */
  async resolveDailyLimit(userId: string): Promise<JobHoldLimits & { isAdmin: boolean }> {
    const user = await this.authRepository.findUserById(userId);
    if (!user) {
      throw new EntityNotFoundException('User', userId);
    }
    if (user.role === UserRole.ADMIN) {
      return { dailyLimit: 0, providerCostCeilingMicroUsd: null, isAdmin: true };
    }
    await this.resolveTrialState(userId, new Date());
    const plan = user.activePlanId
      ? await this.plansRepository.findEffectiveForUser(userId, new Date())
      : null;
    // Neither limit is lifted by bought credit here: a long job's hold is for calls the platform pays
    // (Highlight), so nothing is held or settled from the wallet for them.
    return {
      dailyLimit: plan?.dailyTokenQuota ?? 0,
      providerCostCeilingMicroUsd: planMoneyLimitMicroUsd(plan),
      isAdmin: false,
    };
  }
}
