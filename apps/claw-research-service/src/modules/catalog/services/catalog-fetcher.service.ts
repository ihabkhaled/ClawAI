import { Injectable } from '@nestjs/common';

import { ResearchErrorCode } from '../../../common/enums/research-error-code.enum';
import { BusinessException } from '../../../common/errors/business.exception';
import { CATALOG_HTTP_ERROR_FLOOR } from '../constants/catalog.constants';
import { FetchService } from '../../fetch/services/fetch.service';
import { CatalogFetchFailure } from '../enums/catalog-fetch-failure.enum';
import type { CatalogFetcher } from '../types/catalog-reader.types';

/**
 * The readers' one network door: the product's own fetch chain (`FetchService`: domain policy, robots.txt, SSRF checks,
 * size cap, cache, escalation tiers). A refusal, a timeout or an error status is "not readable", never an exception
 * and never a second route around the block; `failures` learns which URL was refused by policy (robots.txt, domain
 * policy, a blocked address) and which just failed. XML keeps its whole body; JSON arrives as the chain keeps it.
 */
@Injectable()
export class CatalogFetcherService {
  constructor(private readonly fetchService: FetchService) {}

  forUser(userId: string, failures: Map<string, CatalogFetchFailure>): CatalogFetcher {
    return async (url) => {
      try {
        const page = await this.fetchService.fetchPage(userId, { url });
        if (page.httpStatus >= CATALOG_HTTP_ERROR_FLOOR) {
          failures.set(url, CatalogFetchFailure.UNREADABLE);
          return null;
        }
        return {
          finalUrl: page.finalUrl,
          mimeType: page.mimeType,
          body: page.rawHtml ?? page.content,
          feedUrls: page.metadata?.feedUrls ?? [],
          jsonLd: page.metadata?.jsonLd ?? [],
        };
      } catch (error) {
        failures.set(url, this.failureOf(error));
        return null;
      }
    };
  }

  private failureOf(error: unknown): CatalogFetchFailure {
    const refused =
      error instanceof BusinessException &&
      (error.code === String(ResearchErrorCode.FETCH_ROBOTS_DISALLOWED) ||
        error.code === String(ResearchErrorCode.FETCH_URL_BLOCKED) ||
        error.code === String(ResearchErrorCode.DOMAIN_BLOCKED));
    return refused ? CatalogFetchFailure.REFUSED : CatalogFetchFailure.UNREADABLE;
  }
}
