import { ACCOUNT_BLOCK_DAYS, HOUR_MS, MANUAL_BLOCK_KIND } from './response.constants';
import type { BlockRecord } from './response.types';

export const ACCOUNT_BLOCK_MS = ACCOUNT_BLOCK_DAYS * 24 * HOUR_MS;

/**
 * Until when the accounts and devices behind a block stay blocked: days longer than the address. Null
 * when it holds none now: a hand-made block, one that caught nobody, one undone or run out.
 */
export function accountsHeldUntil(block: BlockRecord, now: number): Date | null {
  if (block.status !== 'active' && block.status !== 'expired') return null;
  if (block.kind === MANUAL_BLOCK_KIND || block.accountIds?.length === 0) return null;
  const until = block.createdAt.getTime() + ACCOUNT_BLOCK_MS;
  return until > now ? new Date(until) : null;
}

/** An active block can be undone, and an ended one while it still holds accounts. */
export function canUnblock(block: BlockRecord, now: number): boolean {
  return block.status === 'active' || accountsHeldUntil(block, now) !== null;
}
