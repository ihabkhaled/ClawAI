import { PlatformContentBlockedReason } from '../enums/platform-content-blocked-reason.enum';
import { PlatformContentKind } from '../enums/platform-content-kind.enum';
import type {
  PlatformContentAdapter,
  PlatformContentMatch,
  PlatformContentReadResult,
} from '../types/platform-content.types';
import { blocked } from '../utilities/blocked.utility';
import { bareHost, hostIs, pathSegments } from '../utilities/url.utility';
import { createOembedAdapter } from './oembed-adapter.factory';

const CHANNEL_NAME = /^@[\w.%-]{1,80}$/u;
const CLAIM_NAME = /^[\w.%~-]{1,200}$/u;
const CLAIM_ID = /^[0-9a-f]{1,40}$/iu;

/** `name` or `name:claimId`, both parts checked on their own. */
function isClaimPart(value: string, name: RegExp): boolean {
  const [base = '', id, ...extra] = value.split(':');
  return extra.length === 0 && name.test(base) && (id === undefined || CLAIM_ID.test(id));
}
const VK_VIDEO = /^video-?\d{1,12}_\d{1,12}$/u;

/** Odysee's documented public oEmbed (`/$/oembed`); an unknown claim answers plain text, read as not found. */
export const ODYSEE_ADAPTER: PlatformContentAdapter = createOembedAdapter({
  id: 'misc-odysee',
  platform: 'Odysee',
  kind: PlatformContentKind.VIDEO,
  host: 'odysee.com',
  matchUrl: (url) => {
    const [channel, claim, ...extra] = pathSegments(url);
    if (
      bareHost(url) !== 'odysee.com' ||
      extra.length > 0 ||
      channel === undefined ||
      claim === undefined
    ) {
      return null;
    }
    return isClaimPart(channel, CHANNEL_NAME) && isClaimPart(claim, CLAIM_NAME)
      ? { canonicalUrl: `https://odysee.com/${channel}/${claim}`, params: { channel, claim } }
      : null;
  },
  endpoint: (url) => `https://odysee.com/$/oembed?url=${encodeURIComponent(url)}&format=json`,
});

/**
 * VK video: the public player pages are not readable without a session, so the link is answered honestly and
 * nothing is fetched (no hosts). Never worked around.
 */
export const VK_VIDEO_ADAPTER: PlatformContentAdapter = {
  id: 'misc-vk-video',
  hosts: [],
  capabilities: { transcript: false, comments: false },
  match(url: URL): PlatformContentMatch | null {
    const [first] = pathSegments(url);
    if (
      !hostIs(url, 'vk.com', 'vk.ru', 'vkvideo.ru') ||
      first === undefined ||
      !VK_VIDEO.test(first)
    ) {
      return null;
    }
    return {
      platform: 'VK Video',
      canonicalUrl: `https://${bareHost(url)}/${first}`,
      kind: PlatformContentKind.VIDEO,
      params: { id: first },
    };
  },
  read(): Promise<PlatformContentReadResult> {
    return Promise.resolve(
      blocked(
        PlatformContentBlockedReason.UNSUPPORTED,
        'VK video pages are not read by this reader.',
      ),
    );
  },
};
