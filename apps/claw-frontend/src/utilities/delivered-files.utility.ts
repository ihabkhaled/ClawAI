/**
 * Files chat-service handed back with a reply (ADR-315), from `metadata.deliveredFileIds`. An archive
 * reply renders its own list (ADR-312), so it is left to that notice.
 */
export function readDeliveredFileIds(metadata: Record<string, unknown> | null): string[] {
  const ids: unknown = metadata?.['deliveredFileIds'];
  if (metadata?.['archiveResult'] !== undefined || !Array.isArray(ids)) {
    return [];
  }
  return ids.filter((id): id is string => typeof id === 'string');
}
