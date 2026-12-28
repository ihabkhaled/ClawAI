import { z } from 'zod';

import {
  ATTACK_BLOCK_MAX_DAYS,
  ATTACK_KIND_PATTERN,
  ATTACK_LOOKBACK_MAX_DAYS,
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
