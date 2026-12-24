import { FILE_FAILURE_WINDOW, FILE_TASK_FEATURE } from '@/constants/file-reason.constants';
import type { FileLimitNoticeData } from '@/types';

/**
 * The plan's AI-file refusal on an assistant message, or null (ADR-110).
 * chat-service stores `{ type: 'file_limit', fileLimit: { used, limit, window } }`
 * instead of a file when the day's allowance is used.
 */
export function readFileLimit(
  metadata: Record<string, unknown> | null,
): FileLimitNoticeData | null {
  if (metadata?.['type'] !== 'file_limit') {
    return null;
  }
  const value = metadata['fileLimit'];
  if (typeof value !== 'object' || value === null) {
    return null;
  }
  const used = 'used' in value ? value.used : undefined;
  const limit = 'limit' in value ? value.limit : undefined;
  if (typeof used !== 'number' || typeof limit !== 'number') {
    return null;
  }
  const isFailureLimit = 'window' in value && value.window === FILE_FAILURE_WINDOW;
  const isFileTask = 'feature' in value && value.feature === FILE_TASK_FEATURE;
  return {
    used,
    limit,
    ...(isFailureLimit ? { tooManyFailures: true } : {}),
    ...(isFileTask && !isFailureLimit ? { isFileTask: true } : {}),
  };
}
