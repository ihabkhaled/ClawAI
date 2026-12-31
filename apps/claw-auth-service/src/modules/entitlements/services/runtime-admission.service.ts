import { HttpStatus, Injectable, Logger } from '@nestjs/common';
import { ModelCostClass, Permission, PlanModelAccessMode } from '@claw/shared-types';

import { BusinessException } from '../../../common/errors';
import { RedisService } from '../../../infrastructure/redis/redis.service';
import {
  RUNTIME_ADMISSION_QUOTA_MESSAGE,
  RUNTIME_ADMISSION_RESERVE_LUA,
} from '../constants/runtime-admission.constants';
import {
  runtimeAdmissionAckSchema,
  type RuntimeAdmissionDto,
  type RuntimeAdmissionReleaseDto,
} from '../dto/runtime-admission.dto';
import type {
  RuntimeAdmissionAck,
  RuntimeAdmissionOptions,
  RuntimeAdmissionRedisReply,
} from '../types/runtime-admission.types';
import {
  isAutoRuntimeRoute,
  planGrantsAnAutoRoute,
  runtimeAdmissionAck,
  runtimeAdmissionFingerprint,
  runtimeAdmissionKey,
  runtimeAdmissionRefusal,
  runtimeAdmissionTtl,
} from '../utilities/runtime-admission.utility';
import { EntitlementsService } from './entitlements.service';
import { isModelHidden, isModelListed } from '../../plans/utilities/plan-affordability.utility';
import { ModelRateClient } from '../../credit/clients/model-rate.client';

@Injectable()
export class RuntimeAdmissionService {
  private readonly logger = new Logger(RuntimeAdmissionService.name);

  constructor(
    private readonly entitlements: EntitlementsService,
    private readonly redis: RedisService,
    private readonly modelRates: ModelRateClient,
  ) {}

  /**
   * May this run start? It only reads (shared-meter M1.1): it refuses when any
   * quota window is already used up, with the code the web chat send answers
   * with, or when the month's provider cost reached the plan's ceiling
   * (REQ-QUOTA-001), and adds nothing to any counter. The tokens a run really uses are
   * counted per model call by chat-service, which also gates each call.
   */
  async reserve(
    input: RuntimeAdmissionDto,
    options: RuntimeAdmissionOptions = { routingCarriesPlan: false },
  ): Promise<RuntimeAdmissionAck> {
    const entitlement = await this.entitlements.getEnforcedForUser(input.userId);
    this.assertPermission(entitlement.isAdmin, entitlement.permissions, Permission.AGENT_USE);
    this.assertPermission(entitlement.isAdmin, entitlement.permissions, Permission.CHAT_USE);
    await this.assertRouteAllowed(entitlement, input, options);

    const refusal = runtimeAdmissionRefusal(entitlement.quota);
    const acknowledgement = runtimeAdmissionAck(
      input,
      entitlement.plan?.id ?? null,
      entitlement.isAdmin,
    );
    const reply = await this.reserveInRedis(input, refusal, acknowledgement);

    if (reply[0] === 'CONFLICT') {
      throw new BusinessException(
        'Runtime admission request conflicts with an earlier request',
        reply[1],
        HttpStatus.CONFLICT,
      );
    }
    if (reply[0] === 'DENIED') {
      this.logger.warn(`reserve: quota used up userId=${input.userId} code=${reply[1]}`);
      throw new BusinessException(
        RUNTIME_ADMISSION_QUOTA_MESSAGE.get(reply[1]) ?? 'Token quota exceeded',
        reply[1],
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
    const stored = this.parseAcknowledgement(reply[1]);
    return { ...stored, replayed: reply[0] === 'REPLAY' };
  }

  /** Forgets the admission of a start that never happened, so a retry is judged again. */
  async release(input: RuntimeAdmissionReleaseDto): Promise<void> {
    try {
      await this.redis.getClient().del(runtimeAdmissionKey(input.userId, input.requestId));
    } catch {
      throw new BusinessException(
        'Runtime admission release is temporarily unavailable',
        'RUNTIME_ADMISSION_RELEASE_UNAVAILABLE',
        HttpStatus.SERVICE_UNAVAILABLE,
      );
    }
  }

  private async reserveInRedis(
    input: RuntimeAdmissionDto,
    refusal: string,
    acknowledgement: RuntimeAdmissionAck,
  ): Promise<RuntimeAdmissionRedisReply> {
    try {
      const raw = await this.redis
        .getClient()
        .eval(
          RUNTIME_ADMISSION_RESERVE_LUA,
          1,
          runtimeAdmissionKey(input.userId, input.requestId),
          runtimeAdmissionFingerprint(input),
          refusal,
          String(runtimeAdmissionTtl(new Date())),
          JSON.stringify(acknowledgement),
        );
      return this.parseReply(raw);
    } catch (error) {
      // Log the cause before collapsing it into a generic 503. Swallowing it
      // silently meant a Redis or Lua fault surfaced to the user as
      // "temporarily unavailable" with nothing on the server to explain it,
      // which is indistinguishable from the service simply being down.
      this.logger.error(
        `Runtime admission reserve failed userId=${input.userId} requestId=${input.requestId}: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
      throw new BusinessException(
        'Runtime admission is temporarily unavailable',
        'RUNTIME_ADMISSION_UNAVAILABLE',
        HttpStatus.SERVICE_UNAVAILABLE,
      );
    }
  }

  /**
   * A named model must be on the plan. An AUTO run has no model yet: it is
   * admitted only when chat-service says it sends the plan to routing (which
   * filters candidates by it, and chat re-checks the routed pick) and the plan
   * grants routing something to choose. Otherwise AUTO is judged like a named
   * model, which a restricted plan refuses.
   */
  private async assertRouteAllowed(
    entitlement: Awaited<ReturnType<EntitlementsService['getForUser']>>,
    input: RuntimeAdmissionDto,
    options: RuntimeAdmissionOptions,
  ): Promise<void> {
    if (!options.routingCarriesPlan || !isAutoRuntimeRoute(input.provider, input.model)) {
      await this.assertPrimaryModelAllowed(entitlement, input.provider, input.model);
      return;
    }
    if (!planGrantsAnAutoRoute(entitlement)) {
      throw this.modelDenied();
    }
  }

  private assertPermission(
    isAdmin: boolean,
    permissions: readonly Permission[],
    permission: Permission,
  ): void {
    if (!isAdmin && !permissions.includes(permission)) {
      throw new BusinessException(
        'Runtime permission is required',
        'RUNTIME_PERMISSION_DENIED',
        HttpStatus.FORBIDDEN,
      );
    }
  }

  private async assertPrimaryModelAllowed(
    entitlement: Awaited<ReturnType<EntitlementsService['getForUser']>>,
    provider: string,
    model: string,
  ): Promise<void> {
    let costClass: ModelCostClass | undefined;
    if (
      !entitlement.isAdmin &&
      entitlement.modelAccessMode === PlanModelAccessMode.ALLOW_COST_CLASSES
    ) {
      const rate = await this.modelRates.findRate(provider, model);
      costClass = rate?.isPriced === true ? rate.rates.costClass : undefined;
    }
    if (
      isModelHidden(entitlement.hiddenModels, provider, model) ||
      !this.isPrimaryModelAllowed(entitlement, provider, model, costClass)
    ) {
      throw this.modelDenied();
    }
  }

  private modelDenied(): BusinessException {
    return new BusinessException(
      'The selected model is not available for Runtime V2',
      'RUNTIME_MODEL_DENIED',
      HttpStatus.FORBIDDEN,
    );
  }

  private isPrimaryModelAllowed(
    entitlement: Awaited<ReturnType<EntitlementsService['getForUser']>>,
    provider: string,
    model: string,
    costClass?: ModelCostClass,
  ): boolean {
    if (entitlement.isAdmin) return true;
    if (
      entitlement.modelAccessMode === 'ALLOW_ALL' ||
      entitlement.modelAccessMode === 'LEGACY_UNRESTRICTED'
    )
      return true;
    if (entitlement.modelAccessMode === 'DENY_ALL') return false;
    if (entitlement.modelAccessMode === 'ALLOW_COST_CLASSES') {
      if (!this.isCostClassOpen(entitlement, provider, model, costClass)) return false;
      const explicit = entitlement.allowedModels.find(
        (entry) => entry.provider === provider && entry.model === model,
      );
      return explicit === undefined || (explicit.isAllowed && explicit.allowAsPrimary);
    }
    return entitlement.allowedModels.some(
      (entry) =>
        entry.provider === provider &&
        entry.model === model &&
        entry.isAllowed &&
        entry.allowAsPrimary,
    );
  }

  /** The class is on the plan, or the user's bought credit opens this one model (ADR-350). */
  private isCostClassOpen(
    entitlement: Awaited<ReturnType<EntitlementsService['getForUser']>>,
    provider: string,
    model: string,
    costClass: ModelCostClass | undefined,
  ): boolean {
    return (
      costClass !== undefined &&
      (entitlement.allowedCostClasses.includes(costClass) ||
        isModelListed(entitlement.creditUnlockedModels, provider, model))
    );
  }

  private parseReply(raw: unknown): RuntimeAdmissionRedisReply {
    if (
      !Array.isArray(raw) ||
      raw.length !== 2 ||
      !['OK', 'REPLAY', 'CONFLICT', 'DENIED'].includes(String(raw[0])) ||
      typeof raw[1] !== 'string'
    ) {
      throw new Error('Invalid Runtime V2 admission reply');
    }
    return [String(raw[0]) as RuntimeAdmissionRedisReply[0], raw[1]];
  }

  private parseAcknowledgement(raw: string): RuntimeAdmissionAck {
    return runtimeAdmissionAckSchema.parse(JSON.parse(raw));
  }
}
