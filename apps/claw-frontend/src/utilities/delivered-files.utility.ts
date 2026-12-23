import { readFileTransform } from './file-transform.utility';

/**
 * Files chat-service handed back with a reply (ADR-315), from `metadata.deliveredFileIds`. An archive
 * reply (ADR-312) and a converted-files reply list their own files, so those are left to their notices.
 */
export function readDeliveredFileIds(metadata: Record<string, unknown> | null): string[] {
  const ids: unknown = metadata?.['deliveredFileIds'];
  const listedElsewhere =
    metadata?.['archiveResult'] !== undefined || readFileTransform(metadata) !== null;
  if (listedElsewhere || !Array.isArray(ids)) {
    return [];
  }
  return ids.filter((id): id is string => typeof id === 'string');
}
