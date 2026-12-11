import { PLATFORM_CONTENT_ACCEPT_JSON } from '../constants/platform-content.constants';
import { PlatformContentBlockedReason } from '../enums/platform-content-blocked-reason.enum';
import type { PlatformContentKind } from '../enums/platform-content-kind.enum';
import type {
  PlatformContentAdapter,
  PlatformContentContext,
  PlatformContentMatch,
  PlatformContentReadResult,
} from '../types/platform-content.types';
import type { PlatformCaptionSource } from '../types/platform-transcript.types';
import { blocked, isBlocked } from '../utilities/blocked.utility';
import type { OembedUrlMatch } from '../utilities/oembed-match.utility';
import { oembedToRecord, parseOembed } from '../utilities/oembed-parse.utility';
import { addTranscript } from '../utilities/transcript.utility';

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
  /** Where the platform publishes captions without a sign-in (ADR-288). */
  captions?: PlatformCaptionSource;
};

/**
 * One adapter over a documented public oEmbed endpoint. No cookie, no login, no key: the platform answers or
 * it does not. A spec with `captions` also reads the published transcript. YouTube has none here: its captions
 * need a token, so they stay with live-service (ADR-271, ADR-288).
 */
export function createOembedAdapter(spec: OembedAdapterSpec): PlatformContentAdapter {
  return {
    id: spec.id,
    hosts: [spec.host, ...(spec.captions?.hosts ?? [])],
    capabilities: { transcript: spec.captions !== undefined, comments: false },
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
      const record = oembedToRecord(match, data, spec.tweet === true ? { tweet: true } : {});
      const { captions } = spec;
      return captions === undefined
        ? record
        : addTranscript(ctx, record, () => captions.tracks(match, ctx));
    },
  };
}
