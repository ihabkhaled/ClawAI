import { describe, expect, it, vi } from 'vitest';

import { UserStatus } from '../../../../common/enums';
import { blockedAccountsBodySchema } from '../../dto/blocked-accounts.dto';
import { type UsersRepository } from '../../repositories/users.repository';
import { AccountStandingService } from '../account-standing.service';

const HOUR = 60 * 60 * 1_000;

const row = (id: string, extra: Record<string, unknown> = {}) => ({
  id,
  status: UserStatus.ACTIVE,
  bannedAt: null,
  bannedUntil: null,
  ...extra,
});

describe('AccountStandingService (ADR-269)', () => {
  it('names the banned, suspended, pending and deleted accounts, and nobody else', async () => {
    const findStandingByIds = vi.fn().mockResolvedValue([
      row('fine'),
      row('ban-lifted-by-clock', {
        bannedAt: new Date(Date.now() - 2 * HOUR),
        bannedUntil: new Date(Date.now() - HOUR),
      }),
      row('timed-ban', { bannedAt: new Date(), bannedUntil: new Date(Date.now() + HOUR) }),
      row('lifetime-ban', { bannedAt: new Date() }),
      row('suspended', { status: UserStatus.SUSPENDED }),
      row('pending', { status: UserStatus.PENDING }),
    ]);
    const service = new AccountStandingService({
      findStandingByIds,
    } as unknown as UsersRepository);

    const blocked = await service.findBlockedIds([
      'fine',
      'ban-lifted-by-clock',
      'timed-ban',
      'lifetime-ban',
      'suspended',
      'pending',
      'deleted',
      'deleted',
    ]);

    expect(blocked).toEqual(['timed-ban', 'lifetime-ban', 'suspended', 'pending', 'deleted']);
  });

  it('takes a bounded list of ids and nothing else', () => {
    expect(blockedAccountsBodySchema.safeParse({ ids: ['a'] }).success).toBe(true);
    expect(blockedAccountsBodySchema.safeParse({ ids: [] }).success).toBe(false);
    expect(blockedAccountsBodySchema.safeParse({ ids: Array(201).fill('a') }).success).toBe(false);
    expect(blockedAccountsBodySchema.safeParse({ ids: ['a'], all: true }).success).toBe(false);
  });
});
