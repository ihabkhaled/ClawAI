import { Injectable, Logger } from '@nestjs/common';
import { HttpMethod, ModelCostClass } from '@claw/shared-types';
import { httpRequest } from '@claw/shared-utilities';
import { z } from 'zod';

import { AppConfig } from '../../../app/config/app.config';
import { buildInterServiceAuthHeader } from '../../../common/utilities';
import type { LocalModelsAvailability } from '../types/local-models-availability.types';
import { costClassKey } from '../utilities/model-cost-class-key.utility';
import { isLocalRuntimeProvider } from '../utilities/local-runtime-model.utility';
import { LocalRuntimeModelsClient } from './local-runtime-models.client';
import {
  MODEL_COST_CLASSES_BATCH_SIZE,
  MODEL_COST_CLASSES_PATH,
  MODEL_EXPOSURE_CACHE_TTL_MS,
  MODEL_EXPOSURE_TIMEOUT_MS,
  MODEL_EXPOSURE_VALIDATION_PATH,
} from '../constants/model-exposure.constants';

const validateExposedResponseSchema = z.object({
  valid: z.array(z.object({ provider: z.string(), model: z.string() })),
});
const resolvedCostClassesSchema = z.array(
  z.object({
    provider: z.string(),
    model: z.string(),
    costClass: z.nativeEnum(ModelCostClass).nullable(),
    // The picker's mark, from the model's own price. Absent from an older routing.
    priceBand: z.nativeEnum(ModelCostClass).nullable().optional(),
  }),
);
const aboveFreeCapSchema = z.array(
  z.object({
    provider: z.string(),
    model: z.string(),
    aboveFreeCap: z.boolean().optional(),
  }),
);
const modelCostClassSchema = z.object({
  costClass: z.nativeEnum(ModelCostClass),
  isPriced: z.boolean(),
});
// True when the rates are the provider's dearest stand-in. Absent (an older routing) reads false.
const modelPublishedPriceSchema = z.object({
  isPriced: z.boolean(),
  isFallbackRate: z.boolean().default(false),
});

@Injectable()
export class ModelExposureClient {
  private readonly logger = new Logger(ModelExposureClient.name);
  private readonly localRuntime = new LocalRuntimeModelsClient();
  // Shared across every instance in this process on purpose. Two collaborators
  // hold their own client — the access gate and the execution chokepoint — and
  // an administrator unexposing a model has to reach both. A per-instance cache
  // would clear one and leave the other serving a stale yes.
  private static readonly cache = new Map<string, { exposed: boolean; expiresAt: number }>();
  private static readonly costClassCache = new Map<
    string,
    { costClass: ModelCostClass | null; expiresAt: number }
  >();

  async localAvailability(): Promise<LocalModelsAvailability> {
    return this.localRuntime.availability();
  }

  async getCostClass(provider: string, model: string): Promise<ModelCostClass | null> {
    const key = costClassKey(provider, model);
    const now = Date.now();
    const hit = ModelExposureClient.costClassCache.get(key);
    if (hit && hit.expiresAt > now) return hit.costClass;
    try {
      const response = await httpRequest<unknown>({
        url: `${AppConfig.get().ROUTING_SERVICE_URL}/api/v1/internal/router-models/costs/${encodeURIComponent(provider)}/${encodeURIComponent(model)}`,
        method: HttpMethod.GET,
        headers: { Authorization: buildInterServiceAuthHeader() },
        timeoutMs: MODEL_EXPOSURE_TIMEOUT_MS,
      });
      const parsed = response.ok ? modelCostClassSchema.safeParse(response.data) : null;
      const costClass = parsed?.success && parsed.data.isPriced ? parsed.data.costClass : null;
      ModelExposureClient.costClassCache.set(key, {
        costClass,
        expiresAt: now + MODEL_EXPOSURE_CACHE_TTL_MS,
      });
      return costClass;
    } catch {
      return null;
    }
  }

  /**
   * True only when the model has a published price of its own: priced, and not the provider's
   * dearest rate standing in. Fails CLOSED (false) when routing cannot answer. Never cached, so a
   * price an administrator publishes or withdraws applies to the next call.
   */
  async hasPublishedPrice(provider: string, model: string): Promise<boolean> {
    try {
      const response = await httpRequest<unknown>({
        url: `${AppConfig.get().ROUTING_SERVICE_URL}/api/v1/internal/router-models/costs/${encodeURIComponent(provider)}/${encodeURIComponent(model)}`,
        method: HttpMethod.GET,
        headers: { Authorization: buildInterServiceAuthHeader() },
        timeoutMs: MODEL_EXPOSURE_TIMEOUT_MS,
      });
      const parsed = response.ok ? modelPublishedPriceSchema.safeParse(response.data) : null;
      return parsed?.success === true && parsed.data.isPriced && !parsed.data.isFallbackRate;
    } catch {
      this.logger.error(`hasPublishedPrice: routing unreachable ${provider}/${model}`);
      return false;
    }
  }

  // Many classes in one round trip, for the model picker. Answers the same question as
  // getCostClass (null = no price, so no class plan allows it) and READS the gate's cache.
  //
  // It never writes to it. The pairs come from the caller, so letting this fill the gate's cache
  // would let any user plant entries, and grow it without bound with made-up names. A routing
  // outage leaves the model out of the result rather than guessing a class.
  // `bands`, when given, is filled with each model's shown price mark; a cached gate answer
  // carries none, so asking for marks asks routing about every pair.
  async getCostClasses(
    pairs: ReadonlyArray<{ provider: string; model: string }>,
    bands?: Map<string, ModelCostClass | null>,
  ): Promise<Map<string, ModelCostClass | null>> {
    const now = Date.now();
    const known = new Map<string, ModelCostClass | null>();
    const missing: Array<{ provider: string; model: string }> = [];
    for (const pair of pairs) {
      const hit = ModelExposureClient.costClassCache.get(costClassKey(pair.provider, pair.model));
      if (bands === undefined && hit && hit.expiresAt > now) {
        known.set(costClassKey(pair.provider, pair.model), hit.costClass);
      } else {
        missing.push(pair);
      }
    }
    const wanted = new Set(missing.map((pair) => costClassKey(pair.provider, pair.model)));
    for (let start = 0; start < missing.length; start += MODEL_COST_CLASSES_BATCH_SIZE) {
      const batch = missing.slice(start, start + MODEL_COST_CLASSES_BATCH_SIZE);
      try {
        const response = await httpRequest<unknown>({
          url: `${AppConfig.get().ROUTING_SERVICE_URL}${MODEL_COST_CLASSES_PATH}`,
          method: HttpMethod.POST,
          headers: { Authorization: buildInterServiceAuthHeader() },
          body: { models: batch },
          timeoutMs: MODEL_EXPOSURE_TIMEOUT_MS,
        });
        const parsed = response.ok ? resolvedCostClassesSchema.safeParse(response.data) : null;
        if (!parsed?.success) {
          this.logger.warn(
            `getCostClasses: routing answered badly for ${String(batch.length)} models`,
          );
          continue;
        }
        for (const entry of parsed.data) {
          const key = costClassKey(entry.provider, entry.model);
          // Only what was asked for: an extra row in the answer is ignored.
          if (wanted.has(key)) {
            known.set(key, entry.costClass);
            if (entry.priceBand !== undefined) bands?.set(key, entry.priceBand);
          }
        }
      } catch {
        this.logger.warn(`getCostClasses: routing unreachable for ${String(batch.length)} models`);
      }
    }
    return known;
  }

  // Which of these models cost more than the free plan's price limit (ADR-162), as the same keys
  // getCostClasses uses. Asked per call, never cached: the limit belongs to the plan, not the
  // model. A routing outage returns an empty set (nothing flagged), so the picker never shows a
  // model as dear on a guess; the reservation still refuses it for real.
  async getModelsAboveFreeCap(
    pairs: ReadonlyArray<{ provider: string; model: string }>,
    freeModelPriceCap: number,
  ): Promise<Set<string>> {
    const above = new Set<string>();
    const wanted = new Set(pairs.map((pair) => costClassKey(pair.provider, pair.model)));
    for (let start = 0; start < pairs.length; start += MODEL_COST_CLASSES_BATCH_SIZE) {
      const batch = pairs.slice(start, start + MODEL_COST_CLASSES_BATCH_SIZE);
      try {
        const response = await httpRequest<unknown>({
          url: `${AppConfig.get().ROUTING_SERVICE_URL}${MODEL_COST_CLASSES_PATH}`,
          method: HttpMethod.POST,
          headers: { Authorization: buildInterServiceAuthHeader() },
          body: { models: batch, freeModelPriceCap },
          timeoutMs: MODEL_EXPOSURE_TIMEOUT_MS,
        });
        const parsed = response.ok ? aboveFreeCapSchema.safeParse(response.data) : null;
        if (!parsed?.success) {
          this.logger.warn(
            `getModelsAboveFreeCap: routing answered badly for ${String(batch.length)} models`,
          );
          continue;
        }
        for (const entry of parsed.data) {
          const key = costClassKey(entry.provider, entry.model);
          if (entry.aboveFreeCap === true && wanted.has(key)) {
            above.add(key);
          }
        }
      } catch {
        this.logger.warn(
          `getModelsAboveFreeCap: routing unreachable for ${String(batch.length)} models`,
        );
      }
    }
    return above;
  }

  // Drops every cached answer. Called when connector-service reports an
  // exposure change, so the decision takes effect immediately rather than at
  // the end of a TTL the administrator cannot see.
  static invalidateAll(): void {
    ModelExposureClient.cache.clear();
    ModelExposureClient.costClassCache.clear();
    LocalRuntimeModelsClient.invalidateAll();
  }

  // Whether this exact deployment is currently offerable to users.
  //
  // The plan check answers "is this model on the user's plan"; it cannot
  // answer "is this model something ClawAI still offers at all", because plan
  // rows are just strings and an administrator can unexpose a model long
  // after a plan was configured. A crafted request naming an unexposed model
  // reaches execution otherwise.
  //
  // Fails CLOSED. If connector-service cannot answer, the model is treated as
  // not exposed: refusing one message is recoverable, executing an unexposed
  // model is not.
  async isExposed(provider: string, model: string): Promise<boolean> {
    // The registry has no row for the operator's own runtimes: a local pick is offered when it is installed.
    if (isLocalRuntimeProvider(provider)) {
      return this.localRuntime.isInstalled(provider, model);
    }
    const key = `${provider}/${model}`;
    const hit = ModelExposureClient.cache.get(key);
    const now = Date.now();
    if (hit && hit.expiresAt > now) {
      return hit.exposed;
    }
    try {
      const response = await httpRequest<unknown>({
        url: `${AppConfig.get().CONNECTOR_SERVICE_URL}${MODEL_EXPOSURE_VALIDATION_PATH}`,
        method: HttpMethod.POST,
        headers: { Authorization: buildInterServiceAuthHeader() },
        body: { pairs: [{ provider, model }] },
        timeoutMs: MODEL_EXPOSURE_TIMEOUT_MS,
      });
      if (!response.ok) {
        this.logger.error(`isExposed: connector status=${String(response.status)} ${key}`);
        return false;
      }
      const parsed = validateExposedResponseSchema.safeParse(response.data);
      if (!parsed.success) {
        this.logger.error(`isExposed: response failed schema check ${key}`);
        return false;
      }
      const exposed = parsed.data.valid.some(
        (pair) => pair.provider === provider && pair.model === model,
      );
      ModelExposureClient.cache.set(key, { exposed, expiresAt: now + MODEL_EXPOSURE_CACHE_TTL_MS });
      return exposed;
    } catch {
      this.logger.error(`isExposed: connector unreachable ${key}`);
      return false;
    }
  }
}
