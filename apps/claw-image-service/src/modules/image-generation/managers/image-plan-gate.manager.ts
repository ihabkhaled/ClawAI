import { HttpStatus, Inject, Injectable, Logger } from '@nestjs/common';
import {
  type BoughtCreditOptions,
  ENTITLEMENTS_ADAPTER,
  EntitlementsAdapter,
  EntitlementsRequestError,
  hasPlanFeature,
  isModelAllowedForUsage,
  isModelHiddenByPlan,
  isModelRefusedByPlanRow,
  ModelUsageType,
  type UserEntitlements,
} from '@claw/shared-entitlements';
import { ModelCostClass, PlanModelAccessMode } from '@claw/shared-types';
import { mediaPriceConnector, mediaProviderAliases } from '@claw/shared-utilities';

import { IMAGE_LOCAL_PROVIDERS } from '../../../common/constants';
import { BusinessException } from '../../../common/errors';
import { isFilmedVideoBlocked } from '../../../common/utilities/filmed-video-plan.utility';
import { ModelCostClassClient } from '../clients/model-cost-class.client';
import {
  IMAGE_ENTITLEMENTS_UNAVAILABLE_CODE,
  IMAGE_ENTITLEMENTS_UNAVAILABLE_MESSAGE,
  IMAGE_ENTITLEMENTS_UNAVAILABLE_STATUS,
  IMAGE_GENERATION_PLAN_FEATURE,
  IMAGE_MODEL_NOT_ALLOWED_CODE,
  IMAGE_MODEL_NOT_ALLOWED_MESSAGE,
  IMAGE_PLAN_FEATURE_DISABLED_CODE,
  IMAGE_PLAN_FEATURE_DISABLED_MESSAGE,
} from '../constants/image-plan-gate.constants';
import { type ImageModelRef } from '../types/image-generation.types';

/**
 * The plan gate for image generation and image edit (ADR-122).
 *
 * image-service is the service that EXECUTES the work, so it is the service
 * that refuses: chat-service's check is a courtesy that turns the refusal into
 * a clean in-chat notice, and a caller that skips chat (a retry, a direct
 * internal call) still meets this one. It runs before a row is written, before
 * any PAYG hold and before any provider is dialled.
 *
 * Fails CLOSED, the chat-service convention for plan features: when
 * auth-service cannot answer, nothing paid is unlocked. A stated refusal from
 * auth-service (PLAN_TRIAL_EXPIRED) keeps its own code and status. ADMIN
 * passes through `hasPlanFeature`.
 */
@Injectable()
export class ImagePlanGateManager {
  private readonly logger = new Logger(ImagePlanGateManager.name);

  constructor(
    @Inject(ENTITLEMENTS_ADAPTER) private readonly entitlements: EntitlementsAdapter,
    private readonly costClasses: ModelCostClassClient,
  ) {}

  async assertCanGenerate(userId: string): Promise<void> {
    this.assertMediaFeature(await this.resolve(userId, { creditPays: true }), userId);
  }

  /**
   * A model the user named, judged by the same rule as a chat send. The picture is paid by the user's own credit
   * hold, so a model only bought credit opens is allowed here (ADR-350).
   */
  async assertCanUseModel(userId: string, picked: ImageModelRef): Promise<void> {
    const ent = await this.resolve(userId, { creditPays: true });
    if (await this.isModelAllowed(ent, picked, { honourBoughtCredit: true })) {
      return;
    }
    this.logger.warn(
      `assertCanUseModel: not on plan user=${userId} ${picked.provider}/${picked.model}`,
    );
    throw this.modelNotOnPlan();
  }

  /**
   * The first of these models the plan allows, for a pick the platform makes: never one that only bought credit
   * opens. Undefined when the plan allows none; throws when the plan cannot be read.
   */
  async firstAllowedModel(
    userId: string,
    candidates: readonly ImageModelRef[],
  ): Promise<ImageModelRef | undefined> {
    if (candidates.length === 0) {
      return undefined;
    }
    const ent = await this.resolve(userId, { creditPays: true });
    for (const candidate of candidates) {
      if (await this.isModelAllowed(ent, candidate)) {
        return candidate;
      }
    }
    this.logger.warn(
      `firstAllowedModel: none of ${String(candidates.length)} on plan user=${userId}`,
    );
    return undefined;
  }

  modelNotOnPlan(): BusinessException {
    return new BusinessException(
      IMAGE_MODEL_NOT_ALLOWED_MESSAGE,
      IMAGE_MODEL_NOT_ALLOWED_CODE,
      HttpStatus.FORBIDDEN,
    );
  }

  /** A plan may list a model under its connector (`GEMINI`) or its adapter name (`IMAGE_GEMINI`): a no under any name wins. */
  private async isModelAllowed(
    ent: UserEntitlements,
    { provider, model }: ImageModelRef,
    credit: BoughtCreditOptions = {},
  ): Promise<boolean> {
    if (ent.isAdmin) {
      return true;
    }
    const names = [...new Set([provider, mediaPriceConnector(provider)])];
    if (
      names.some((name) => isModelHiddenByPlan(ent, name, model)) ||
      isModelRefusedByPlanRow(ent, mediaProviderAliases(provider), model)
    ) {
      return false;
    }
    const costClass = await this.costClassOf(ent, provider, model);
    return names.some((name) =>
      isModelAllowedForUsage(ent, name, model, ModelUsageType.PRIMARY, costClass, credit),
    );
  }

  /** A runtime on the operator's own hardware has no price row and is never metered, so it is the free class. */
  private async costClassOf(
    ent: UserEntitlements,
    provider: string,
    model: string,
  ): Promise<ModelCostClass | undefined> {
    if (ent.modelAccessMode !== PlanModelAccessMode.ALLOW_COST_CLASSES) {
      return undefined;
    }
    return IMAGE_LOCAL_PROVIDERS.includes(provider)
      ? ModelCostClass.FREE
      : ((await this.costClasses.getCostClass(mediaPriceConnector(provider), model)) ?? undefined);
  }

  /** One filmed clip: the media feature, on a plan that may film at all. */
  async assertCanFilm(userId: string): Promise<void> {
    const ent = await this.resolve(userId, { creditPays: true });
    if (isFilmedVideoBlocked(ent)) {
      this.logger.warn(`assertCanFilm: filmed video is not on this plan user=${userId}`);
      throw this.notOnPlan();
    }
    this.assertMediaFeature(ent, userId);
  }

  private assertMediaFeature(ent: UserEntitlements, userId: string): void {
    if (hasPlanFeature(ent, IMAGE_GENERATION_PLAN_FEATURE)) {
      return;
    }
    this.logger.warn(
      `assertCanGenerate: plan feature locked user=${userId} feature=${IMAGE_GENERATION_PLAN_FEATURE}`,
    );
    throw this.notOnPlan();
  }

  private notOnPlan(): BusinessException {
    return new BusinessException(
      IMAGE_PLAN_FEATURE_DISABLED_MESSAGE,
      IMAGE_PLAN_FEATURE_DISABLED_CODE,
      HttpStatus.FORBIDDEN,
    );
  }

  /**
   * Throws for an ended or never granted trial, bought credit or not: for plans without the media feature and
   * before a call on our own servers, which takes no credit hold.
   */
  async assertTrialLive(userId: string): Promise<void> {
    await this.resolve(userId);
  }

  private async resolve(
    userId: string,
    options: { creditPays?: boolean } = {},
  ): Promise<UserEntitlements> {
    try {
      return await this.entitlements.getEntitlements(userId, options);
    } catch (error: unknown) {
      if (error instanceof EntitlementsRequestError) {
        throw new BusinessException(error.message, error.errorCode, error.status as HttpStatus);
      }
      this.logger.error(
        `assertCanGenerate: entitlements unavailable user=${userId} — ${error instanceof Error ? error.message : String(error)}`,
      );
      throw new BusinessException(
        IMAGE_ENTITLEMENTS_UNAVAILABLE_MESSAGE,
        IMAGE_ENTITLEMENTS_UNAVAILABLE_CODE,
        IMAGE_ENTITLEMENTS_UNAVAILABLE_STATUS,
      );
    }
  }
}
