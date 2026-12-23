import { FileOrigin, MediaLinkFailureCode } from '@claw/shared-types';

import { sha256Hex } from '../../../common/utilities/hash.utility';
import {
  parseHighlightSource,
  toHighlightSource,
} from '../../highlights/media/utilities/highlight-source-url.utility';
import type { HighlightIdentifiedSource } from '../../highlights/media/types/highlight-media-module.types';
import type { PlatformResolution } from '../../sources/types/platform.types';
import { MEDIA_LINK_SOURCE_HASH_LENGTH } from '../constants/media-link.constants';
import { MediaLinkError } from '../errors/media-link.error';
import type { MediaLinkProvenance } from '../types/media-link.types';

/**
 * The registry row of a link, or UNSUPPORTED_LINK. No network request: chat relies on an
 * off-registry link costing nothing.
 */
export function identifyMediaLink(raw: string): { url: URL; resolution: PlatformResolution } {
  try {
    return parseHighlightSource(raw);
  } catch {
    throw new MediaLinkError(MediaLinkFailureCode.UNSUPPORTED_LINK);
  }
}

/** The canonical source of a followed link: the only URL a tool is ever given. */
export function toMediaLinkSource(
  url: URL,
  resolution: PlatformResolution,
): HighlightIdentifiedSource {
  try {
    return toHighlightSource(url, resolution);
  } catch {
    throw new MediaLinkError(MediaLinkFailureCode.UNSUPPORTED_LINK);
  }
}

/** The origin written on every file made from this link. The address itself is never kept. */
export function mediaLinkProvenance(source: HighlightIdentifiedSource): MediaLinkProvenance {
  return {
    origin: FileOrigin.PLATFORM,
    platform: source.platform,
    sourceHash: sha256Hex(source.watchUrl).slice(0, MEDIA_LINK_SOURCE_HASH_LENGTH),
  };
}
