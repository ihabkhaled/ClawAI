import type {
  ResearchProviderKind,
  ResearchProviderKindDetail,
  ResearchProviderKindSummary,
} from '@/types/research-provider-kind.types';

/** A kind code as plain words (`SOME_NEW_KIND` -> `Some new kind`), for a kind this build has no label for. */
function humanizeKind(kind: string): string {
  const words = kind.toLowerCase().replaceAll('_', ' ').trim();
  return words.length === 0 ? kind : `${words.charAt(0).toUpperCase()}${words.slice(1)}`;
}

/** The served label of a kind; a readable fallback for a kind the server did not list (or before it loads). */
export function researchProviderKindLabel(
  kind: ResearchProviderKind,
  kinds: readonly ResearchProviderKindSummary[],
): string {
  return kinds.find((entry) => entry.kind === kind)?.label ?? humanizeKind(kind);
}

/** The served brand name of a kind, or null when it is not in the list. */
export function researchProviderKindBrand(
  kind: ResearchProviderKind,
  kinds: readonly ResearchProviderKindSummary[],
): string | null {
  return kinds.find((entry) => entry.kind === kind)?.brand ?? null;
}

/** The default address of a kind from the admin view; empty when unknown. */
export function researchProviderDefaultBaseUrl(
  kind: ResearchProviderKind,
  kinds: readonly ResearchProviderKindDetail[],
): string {
  return kinds.find((entry) => entry.kind === kind)?.defaultBaseUrl ?? '';
}
