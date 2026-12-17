import { Injectable } from '@nestjs/common';

import { sha1Short } from '../../../common/utilities/hash.utility';
import { SearchProviderKind } from '../../../common/enums/search-provider-kind.enum';
import {
  type PlatformReadKind,
  PlatformReadMode,
  VendorPlatform,
} from '../enums/platform-read-kind.enum';
import {
  SOCIAL_SNIPPET_MAX_CHARS,
  SOCIAL_TITLE_FALLBACK_CHARS,
  VENDOR_PLATFORM_LABEL,
} from '../constants/vendor-read.constants';
import {
  type SocialSearchOutcome,
  type SocialSearchRequest,
  type SocialSearchResult,
  type SocialSearchSkip,
  type VendorItem,
  type VendorRowEntry,
  VendorSkipReason,
} from '../types/vendor-read.types';
import {
  handleOf,
  KEYWORD_READ_KINDS,
  keywordInputFor,
} from '../utilities/vendor-input-for.utility';
import { vendorQueryOf } from '../utilities/vendor-input.utility';
import { VendorReadService } from './vendor-read.service';

/**
 * Social search for Deep research jobs (ADR-309, plan 13.7b): given search words and the platforms that fit, it
 * asks the enabled vendor rows and returns ordinary search results, each with its platform, the author's public
 * handle, the date and the link, for the discovery step to merge. It runs in every job whose platform switches and
 * rows are on; at a money cap or after any vendor failure a platform is skipped and the rest go on. It never
 * throws for a vendor reason: a job does not fail because a vendor did.
 */
@Injectable()
export class SocialSearchService {
  constructor(private readonly vendor: VendorReadService) {}

  async search(request: SocialSearchRequest, signal?: AbortSignal): Promise<SocialSearchOutcome> {
    const query = vendorQueryOf(request.query);
    const outcome: SocialSearchOutcome = { results: [], skipped: [], costMicroUsd: 0 };
    if (query === null) {
      return outcome;
    }
    const seen = new Set<string>();
    for (const platform of this.platformsOf(request)) {
      const entries = (await this.vendor.rowsFor(platform, PlatformReadMode.SEARCH)).filter(
        (entry) => KEYWORD_READ_KINDS.has(entry.row.what),
      );
      await this.searchPlatform(platform, entries, request, query, seen, outcome, signal);
    }
    return outcome;
  }

  /** The public posts of one handle or channel name (a profile row), as results. Same rules as `search`. */
  async readHandle(
    jobId: string,
    what: PlatformReadKind,
    platform: VendorPlatform,
    handle: string,
    signal?: AbortSignal,
  ): Promise<SocialSearchOutcome> {
    const outcome: SocialSearchOutcome = { results: [], skipped: [], costMicroUsd: 0 };
    const bare = handleOf(handle);
    if (bare === null) {
      return outcome;
    }
    const entries = (await this.vendor.rowsFor(platform, PlatformReadMode.SEARCH)).filter(
      (entry) => entry.row.what === what,
    );
    await this.searchPlatform(
      platform,
      entries,
      { jobId, query: bare, languages: [] },
      bare,
      new Set<string>(),
      outcome,
      signal,
      true,
    );
    return outcome;
  }

  private platformsOf(request: SocialSearchRequest): VendorPlatform[] {
    const wanted = request.platforms ?? Object.values(VendorPlatform);
    return Object.values(VendorPlatform).filter(
      (platform) => platform !== VendorPlatform.WEB && wanted.includes(platform),
    );
  }

  private async searchPlatform(
    platform: VendorPlatform,
    entries: readonly VendorRowEntry[],
    request: SocialSearchRequest,
    query: string,
    seen: Set<string>,
    outcome: SocialSearchOutcome,
    signal: AbortSignal | undefined,
    raw = false,
  ): Promise<void> {
    let skip: SocialSearchSkip | null = null;
    for (const entry of entries) {
      const input = raw ? query : keywordInputFor(entry.row.what, query);
      if (input === null) {
        continue;
      }
      if (this.overBudget(entry, request, outcome)) {
        skip = { platform, reason: VendorSkipReason.JOB_CAP };
        continue;
      }
      const called = await this.vendor.call(entry, request.jobId, input, signal);
      outcome.costMicroUsd += called.costMicroUsd;
      if (called.result === null) {
        skip = { platform, reason: called.skipped };
        continue;
      }
      skip = null;
      this.addResults(platform, entry, called.result.items, seen, outcome);
      // The first row of a platform that delivers is enough; the next one is the fallback only.
      if (called.result.items.length > 0) {
        break;
      }
    }
    if (skip !== null) {
      outcome.skipped.push(skip);
    }
  }

  /** True when the row could cost more than the money the caller has left under the job's cap. */
  private overBudget(
    entry: VendorRowEntry,
    request: SocialSearchRequest,
    outcome: SocialSearchOutcome,
  ): boolean {
    const budget = request.budgetMicroUsd;
    return (
      budget !== undefined &&
      budget !== null &&
      entry.row.reserveMicroUsd > budget - outcome.costMicroUsd
    );
  }

  private addResults(
    platform: VendorPlatform,
    entry: VendorRowEntry,
    items: readonly VendorItem[],
    seen: Set<string>,
    outcome: SocialSearchOutcome,
  ): void {
    const usable: VendorItem[] = [];
    for (const item of items) {
      if (item.url !== undefined && !seen.has(item.url)) {
        seen.add(item.url);
        usable.push(item);
      }
    }
    for (const [index, item] of usable.entries()) {
      const url = item.url as string;
      outcome.results.push(this.resultOf(platform, entry, item, url, index, usable.length));
    }
  }

  private resultOf(
    platform: VendorPlatform,
    entry: VendorRowEntry,
    item: VendorItem,
    url: string,
    index: number,
    count: number,
  ): SocialSearchResult {
    const label = VENDOR_PLATFORM_LABEL.get(platform) ?? platform;
    const text = item.text;
    return {
      id: sha1Short(url),
      title: item.title ?? `${label}: ${(text ?? url).slice(0, SOCIAL_TITLE_FALLBACK_CHARS)}`,
      url,
      snippet: text === undefined ? null : text.slice(0, SOCIAL_SNIPPET_MAX_CHARS),
      publishedAt: item.publishedAt ?? null,
      freshness: item.publishedAt ?? null,
      score: 1 - index / Math.max(1, count),
      providerKind: SearchProviderKind[entry.row.kind],
      providers: [entry.row.name],
      ...(text === undefined ? {} : { pageText: text }),
      platform: label,
      authorHandle: item.author ?? null,
    };
  }
}
