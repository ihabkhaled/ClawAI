import { type PlatformContentKind } from '../../platform-content/enums/platform-content-kind.enum';
import { PlatformContentProvenance } from '../../platform-content/enums/platform-content-provenance.enum';
import type {
  PlatformContentComment,
  PlatformContentRecord,
} from '../../platform-content/types/platform-content.types';
import { PlatformReadKind, type VendorPlatform } from '../enums/platform-read-kind.enum';
import { VENDOR_PLATFORM_LABEL } from '../constants/vendor-read.constants';
import type { VendorItem } from '../types/vendor-read.types';

/** invariant(wire): the fixed label of a vendor copy in a record. Nothing of the vendor's reply is in it. */
export const VENDOR_COPY_WARNING =
  'Read through a paid collecting service of public content: an excerpt, not the live page.';

/** What one vendor row delivered for a link. */
export type VendorLinkPart = { what: PlatformReadKind; items: VendorItem[] };

function commentOf(item: VendorItem): PlatformContentComment | null {
  if (item.text === undefined) {
    return null;
  }
  return {
    text: item.text,
    ...(item.author === undefined ? {} : { author: item.author }),
    ...(item.publishedAt === undefined ? {} : { publishedAt: item.publishedAt }),
  };
}

/**
 * The record of one public link from what its vendor rows returned, or null when nothing readable came back.
 * The record is an excerpt with its link and a fixed vendor-copy label; the platform-content service clamps and
 * fence-proofs every text again before it leaves the module.
 */
export function vendorRecordOf(
  platform: VendorPlatform,
  canonicalUrl: string,
  kind: PlatformContentKind,
  parts: readonly VendorLinkPart[],
): PlatformContentRecord | null {
  let title: string | undefined;
  let caption: string | undefined;
  let author: string | undefined;
  let publishedAt: string | undefined;
  let transcript: PlatformContentRecord['transcript'];
  const comments: PlatformContentComment[] = [];
  for (const part of parts) {
    const [first, ...rest] = part.items;
    if (first === undefined) {
      continue;
    }
    switch (part.what) {
      case PlatformReadKind.YOUTUBE_TRANSCRIPT:
        title ??= first.title;
        transcript = (first.text ?? '')
          .split('\n')
          .map((text) => text.trim())
          .filter((text) => text.length > 0)
          .map((text) => ({ text }));
        break;
      case PlatformReadKind.YOUTUBE_COMMENTS:
        comments.push(...part.items.flatMap((item) => commentOf(item) ?? []));
        break;
      case PlatformReadKind.REDDIT_POST:
        title ??= first.title;
        caption ??= first.text;
        author ??= first.author;
        publishedAt ??= first.publishedAt;
        comments.push(...rest.flatMap((item) => commentOf(item) ?? []));
        break;
      default:
        title ??= first.title;
        caption ??= first.text;
        author ??= first.author;
        publishedAt ??= first.publishedAt;
    }
  }
  const hasTranscript = transcript !== undefined && transcript.length > 0;
  if (caption === undefined && !hasTranscript && comments.length === 0) {
    return null;
  }
  return {
    platform: VENDOR_PLATFORM_LABEL.get(platform) ?? platform,
    canonicalUrl,
    kind,
    ...(title === undefined ? {} : { title }),
    ...(caption === undefined ? {} : { caption }),
    ...(author === undefined ? {} : { author }),
    ...(publishedAt === undefined ? {} : { publishedAt }),
    ...(hasTranscript ? { transcript } : {}),
    comments,
    provenance: PlatformContentProvenance.VENDOR,
    warnings: [VENDOR_COPY_WARNING],
  };
}
