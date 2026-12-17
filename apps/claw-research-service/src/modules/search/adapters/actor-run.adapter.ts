import { Injectable } from '@nestjs/common';

import { HEALTH_CHECK_TIMEOUT_MS } from '../../../common/constants/search.constants';
import { SearchProviderKind } from '../../../common/enums/search-provider-kind.enum';
import { sha1Short } from '../../../common/utilities/hash.utility';
import { ActorRunClient } from '../../vendor-read/clients/actor-run.client';
import {
  ACTOR_PROVIDER_NAME,
  MICRO_USD_PER_USD,
} from '../../vendor-read/constants/vendor-read.constants';
import { VendorPlatform } from '../../vendor-read/enums/platform-read-kind.enum';
import { VendorReadSettingsService } from '../../vendor-read/services/vendor-read-settings.service';
import { VendorSpendService } from '../../vendor-read/services/vendor-spend.service';
import { VendorReadError, VendorReadFailure } from '../../vendor-read/types/vendor-read-error';
import { VendorSkipReason } from '../../vendor-read/types/vendor-read.types';
import { extractVendorItems } from '../../vendor-read/utilities/vendor-items.utility';
import {
  actorConfigSchema,
  platformReadConfigSchema,
} from '../../vendor-read/schemas/vendor-read-config.schema';
import { vendorReadConfigError } from '../../vendor-read/utilities/vendor-row.utility';
import type { SearchAdapter } from './search-adapter.interface';
import type {
  ProviderHealthResult,
  SearchAdapterContext,
  SearchRequest,
  SearchResponse,
  SearchResult,
} from '../types/search.types';

/**
 * The adapter of an ACTOR_RUN row: one adapter for any Apify-style actor, driven only by the row's
 * `publicConfig.actor` (start a run, poll inside a bound, read the dataset, abort a run that outlives its time;
 * CONTRACTS section 7, ADR-309).
 *
 * It can never be reached from chat research: the row is `deepResearchOnly`, the selection of chat research leaves
 * it out, and this adapter itself refuses any call whose context does not carry a Deep research job. The money
 * for each run is held against the job and day caps first, the vendor is also told the row's cap, and what the
 * vendor reports is booked afterwards. The key only goes in a header (the client).
 */
@Injectable()
export class ActorRunAdapter implements SearchAdapter {
  readonly kind = SearchProviderKind.ACTOR_RUN;

  constructor(
    private readonly client: ActorRunClient,
    private readonly spend: VendorSpendService,
    private readonly settings: VendorReadSettingsService,
  ) {}

  /** Free: asks the vendor who the key belongs to. A run is never started (and never paid) for a health check. */
  async healthCheck(context: SearchAdapterContext): Promise<ProviderHealthResult> {
    const start = Date.now();
    const configError = vendorReadConfigError(this.kind, context.publicConfig);
    if (configError !== null) {
      return {
        healthy: false,
        latencyMs: 0,
        errorMessage: `${ACTOR_PROVIDER_NAME} config is not valid`,
      };
    }
    try {
      await this.client.checkKey(
        context.credentials.apiKey ?? '',
        Math.min(context.timeoutMs, HEALTH_CHECK_TIMEOUT_MS),
      );
      return { healthy: true, latencyMs: Date.now() - start };
    } catch (error) {
      return {
        healthy: false,
        latencyMs: Date.now() - start,
        errorMessage:
          error instanceof Error ? error.message : `${ACTOR_PROVIDER_NAME} check failed`,
      };
    }
  }

  async search(request: SearchRequest, context: SearchAdapterContext): Promise<SearchResponse> {
    const start = Date.now();
    const jobId = context.deepResearchJobId;
    if (jobId === undefined) {
      throw new VendorReadError(
        VendorReadFailure.BLOCKED,
        `${ACTOR_PROVIDER_NAME} is for Deep research jobs only`,
      );
    }
    const config = context.publicConfig;
    const actor = actorConfigSchema.safeParse(config['actor']);
    const read = platformReadConfigSchema.safeParse(config['read']);
    const key = context.credentials.apiKey ?? '';
    if (!actor.success || vendorReadConfigError(this.kind, config) !== null || key.length === 0) {
      throw new VendorReadError(
        VendorReadFailure.BLOCKED,
        `${ACTOR_PROVIDER_NAME} config or key is missing`,
      );
    }
    const platform = read.success ? read.data.platform : VendorPlatform.WEB;
    if (!this.settings.platformEnabled(platform)) {
      throw new VendorReadError(
        VendorReadFailure.BLOCKED,
        `${ACTOR_PROVIDER_NAME} platform is switched off`,
      );
    }
    const held = await this.spend.reserve(
      jobId,
      platform,
      Math.round(actor.data.maxChargeUsd * MICRO_USD_PER_USD),
    );
    if (typeof held === 'string') {
      throw new VendorReadError(
        VendorReadFailure.BLOCKED,
        held === VendorSkipReason.CAP_UNREADABLE
          ? `${ACTOR_PROVIDER_NAME} spend counter is unreadable`
          : `${ACTOR_PROVIDER_NAME} money cap reached`,
      );
    }
    const call = this.settings.call();
    const limit = Math.min(request.maxResults, actor.data.maxItems, call.resultsPerPlatform);
    let cost = 0;
    try {
      await context.onNetworkCall?.();
      const run = await this.client.run(key, actor.data, request.query, {
        runTimeoutSeconds: call.runTimeoutSeconds,
        pollIntervalMs: call.pollIntervalMs,
        callTimeoutMs: call.callTimeoutMs,
        limit,
      });
      cost = run.costMicroUsd;
      const items = extractVendorItems(
        run.items,
        { itemsPath: actor.data.itemsPath ?? '', fields: actor.data.fields, maxItems: limit },
        { textMaxChars: call.textMaxChars },
      );
      if (items === null) {
        throw new VendorReadError(
          VendorReadFailure.UNREADABLE,
          `${ACTOR_PROVIDER_NAME} answer was not readable`,
        );
      }
      await this.spend.settle(held, cost);
      const results = items.flatMap((item, index): SearchResult[] =>
        item.url === undefined
          ? []
          : [
              {
                id: sha1Short(item.url),
                title: item.title ?? item.url,
                url: item.url,
                snippet: item.text?.slice(0, 1_500) ?? null,
                publishedAt: item.publishedAt ?? null,
                freshness: item.publishedAt ?? null,
                score: 1 - index / Math.max(1, items.length),
                providerKind: SearchProviderKind.ACTOR_RUN,
              },
            ],
      );
      return { results, latencyMs: Date.now() - start, costMicroUsd: cost };
    } catch (error) {
      const charged = error instanceof VendorReadError ? error.costMicroUsd : 0;
      await this.spend.settle(held, Math.max(cost, charged));
      throw error;
    }
  }
}
