import { z } from 'zod';

import { USER_ID_MAX_LENGTH } from '../constants/abuse-defense.constants';
import {
  ATTACK_BLOCK_MAX_DAYS,
  ATTACK_KIND_PATTERN,
  ATTACK_LOOKBACK_MAX_DAYS,
  ATTACK_UNBLOCK_MAX_ACCOUNTS,
} from '../constants/attack-block.constants';

// What the security watchdog tells auth-service about an attacking address. `.strict()`: nothing
// else rides along (no payload, no credential).
export const attackBlockBodySchema = z
  .object({
    ip: z.union([z.ipv4(), z.ipv6()]),
    attackKind: z.string().regex(ATTACK_KIND_PATTERN),
    blockDays: z.number().int().min(1).max(ATTACK_BLOCK_MAX_DAYS),
    lookbackDays: z.number().int().min(1).max(ATTACK_LOOKBACK_MAX_DAYS),
  })
  .strict();
export type AttackBlockBodyDto = z.infer<typeof attackBlockBodySchema>;

const userId = z.string().min(1).max(USER_ID_MAX_LENGTH);

// An administrator undid one block. `accountIds` is what the block answered; a block recorded before
// that list existed leaves it out, and the accounts are then found by address and time.
export const attackUnblockBodySchema = z
  .object({
    ip: z.union([z.ipv4(), z.ipv6()]),
    blockedAt: z.iso.datetime(),
    actorUserId: userId,
    accountIds: z.array(userId).max(ATTACK_UNBLOCK_MAX_ACCOUNTS).optional(),
  })
  .strict();
export type AttackUnblockBodyDto = z.infer<typeof attackUnblockBodySchema>;
