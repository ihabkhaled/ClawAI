import { Injectable } from '@nestjs/common';

import type {
  DeepJobSocialAdapterOutcome,
  DeepJobSocialAdapterRequest,
} from '../types/deep-job-social.types';
import { SocialSearchService } from './social-search.service';

/**
 * The bridge to Deep research's social port. `jobId` becomes the job the vendor money is counted against, so the
 * per-job and per-day caps hold; it never reaches a vendor. Skips (a cap, a switch, an out-of-credit row) are not
 * errors: the job simply gets fewer results.
 *
 * `VendorReadModule` binds it as `DeepJobSocialSearchPort`, and the deep-research module imports that module.
 */
@Injectable()
export class DeepJobSocialAdapter {
  constructor(private readonly social: SocialSearchService) {}

  async search(request: DeepJobSocialAdapterRequest): Promise<DeepJobSocialAdapterOutcome> {
    const outcome = await this.social.search({
      jobId: request.jobId,
      query: request.query,
      languages: request.languages,
      budgetMicroUsd: request.budgetMicroUsd ?? null,
    });
    return {
      results: outcome.results.map((result) => ({
        url: result.url,
        title: result.title,
        snippet: result.snippet,
        publishedAt: result.publishedAt,
        platform: result.platform,
      })),
      costMicroUsd: outcome.costMicroUsd,
    };
  }
}
