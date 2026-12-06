import { PLATFORM_CONTENT_ACCEPT_HTML } from '../constants/platform-content.constants';
import type {
  PlatformContentAdapter,
  PlatformContentContext,
  PlatformContentMatch,
  PlatformContentReadResult,
} from '../types/platform-content.types';
import { isBlocked } from '../utilities/blocked.utility';
import type { SocialOgAdapterSpec } from './social-adapter.types';
import { fetchOrBlock } from './social-json.util';
import { parseOgTags } from './social-og.util';
import { socialRecord } from './social-record.util';

/**
 * One adapter over the og/twitter meta tags a platform shows to anyone who is not signed in. Reads one page,
 * never goes deeper, never fakes content: what the spec's `interpret` cannot honestly fill becomes a blocked result.
 */
export function createSocialOgAdapter(spec: SocialOgAdapterSpec): PlatformContentAdapter {
  return {
    id: spec.id,
    hosts: spec.hosts,
    capabilities: { transcript: false, comments: false },
    match(url: URL): PlatformContentMatch | null {
      const found = spec.matchUrl(url);
      return found === null ? null : { platform: spec.platform, ...found };
    },
    async read(
      match: PlatformContentMatch,
      ctx: PlatformContentContext,
    ): Promise<PlatformContentReadResult> {
      const fetched = await fetchOrBlock(
        ctx,
        spec.platform,
        match.params['fetchUrl'] ?? '',
        PLATFORM_CONTENT_ACCEPT_HTML,
      );
      if (isBlocked(fetched)) {
        return fetched;
      }
      const result = spec.interpret({ og: parseOgTags(fetched.text), html: fetched.text, match });
      return isBlocked(result) ? result : socialRecord(match, result);
    },
  };
}
