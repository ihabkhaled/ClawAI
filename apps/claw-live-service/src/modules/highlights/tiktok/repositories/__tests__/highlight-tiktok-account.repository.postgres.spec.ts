import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import {
  connectSpecDatabase,
  specDatabaseUrl,
} from '../../../../../infrastructure/database/prisma/__tests__/support/spec-database.helper';
import type { PrismaService } from '../../../../../infrastructure/database/prisma/prisma.service';

import { HighlightTiktokAccountRepository } from '../highlight-tiktok-account.repository';

describe.skipIf(!specDatabaseUrl)('HighlightTiktokAccountRepository on PostgreSQL', () => {
  let prisma: PrismaService;
  let repository: HighlightTiktokAccountRepository;
  let close: () => Promise<void>;

  beforeAll(() => {
    ({ prisma, close } = connectSpecDatabase());
    repository = new HighlightTiktokAccountRepository(prisma);
  });

  afterAll(async () => close());

  const link = (userId: string, openId: string, refreshTokenCipher = 'c1') => ({
    userId,
    openId,
    nickname: 'nick',
    refreshTokenCipher,
  });

  it('gives a TikTok account to one user and bumps the token version on reconnect', async () => {
    const userId = `user-${randomUUID()}`;
    const openId = randomUUID();
    const first = (await repository.link(link(userId, openId)))!;

    expect(first).toMatchObject({ userId, openId, tokenVersion: 0 });
    expect(await repository.link(link('someone-else', openId))).toBeNull();
    expect(await repository.link(link(userId, openId, 'c2'))).toMatchObject({
      refreshTokenCipher: 'c2',
      tokenVersion: 1,
      status: 'ACTIVE',
    });
    expect((await repository.listForUser(userId)).map((row) => row.id)).toEqual([first.id]);
    expect((await repository.findOwned(userId, first.id))?.openId).toBe(openId);
    expect(await repository.findOwned('someone-else', first.id)).toBeNull();
    await repository.delete('someone-else', first.id);
    expect(await repository.findById(first.id)).not.toBeNull();
    await repository.delete(userId, first.id);
    expect(await repository.findByOpenId(openId)).toBeNull();
  });

  it('lets one replica refresh at a time and stores the rotated token once', async () => {
    const account = (await repository.link(link(`user-${randomUUID()}`, randomUUID())))!;
    const now = new Date();
    const until = new Date(now.getTime() + 60_000);

    expect(await repository.claimRefresh(account.id, 0, now, until)).toBe(true);
    expect(await repository.claimRefresh(account.id, 0, now, until)).toBe(false);
    expect(await repository.finishRefresh(account.id, 0, null)).toBe(true);
    expect((await repository.findById(account.id))?.tokenVersion).toBe(0);
    expect(await repository.finishRefresh(account.id, 0, 'c9')).toBe(true);
    expect(await repository.finishRefresh(account.id, 0, 'c10')).toBe(false);
    expect(await repository.findById(account.id)).toMatchObject({
      refreshTokenCipher: 'c9',
      tokenVersion: 1,
      refreshLeaseExpiresAt: null,
    });
    await repository.requireReauth(account.id);
    expect((await repository.findById(account.id))?.status).toBe('REAUTH_REQUIRED');
    expect(await repository.claimRefresh(account.id, 1, now, until)).toBe(false);
  });
});
