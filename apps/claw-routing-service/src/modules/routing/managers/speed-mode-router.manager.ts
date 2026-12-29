import { Injectable, Logger } from '@nestjs/common';
import { CachedSettingsReader } from '@claw/shared-settings';

import { MODEL_COST_CATALOG_BATCH_SIZE } from '../../router-models/constants/model-cost-catalog.constants';
import { MicroUsdPerUsd } from '../../router-models/constants/model-cost.constants';
import { ModelCostService } from '../../router-models/services/model-cost.service';
import type { ProviderPriceLists } from '../../router-models/types/model-cost-price-lists.types';
import { routingSettingsRegistry } from '../../tunable-settings/settings/routing.settings';
import { PICKED_MODEL_NON_CHAT_ID_PATTERN } from '../constants/picked-model-substitute.constants';
import { RoutingMode } from '../../../generated/prisma';
import type { EligibleDeploymentRecord } from '../types/model-deployment.types';
import type { FallbackEntry, RoutingContext } from '../types/routing.types';
import type { PricedCandidate, SpeedMode } from '../types/speed-mode.types';
import { compareCandidates, interleaveProviders } from '../utilities/speed-mode-ranking.utility';
import { CloudRouterEligibilityManager } from './cloud-router-eligibility.manager';

/**
 * The speed modes' candidate order (LOW_LATENCY, HIGH_REASONING).
 *
 * Both want the same list the AUTO router is allowed to pick from — the plan,
 * admin exposure and connector health are already applied by
 * `CloudRouterEligibilityManager.resolveEligibleDeployments` — and they differ
 * only in which end of the price range is first. So this ranks; it never
 * decides. Which model answers is still the caller's pick from the head of
 * the returned list.
 *
 * Four rules are load-bearing:
 *   1. An unpriced model is dropped, not ranked last. A rate nobody published
 *      is not "cheap" (rule 00), and a speed mode that answered with it would
 *      be choosing on a number it does not have.
 *   2. Modality fit stays ahead of price. A model that cannot read the turn's
 *      attachment is never put first merely because it is cheapest.
 *   3. A model that is not a text-chat model (speech, video, image, embeddings)
 *      is dropped in both modes before any price lookup: it cannot answer the turn.
 *   4. HIGH_REASONING drops candidates dearer than
 *      `routing.speedThoroughMaxOutputUsdPerMillion`, so the dearest pick stays one
 *      the admin set a ceiling for.
 *
 * The returned list is interleaved across providers (`interleaveProviders`): a
 * fallback on the provider that just failed tends to fail with it.
 */
@Injectable()
export class SpeedModeRouterManager {
  private readonly logger = new Logger(SpeedModeRouterManager.name);

  constructor(
    private readonly eligibility: CloudRouterEligibilityManager,
    private readonly modelCosts: ModelCostService,
    private readonly settings: CachedSettingsReader,
  ) {}

  /**
   * Every eligible candidate the turn can afford to run, best first for
   * `mode`. Both speed modes ask for no cut (`Number.MAX_SAFE_INTEGER`): the
   * price order is the whole ranking, and truncating before sorting would
   * rank an arbitrary prefix.
   */
  async rank(context: RoutingContext, mode: SpeedMode): Promise<FallbackEntry[]> {
    const eligible = await this.eligibility.resolveEligibleDeployments(
      context,
      Number.MAX_SAFE_INTEGER,
    );
    if (eligible.length === 0) {
      return [];
    }
    const priced = await this.priceCandidates(eligible);
    // Read at the moment of use, so an admin change applies to the next turn.
    const maxOutputMicroUsd =
      mode === RoutingMode.HIGH_REASONING ? this.thoroughMaxOutputMicroUsd() : null;
    const withinCeiling =
      maxOutputMicroUsd === null
        ? priced
        : priced.filter((candidate) => candidate.outputPerMillionMicroUsd <= maxOutputMicroUsd);
    const ranked = withinCeiling.sort((a, b) => compareCandidates(a, b, mode));
    this.logger.debug(
      `rank: mode=${mode} thread=${context.threadId ?? 'none'} eligible=${String(eligible.length)} ` +
        `priced=${String(ranked.length)} first=${
          ranked[0] === undefined ? 'none' : `${ranked[0].entry.provider}/${ranked[0].entry.model}`
        }`,
    );
    return interleaveProviders(ranked.map((candidate) => candidate.entry));
  }

  /** The Thorough ceiling in the catalog's micro-USD unit: the setting is dollars per million tokens. */
  private thoroughMaxOutputMicroUsd(): number {
    return (
      this.settings.get(routingSettingsRegistry.settings.speedThoroughMaxOutputUsdPerMillion) *
      MicroUsdPerUsd
    );
  }

  /**
   * Prices the eligible deployments in bounded batches, reading each provider's
   * price list once per call — the same shape as `resolveCostClasses`. Each
   * lookup is up to three queries, and a speed-mode turn should not take
   * hundreds of sequential round trips to answer.
   */
  private async priceCandidates(
    eligible: ReadonlyArray<EligibleDeploymentRecord>,
  ): Promise<PricedCandidate[]> {
    const priced: PricedCandidate[] = [];
    const priceLists: ProviderPriceLists = {};
    for (let start = 0; start < eligible.length; start += MODEL_COST_CATALOG_BATCH_SIZE) {
      const batch = eligible.slice(start, start + MODEL_COST_CATALOG_BATCH_SIZE);
      const snapshots = await Promise.all(
        batch.map(async (deployment) => ({
          deployment,
          snapshot: await this.modelCosts.getSnapshot(
            deployment.provider,
            deployment.providerModelId,
            priceLists,
          ),
        })),
      );
      for (const { deployment, snapshot } of snapshots) {
        // A speech, video, image or embedding model cannot answer a chat turn.
        if (PICKED_MODEL_NON_CHAT_ID_PATTERN.test(deployment.providerModelId)) {
          continue;
        }
        // An unpriced model has no price to sort on: it is not offered here.
        if (!snapshot.isPriced || snapshot.outputPerMillionMicroUsd === null) {
          continue;
        }
        priced.push({
          entry: { provider: deployment.provider, model: deployment.providerModelId },
          outputPerMillionMicroUsd: snapshot.outputPerMillionMicroUsd,
          modalityFit: deployment.modalityFit,
        });
      }
    }
    return priced;
  }
}
