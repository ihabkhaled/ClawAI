/** What an audit line about a search provider says happened. The line carries ids and names only, never a key. */
export enum SearchProviderAuditEvent {
  CREATED = 'search_provider.created',
  UPDATED = 'search_provider.updated',
  DUPLICATED = 'search_provider.duplicated',
  VENDOR_KEY_SET = 'search_provider.vendor_key_set',
  ARCHIVED = 'search_provider.archived',
  CREDIT_CLEARED = 'search_provider.credit_cleared',
  CREDIT_EXHAUSTED = 'search_provider.credit_exhausted',
  TEMPLATE_UPDATED = 'search_provider.template_updated',
}
