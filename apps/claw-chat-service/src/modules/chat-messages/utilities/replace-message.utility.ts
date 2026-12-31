import type { ReplaceMessage } from '../types/replace-message.types';

/** The replace channel's payload, or undefined for anything else. */
export function parseReplaceMessage(payload: string): ReplaceMessage | undefined {
  try {
    const value = JSON.parse(payload) as Partial<ReplaceMessage> | null;
    return typeof value?.key === 'string' && typeof value.from === 'string'
      ? { key: value.key, from: value.from }
      : undefined;
  } catch {
    return undefined;
  }
}
