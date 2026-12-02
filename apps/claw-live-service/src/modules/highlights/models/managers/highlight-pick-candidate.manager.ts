import { Inject, Injectable, Logger, Optional } from '@nestjs/common';
import { HighlightErrorCode, type HighlightModelRef } from '@claw/shared-types';

import {
  HIGHLIGHT_CALL_PRICING_PORT,
  HIGHLIGHT_POLICY_PORT,
} from '../../contracts/constants/highlight-tokens.constants';
import { HighlightError } from '../../contracts/errors/highlight.error';
import type { HighlightCallPricingPort } from '../../contracts/ports/highlight-call-pricing.port';
import type { HighlightPolicyPort } from '../../contracts/ports/highlight-policy.port';
import type { HighlightModelRate } from '../../contracts/types/highlight-pricing.types';
import { isHighlightPlatformPaidPlan } from '../../contracts/utilities/highlight-platform-paid.utility';
import { HighlightModelCatalogClient } from '../clients/highlight-model-catalog.client';
import {
  HIGHLIGHT_FALLBACK_SHORTLIST,
  HIGHLIGHT_PICK_FAULT_UNUSABLE,
  HighlightReplacementSource,
} from '../constants/highlight-fallback.constants';
import type {
  HighlightFallbackCandidate as Candidate,
  HighlightFallbackCatalog,
  HighlightFallbackChoice,
  HighlightFallbackModel,
  HighlightFallbackQuery,
} from '../types/highlight-fallback.types';
import {
  highlightFallbackKey,
  isHighlightAccountFault,
} from '../utilities/highlight-fallback.utility';
import { isHighlightGenerationProvider } from '../utilities/highlight-pick.utility';
import { HighlightModelAdmissionManager } from './highlight-model-admission.manager';

/**
 * Which model takes over for a pick that could not answer (ADR-255), in this order: the entries of
 * the platform text chain of the job's pinned policy (the vision chain first when the pick reads
 * images), then every other chat model connector-service offers. Every candidate must pass the same
 * admission as a pick (offered, its own published price, the user's plan and cost class), must not
 * be used by another pick of the job, must read images when the pick does, and never sits on a
 * connector that is DOWN. A Free job is paid by the platform, so cheaper models come first and the
 * daily budgets bound it. A billed job's replacement may not cost more than the model that failed
 * at the size of this call, so the estimate the user approved still bounds the cost.
 *
 * An unreadable catalog, plan, price or policy is an outage, never "no candidate": it throws
 * HIGHLIGHT_MODEL_UNAVAILABLE and the unit is retried later.
 */
@Injectable()
export class HighlightPickCandidateManager {
  private readonly logger = new Logger(HighlightPickCandidateManager.name);

  constructor(
    private readonly admission: HighlightModelAdmissionManager,
    private readonly catalog: HighlightModelCatalogClient,
    @Inject(HIGHLIGHT_CALL_PRICING_PORT) private readonly pricing: HighlightCallPricingPort,
    @Optional() @Inject(HIGHLIGHT_POLICY_PORT) private readonly policy?: HighlightPolicyPort,
  ) {}

  /** The next model for the pick, or null when none qualifies. */
  async choose(query: HighlightFallbackQuery): Promise<HighlightFallbackChoice | null> {
    const platformPaid = isHighlightPlatformPaidPlan(query.facts.planSlug);
    const catalog = await this.catalog.fallbackCatalog();
    if (catalog === null) throw this.unavailable();
    const failedRate = platformPaid ? null : await this.pricedRate(query.failed);
    // Without the failed model's own price there is nothing the replacement can be held under.
    if (!platformPaid && failedRate === null) return null;
    const pool = this.pool(query, catalog, failedRate, await this.chainEntries(query));
    if (pool.length === 0) return null;
    const views = await this.admission.admit(
      query.facts.userId,
      pool.map(({ provider, model }) => ({ provider, model })),
    );
    for (const [index, candidate] of pool.entries()) {
      const view = views.at(index);
      if (view?.refusal !== null) continue;
      if (query.needsVision && !view.supportsVision) continue;
      if (failedRate !== null && !(await this.isWithinPrice(candidate, failedRate, query)))
        continue;
      return {
        provider: candidate.provider,
        model: candidate.model,
        supportsVision: view.supportsVision,
        source: candidate.source,
      };
    }
    return null;
  }

  /** The policy's platform chains: the vision chain first for a pick that reads images. */
  private async chainEntries(query: HighlightFallbackQuery): Promise<HighlightModelRef[]> {
    if (this.policy === undefined) return [];
    try {
      const { config } = await this.policy.byVersion(query.facts.policyVersion);
      const { vision, text } = config.platformModelChains;
      return [...(query.needsVision ? vision : []), ...text].map((ref) => ({
        provider: ref.connector,
        model: ref.model,
      }));
    } catch {
      // The catalog still offers models: only the admin's preferred order is lost.
      this.logger.warn(`the policy chain could not be read jobId=${query.facts.jobId}`);
      return [];
    }
  }

  private pool(
    query: HighlightFallbackQuery,
    catalog: HighlightFallbackCatalog,
    failedRate: HighlightModelRate | null,
    chain: readonly HighlightModelRef[],
  ): Candidate[] {
    const failedProvider = query.failed.provider.toUpperCase();
    const accountOut = isHighlightAccountFault(query.faultCode);
    const usable = (ref: HighlightModelRef): boolean =>
      !query.taken.has(highlightFallbackKey(ref)) &&
      !isHighlightGenerationProvider(ref.provider) &&
      !catalog.downProviders.has(ref.provider.toUpperCase()) &&
      !(accountOut && ref.provider.toUpperCase() === failedProvider);
    const fromChain: Candidate[] = chain.filter(usable).map((ref) => ({
      ...ref,
      source: HighlightReplacementSource.PLATFORM_CHAIN,
      supportsVision: null,
    }));
    const fromCatalog = this.catalogOrder(catalog.models.filter(usable), failedRate).map(
      (entry): Candidate => ({
        provider: entry.provider,
        model: entry.model,
        source: HighlightReplacementSource.CATALOG,
        supportsVision: entry.supportsVision,
      }),
    );
    const seen = new Set<string>();
    const ordered = [...fromChain, ...fromCatalog].filter((entry) => {
      const key = highlightFallbackKey(entry);
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
    // A provider-wide failure (its credit, its outage, a rate limit) makes its other models likely
    // to fail the same way: they go behind the other providers' models.
    const sameProvider = (entry: Candidate): boolean =>
      entry.provider.toUpperCase() === failedProvider;
    const isProviderFault = query.faultCode !== HIGHLIGHT_PICK_FAULT_UNUSABLE;
    const arranged = isProviderFault
      ? [...ordered.filter((entry) => !sameProvider(entry)), ...ordered.filter(sameProvider)]
      : ordered;
    return arranged
      .filter((entry) => !query.needsVision || entry.supportsVision !== false)
      .slice(0, HIGHLIGHT_FALLBACK_SHORTLIST);
  }

  /**
   * The catalog's shortlist order. Only models with a published price are offered. Free: cheapest
   * first (ClawAI pays). Billed: no dearer than the failed model by the published prices, the
   * dearest of those first (the closest to what the user chose). The exact price check follows.
   */
  private catalogOrder(
    models: readonly HighlightFallbackModel[],
    failedRate: HighlightModelRate | null,
  ): HighlightFallbackModel[] {
    const price = (entry: HighlightFallbackModel): number | null =>
      entry.inputMicroUsd === null || entry.outputMicroUsd === null
        ? null
        : entry.inputMicroUsd + entry.outputMicroUsd;
    const priced = models.flatMap((entry) => {
      const total = price(entry);
      return total === null ? [] : [{ entry, total }];
    });
    if (failedRate === null) {
      return priced.sort((a, b) => a.total - b.total).map(({ entry }) => entry);
    }
    const { inputPerMillionMicroUsd: input, outputPerMillionMicroUsd: output } = failedRate.rates;
    const ceiling = (input ?? 0) + (output ?? 0);
    return priced
      .filter(({ total }) => total <= ceiling)
      .sort((a, b) => b.total - a.total)
      .map(({ entry }) => entry);
  }

  private async isWithinPrice(
    candidate: HighlightModelRef,
    failedRate: HighlightModelRate,
    query: HighlightFallbackQuery,
  ): Promise<boolean> {
    const rate = await this.pricedRate(candidate);
    return (
      rate !== null &&
      this.pricing.maxCallMicroUsd(rate, query.size) <=
        this.pricing.maxCallMicroUsd(failedRate, query.size)
    );
  }

  /** The model's own published price; null for a stand-in or no price. An unreadable one throws. */
  private async pricedRate(ref: HighlightModelRef): Promise<HighlightModelRate | null> {
    const rate = await this.pricing.rateFor(ref.provider, ref.model);
    if (rate === null) throw this.unavailable();
    return rate.isPriced && !rate.isFallbackRate ? rate : null;
  }

  private unavailable(): HighlightError {
    return new HighlightError(HighlightErrorCode.HIGHLIGHT_MODEL_UNAVAILABLE);
  }
}
