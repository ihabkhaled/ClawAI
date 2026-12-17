/** What the admin Try button shows: the fixed sentence and the first few results, never more than title, address and snippet. */
export type ProviderTryResult = {
  ok: boolean;
  latencyMs: number;
  query: string;
  results: Array<{ title: string; url: string; snippet: string | null }>;
  errorMessage?: string;
  /** The fixed sentence the admin screen may show for a failure (status and kind of refusal included); the screen never shows `errorMessage`. */
  reason?: string;
};

/** `skipped`: rows of the vendor that point at another host and so did not get the key. */
export type VendorKeyResult = { vendor: string; updated: number; enabled: number; skipped: number };

export type ArchiveResult = { id: string; archivedAt: string };

/** What else depends on a provider, for the archive confirmation. Counts and names only. */
export type ProviderUsage = {
  providerId: string;
  name: string;
  runs: number;
  /** Other rows of the same vendor (they share its key). */
  sameVendorRows: string[];
  /** True when this is the only row search can ask today. */
  onlyAskableProvider: boolean;
  deepResearchOnly: boolean;
};

/** A choice in the chat research picker: no config, no URL, no key state. */
export type SearchProviderChoice = { id: string; name: string; kind: string; enabled: true };
