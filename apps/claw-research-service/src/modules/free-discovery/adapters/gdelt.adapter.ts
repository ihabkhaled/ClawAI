import { Injectable } from '@nestjs/common';

import {
  FREE_SOURCE_HOSTS,
  GDELT_DOC_URL,
  GDELT_LANGUAGE_CODES_BY_NAME,
} from '../constants/free-discovery.constants';
import { gdeltReplySchema } from '../schemas/free-source-reply.schemas';
import { FreeSourceRateLimitedError } from '../errors/free-source-rate-limited.error';
import { FreeSourceId } from '../enums/free-source-id.enum';
import { gdeltQueryOf, gdeltSeenDateToIso } from '../utilities/gdelt-query.utility';
import { freeSourceGet, parseFreeSourceJson } from '../utilities/free-source-http.utility';
import type {
  FreeSourceAdapter,
  FreeSourceHit,
  FreeSourceRequest,
} from '../types/free-discovery.types';

/**
 * GDELT DOC 2.0, a free public news index in many languages (https://api.gdeltproject.org). GDELT asks for at most one
 * request every 5 seconds; the service paces calls at that limit. Only article links and headlines are taken: a reply
 * is hostile input, parsed against a schema and size-capped before anything is used. If a country filter makes GDELT
 * answer with an error text instead of JSON, the call is repeated once without that country.
 */
@Injectable()
export class GdeltAdapter implements FreeSourceAdapter {
  readonly id = FreeSourceId.GDELT;

  isReady(): boolean {
    return true;
  }

  async search(request: FreeSourceRequest): Promise<FreeSourceHit[]> {
    const withCountry = gdeltQueryOf(request.query, request.language, request.country);
    if (withCountry === null) {
      return [];
    }
    try {
      return await this.ask(withCountry, request);
    } catch (error) {
      const withoutCountry = gdeltQueryOf(request.query, request.language, null);
      if (request.country === null || withoutCountry === null || withoutCountry === withCountry) {
        throw error;
      }
      if (error instanceof FreeSourceRateLimitedError) {
        throw error;
      }
      return this.ask(withoutCountry, request);
    }
  }

  private async ask(query: string, request: FreeSourceRequest): Promise<FreeSourceHit[]> {
    const params = new URLSearchParams({
      query,
      mode: 'artlist',
      format: 'json',
      maxrecords: String(request.maxResults),
      timespan: `${String(request.lookbackDays)}d`,
      sort: 'hybridrel',
    });
    const body = await freeSourceGet(`${GDELT_DOC_URL}?${params.toString()}`, {
      label: this.id,
      hosts: FREE_SOURCE_HOSTS.get(this.id) ?? new Set(),
      maxBytes: request.maxBytes,
      timeoutMs: request.timeoutMs,
      beforeCall: request.beforeCall,
    });
    return this.parse(body);
  }

  parse(body: string): FreeSourceHit[] {
    if (body.trim().length === 0) {
      return [];
    }
    const parsed = gdeltReplySchema.safeParse(parseFreeSourceJson(body, this.id));
    if (!parsed.success) {
      throw new Error(`${this.id} reply does not match the expected shape`);
    }
    return (parsed.data.articles ?? []).map((article) => ({
      url: article.url,
      title: article.title ?? '',
      snippet: article.domain ?? '',
      publishedAt: gdeltSeenDateToIso(article.seendate),
      language: GDELT_LANGUAGE_CODES_BY_NAME.get((article.language ?? '').toLowerCase()) ?? null,
    }));
  }
}
