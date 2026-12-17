import { PLATFORM_READ_MODE_OF } from '../constants/vendor-read.constants';
import {
  VENDOR_TRY_SAMPLE_MAX_CHARS,
  VENDOR_TRY_SAMPLES,
} from '../constants/vendor-try-samples.constants';
import {
  PlatformReadKind,
  PlatformReadMode,
  VendorPlatform,
} from '../enums/platform-read-kind.enum';
import { redditPostParts } from './reddit-post-link.utility';
import { handleOf, KEYWORD_READ_KINDS, keywordInputFor } from './vendor-input-for.utility';
import { vendorPublicLink, vendorQueryOf } from './vendor-input.utility';
import { vendorPlatformOfLink } from './vendor-platform.utility';

const MODE_OF_KIND: ReadonlyMap<string, PlatformReadMode> = new Map(
  Object.entries(PLATFORM_READ_MODE_OF),
);

/** What a Try shows as the sample (`shown`) and what the row is given (`input`). */
export type TrySample = { shown: string; input: string };

/**
 * The sample a Try or Test sends to a row of `what`: the admin's own text when given, else the safe default. The
 * text goes through the very checks a job's input goes through (a public link on the row's own platform, a plain
 * public handle, search words with no email or key in them), so a Try can never send more than a job could.
 * Null when the text is not allowed for this kind of row.
 */
export function trySampleFor(
  what: PlatformReadKind,
  platform: VendorPlatform,
  override: string | undefined,
): TrySample | null {
  const typed = override?.trim() ?? '';
  const text = typed === '' ? (VENDOR_TRY_SAMPLES.get(what) ?? '') : typed;
  if (text.length > VENDOR_TRY_SAMPLE_MAX_CHARS) {
    return null;
  }
  if (MODE_OF_KIND.get(what) === PlatformReadMode.LINK) {
    const link = vendorPublicLink(text);
    const onPlatform =
      link !== null && (platform === VendorPlatform.WEB || vendorPlatformOfLink(link) === platform);
    const postOk =
      what !== PlatformReadKind.REDDIT_POST || (link !== null && redditPostParts(link) !== null);
    return link !== null && onPlatform && postOk ? { shown: link, input: link } : null;
  }
  if (KEYWORD_READ_KINDS.has(what)) {
    const words = vendorQueryOf(text);
    const input = words === null ? null : keywordInputFor(what, words);
    return words === null || input === null ? null : { shown: words, input };
  }
  const handle = handleOf(text);
  return handle === null ? null : { shown: handle, input: handle };
}
