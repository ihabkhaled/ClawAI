import { createHash } from 'node:crypto';

import { CONNECT_PENDING_KEY_PREFIX } from '../constants/connect-requests.constants';
import type { OpenConnectInput } from '../types/connect-request.types';

/** Identity of one open card: who, which platform, which conversation. Same inputs, same key. */
export function connectPendingKeyOf(
  input: Pick<OpenConnectInput, 'userId' | 'slug' | 'conversationId'>,
): string {
  const parts = [CONNECT_PENDING_KEY_PREFIX, input.userId, input.slug, input.conversationId];
  return createHash('sha256').update(parts.join('|'), 'utf8').digest('hex');
}
