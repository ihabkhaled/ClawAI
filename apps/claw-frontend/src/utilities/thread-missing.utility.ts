import { HTTP_STATUS_FORBIDDEN, HTTP_STATUS_NOT_FOUND } from '@/constants/http-status.constants';

/**
 * Whether loading a chat failed because it is gone or belongs to somebody else. A temporary failure
 * (429, 5xx, no network) is not that: the chat is still there.
 */
export function isThreadMissingError(error: unknown): boolean {
  const status = (error as { status?: unknown } | null)?.status;
  return status === HTTP_STATUS_NOT_FOUND || status === HTTP_STATUS_FORBIDDEN;
}
