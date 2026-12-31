import { stripNulBytes } from '../../../common/utilities/postgres-safe-text.utility';
import { MAX_ATTACHMENTS_PER_REQUEST } from '../constants/attachment.constants';

/**
 * The files a raw send body names, exactly as validation will store them (NUL bytes dropped). Empty for a list
 * validation refuses anyway: not an array of texts, or too long.
 */
export function namedFileIds(body: unknown): string[] {
  if (typeof body !== 'object' || body === null) {
    return [];
  }
  const { fileIds = [], maskFileId } = body as { fileIds?: unknown; maskFileId?: unknown };
  if (!Array.isArray(fileIds) || fileIds.length > MAX_ATTACHMENTS_PER_REQUEST) {
    return [];
  }
  const named: unknown[] = maskFileId === undefined ? fileIds : [...fileIds, maskFileId];
  return named.every((id): id is string => typeof id === 'string')
    ? [...new Set(named.map(stripNulBytes))]
    : [];
}
