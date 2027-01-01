import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { OAuthOwnerKind } from '../../../../common/enums/oauth-owner-kind.enum';
import {
  catalogRow,
  installRow,
  serverRow,
  uid,
} from '../../../../infrastructure/database/prisma/__tests__/support/plugin-rows.helper';
import {
  connectSpecDatabase,
  specDatabaseUrl,
} from '../../../../infrastructure/database/prisma/__tests__/support/spec-database.helper';
import { type PrismaService } from '../../../../infrastructure/database/prisma/prisma.service';
import { type OAuthOwner, type SealedTokenSet } from '../../types/oauth.types';
import { OAuthCredentialsRepository } from '../oauth-credentials.repository';

const NOW = new Date('2026-05-01T00:00:00.000Z');
const UNTIL = new Date('2026-05-01T00:01:00.000Z');

describe.skipIf(!specDatabaseUrl)('OAuthCredentialsRepository on PostgreSQL', () => {
  let prisma: PrismaService;
  let close: () => Promise<void>;
  let repository: OAuthCredentialsRepository;

  beforeAll(() => {
    ({ prisma, close } = connectSpecDatabase());
    repository = new OAuthCredentialsRepository(prisma);
  });

  afterAll(async () => close());

  const tokens = (ciphertext: string): SealedTokenSet => ({
    ciphertext,
    refreshCiphertext: 'refresh',
    expiresAt: UNTIL,
    keyVersion: 1,
  });

  const owners: Record<OAuthOwnerKind, () => Promise<OAuthOwner>> = {
    [OAuthOwnerKind.INSTALL]: async () => {
      const userId = uid('user');
      const id = await installRow(prisma, userId, await catalogRow(prisma));
      return { kind: OAuthOwnerKind.INSTALL, userId, id };
    },
    [OAuthOwnerKind.SERVER]: async () => {
      const userId = uid('user');
      const { id } = await serverRow(prisma, userId);
      return { kind: OAuthOwnerKind.SERVER, userId, id };
    },
  };

  describe.each(Object.values(OAuthOwnerKind))('owned by a %s', (kind) => {
    it('saves once per target and reads it only for its user', async () => {
      const owner = await owners[kind]();

      await repository.save(owner, tokens('one'));
      await repository.save(owner, tokens('two'));

      expect(await repository.find(owner)).toEqual({
        ciphertext: 'two',
        refreshCiphertext: 'refresh',
        expiresAt: UNTIL,
      });
      expect(await repository.find({ ...owner, userId: uid('user') })).toBeNull();
    });

    it('gives the refresh lock to one caller and never overwrites a newer token', async () => {
      const owner = await owners[kind]();
      await repository.save(owner, tokens('one'));

      const claims = await Promise.all([
        repository.claimRefresh(owner, 'one', NOW, UNTIL),
        repository.claimRefresh(owner, 'one', NOW, UNTIL),
      ]);
      expect([...claims].sort()).toEqual([false, true]);
      await repository.releaseRefresh(owner, 'one');
      expect(await repository.claimRefresh(owner, 'one', NOW, UNTIL)).toBe(true);
      expect(await repository.claimRefresh(owner, 'one', new Date('2026-06-01'), UNTIL)).toBe(true);

      expect(await repository.saveRefreshed(owner, 'stale', tokens('lost'))).toBe(false);
      expect(await repository.saveRefreshed(owner, 'one', tokens('two'))).toBe(true);

      await repository.deleteUnchanged(owner, 'one');
      expect((await repository.find(owner))?.ciphertext).toBe('two');
      await repository.deleteUnchanged(owner, 'two');
      expect(await repository.find(owner)).toBeNull();
    });
  });
});
