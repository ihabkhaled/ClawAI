/** The only facts an audit line may carry. A key, a URL, a mapping or a reply is not on this list and cannot be added by a caller. */
export type ProviderAuditFacts = {
  providerId?: string;
  providerName?: string;
  vendor?: string;
  templateSlug?: string;
  rows?: number;
};
