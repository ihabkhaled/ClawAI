import { Injectable } from '@nestjs/common';

import { AppConfig } from '../../../app/config/app.config';
import { FREE_SOURCE_HOSTS, MARGINALIA_SEARCH_URL } from '../constants/free-discovery.constants';
import { marginaliaReplySchema } from '../schemas/free-source-reply.schemas';
import { FreeSourceId } from '../enums/free-source-id.enum';
import { freeSourceGet, parseFreeSourceJson } from '../utilities/free-source-http.utility';
import type {
  FreeSourceAdapter,
  FreeSourceHit,
  FreeSourceRequest,
} from '../types/free-discovery.types';

/**
 * Marginalia search, an independent index of the small web: personal sites, blogs and old pages that large engines
 * rank low. Its API needs a key sent in the `API-Key` header (`MARGINALIA_API_KEY`). The shared `public` key is meant
 * for trying it out and is never used here. Marginalia's own terms allow free non-commercial use under CC-BY-NC-SA 4.0;
 * a commercial service needs a commercial subscription key from its maintainer. Without a key the source is skipped
 * quietly.
 */
@Injectable()
export class MarginaliaAdapter implements FreeSourceAdapter {
  readonly id = FreeSourceId.MARGINALIA;

  isReady(): boolean {
    return this.key() !== undefined;
  }

  async search(request: FreeSourceRequest): Promise<FreeSourceHit[]> {
    const key = this.key();
    if (key === undefined || request.query.trim().length === 0) {
      return [];
    }
    const params = new URLSearchParams({
      query: request.query.slice(0, 200),
      count: String(request.maxResults),
    });
    const body = await freeSourceGet(`${MARGINALIA_SEARCH_URL}?${params.toString()}`, {
      label: this.id,
      hosts: FREE_SOURCE_HOSTS.get(this.id) ?? new Set(),
      maxBytes: request.maxBytes,
      timeoutMs: request.timeoutMs,
      headers: { 'API-Key': key },
      beforeCall: request.beforeCall,
    });
    return this.parse(body);
  }

  parse(body: string): FreeSourceHit[] {
    const parsed = marginaliaReplySchema.safeParse(parseFreeSourceJson(body, this.id));
    if (!parsed.success) {
      throw new Error(`${this.id} reply does not match the expected shape`);
    }
    return (parsed.data.results ?? []).map((result) => ({
      url: result.url,
      title: result.title ?? '',
      snippet: result.description ?? '',
      publishedAt: null,
      language: null,
    }));
  }

  private key(): string | undefined {
    const key = AppConfig.get().MARGINALIA_API_KEY;
    return key !== undefined && key !== 'public' ? key : undefined;
  }
}
