import { VENDOR_TOOLS_METADATA_KEY } from '@/constants/vendor-tool-sources.constants';
import type {
  ResearchTranscript,
  ResearchTranscriptSource,
} from '@/types/research-transcript.types';
import { safeCitationUrl } from '@/utilities/message-citation.utility';

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function toSource(entry: unknown): ResearchTranscriptSource[] {
  if (!isRecord(entry) || typeof entry['url'] !== 'string') {
    return [];
  }
  const url = safeCitationUrl(entry['url']);
  if (url === null) {
    return [];
  }
  return [{ title: typeof entry['title'] === 'string' ? entry['title'] : '', url, snippet: '' }];
}

/**
 * The pages a provider's own search or fetch tool cited for an answer (`metadata.vendorTools.sources`), in the
 * shape the existing sources badge draws. Only http and https links are kept and each address once, so a
 * stored or odd entry never becomes a script or file link. It claims no pages read and no counts: the badge
 * then says only how many sources there are. Null when the answer has none.
 */
export function readVendorToolTranscript(
  metadata: Record<string, unknown> | null | undefined,
): ResearchTranscript | null {
  const stored = metadata?.[VENDOR_TOOLS_METADATA_KEY];
  const raw = isRecord(stored) ? stored['sources'] : undefined;
  if (!Array.isArray(raw)) {
    return null;
  }
  const seen = new Set<string>();
  const sources = raw.flatMap(toSource).filter((source) => {
    if (seen.has(source.url)) {
      return false;
    }
    seen.add(source.url);
    return true;
  });
  return sources.length === 0 ? null : { sources };
}

/** The same for one Compare lane: its stored message carries the metadata. */
export function readLaneVendorToolTranscript(lane: {
  message?: { metadata?: unknown };
}): ResearchTranscript | null {
  const stored = lane.message?.metadata;
  return isRecord(stored) ? readVendorToolTranscript(stored) : null;
}
