import { PLATFORM_CONTENT_ACCEPT_JSON } from '../constants/platform-content.constants';
import { PlatformContentBlockedReason } from '../enums/platform-content-blocked-reason.enum';
import type { PlatformContentKind } from '../enums/platform-content-kind.enum';
import type {
  PlatformContentAdapter,
  PlatformContentContext,
  PlatformContentMatch,
  PlatformContentReadResult,
} from '../types/platform-content.types';
import { blocked, isBlocked } from '../utilities/blocked.utility';
import type { OembedUrlMatch } from '../utilities/oembed-match.utility';
import { oembedToRecord, parseOembed } from '../utilities/oembed-parse.utility';

export type OembedAdapterSpec = {
  id: string;
  platform: string;
  kind: PlatformContentKind;
  /** The one fixed host of the oEmbed endpoint. */
  host: string;
  /** Pure match on the URL a person pastes. */
  matchUrl: (url: URL) => OembedUrlMatch | null;
  /** The documented public oEmbed endpoint for a canonical URL. */
  endpoint: (canonicalUrl: string) => string;
  /** The oEmbed `html` carries the post text (X). */
  tweet?: boolean;
};

/**
 * One adapter over a documented public oEmbed endpoint. No cookie, no login, no key: the platform answers or
 * it does not. YouTube captions are NOT read here (capability `transcript` stays false; the yt-dlp path lives
 * in live-service, ADR-271).
 */
export function createOembedAdapter(spec: OembedAdapterSpec): PlatformContentAdapter {
  return {
    id: spec.id,
    hosts: [spec.host],
    capabilities: { transcript: false, comments: false },
    match(url: URL): PlatformContentMatch | null {
      const found = spec.matchUrl(url);
      return found === null
        ? null
        : {
            platform: spec.platform,
            canonicalUrl: found.canonicalUrl,
            kind: spec.kind,
            params: found.params,
          };
    },
    async read(
      match: PlatformContentMatch,
      ctx: PlatformContentContext,
    ): Promise<PlatformContentReadResult> {
      const fetched = await ctx.fetchPublic(spec.endpoint(match.canonicalUrl), {
        accept: PLATFORM_CONTENT_ACCEPT_JSON,
      });
      if (isBlocked(fetched)) {
        return fetched;
      }
      const data = parseOembed(fetched.text);
      if (data === null) {
        return blocked(
          PlatformContentBlockedReason.NOT_FOUND,
          `${spec.platform} returned no readable public data for this link.`,
        );
      }
      return oembedToRecord(match, data, spec.tweet === true ? { tweet: true } : {});
    },
  };
}
