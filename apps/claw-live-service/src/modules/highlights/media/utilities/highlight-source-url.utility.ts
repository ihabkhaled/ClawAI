// What a pasted link must look like before the registry reads it. Pure.

import { HighlightErrorCode } from '@claw/shared-types';

import { sha256Hex } from '../../../../common/utilities/hash.utility';
import type { PlatformResolution } from '../../../sources/types/platform.types';
import { resolvePlatformUrl } from '../../../sources/utilities/platform-registry.utility';
import { HIGHLIGHT_SOURCE_URL_MAX_CHARS } from '../../contracts/constants/highlight-limits.constants';
import { HighlightError } from '../../contracts/errors/highlight.error';
import type { HighlightIdentifiedSource } from '../types/highlight-media-module.types';

function unsupported(): HighlightError {
  return new HighlightError(HighlightErrorCode.HIGHLIGHT_SOURCE_UNSUPPORTED);
}

/** A web URL without credentials, short enough both as typed and as normalized. */
function parseWebUrl(raw: string): URL {
  if (raw.length > HIGHLIGHT_SOURCE_URL_MAX_CHARS) throw unsupported();
  let url: URL;
  try {
    url = new URL(raw.trim());
  } catch {
    throw unsupported();
  }
  const web = url.protocol === 'https:' || url.protocol === 'http:';
  const plain = url.username === '' && url.password === '';
  if (!web || !plain || url.href.length > HIGHLIGHT_SOURCE_URL_MAX_CHARS) throw unsupported();
  return url;
}

/**
 * The registry row of a pasted link: a known platform that can be read. A raw playlist, a refused
 * platform or an unknown host is unsupported: there is no generic reader.
 */
export function parseHighlightSource(raw: string): { url: URL; resolution: PlatformResolution } {
  const url = parseWebUrl(raw);
  const resolution = resolvePlatformUrl(url);
  const readable =
    resolution !== null &&
    resolution.definition.refusalCode === null &&
    resolution.definition.capability !== null;
  if (!readable) throw unsupported();
  return { url, resolution };
}

/**
 * The shape of a canonical watch URL: https, the default port, no credentials. A tool is never given
 * anything else (so it can neither read a local file nor be steered to another port). Not
 * re-parsed with the registry: TikTok's author-less form does not parse back.
 */
export function isHighlightWatchUrl(watchUrl: string): boolean {
  if (watchUrl.length > HIGHLIGHT_SOURCE_URL_MAX_CHARS) return false;
  try {
    const url = new URL(watchUrl);
    return (
      url.href.startsWith('https://') &&
      watchUrl.startsWith('https://') &&
      url.port === '' &&
      url.username === '' &&
      url.password === ''
    );
  } catch {
    return false;
  }
}

/** What the registry made of a link: the platform and the canonical URL yt-dlp receives. */
export function toHighlightSource(
  url: URL,
  resolution: PlatformResolution,
): HighlightIdentifiedSource {
  const { definition, match } = resolution;
  if (!isHighlightWatchUrl(match.watchUrl)) throw unsupported();
  return {
    sourceUrl: url.href,
    platform: definition.platform,
    watchUrl: match.watchUrl,
    sourceIdentity: sha256Hex(`${definition.platform}:${match.id}`),
  };
}
