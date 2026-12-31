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
import { type OAuthStateRecord } from '../../types/oauth.types';
import { OAuthStatesRepository } from '../oauth-states.repository';
import { OAuthTargetsRepository } from '../oauth-targets.repository';

describe.skipIf(!specDatabaseUrl)('OAuth sign-in repositories on PostgreSQL', () => {
  let prisma: PrismaService;
  let close: () => Promise<void>;

  beforeAll(() => {
    ({ prisma, close } = connectSpecDatabase());
  });

  afterAll(async () => close());

  const record = (userId: string, installId: string): OAuthStateRecord => ({
    stateHash: uid('state'),
    userId,
    installId,
    serverId: null,
    verifierCiphertext: 'v',
    browserHash: 'b',
    connectRequestId: null,
    issuer: null,
    expiresAt: new Date('2026-05-01T00:00:00.000Z'),
  });

  it('keeps one sign-in per target and spends a state once', async () => {
    const repository = new OAuthStatesRepository(prisma);
    const userId = uid('user');
    const owner = { kind: OAuthOwnerKind.INSTALL, userId, id: 'install' };
    const first = record(userId, 'install');
    const second = record(userId, 'install');
    const elsewhere = record(userId, 'other-install');

    await repository.replaceFor(owner, first);
    await repository.replaceFor({ ...owner, id: 'other-install' }, elsewhere);
    await repository.replaceFor(owner, second);

    expect(await repository.find(first.stateHash)).toBeNull();
    expect(await repository.find(second.stateHash)).toEqual(second);
    expect(await repository.find(elsewhere.stateHash)).toEqual(elsewhere);
    const spent = await Promise.all([
      repository.consume(second.stateHash),
      repository.consume(second.stateHash),
    ]);
    expect([...spent].sort()).toEqual([false, true]);
  });

  it('describes a target only to its owner', async () => {
    const repository = new OAuthTargetsRepository(prisma);
    const userId = uid('user');
    const catalog = await catalogRow(prisma);
    const installId = await installRow(prisma, userId, catalog);
    const server = await serverRow(prisma, userId);

    expect(await repository.findInstall(userId, installId)).toEqual({
      slug: catalog.slug,
      manifest: { slug: catalog.slug },
    });
    expect(await repository.findInstall(uid('user'), installId)).toBeNull();
    expect(await repository.findServer(userId, server.id)).toMatchObject({
      url: `https://${server.urlHost}/mcp`,
      authKind: 'OAUTH2_PKCE',
      oauthConfig: null,
    });
    expect(await repository.findServer(uid('user'), server.id)).toBeNull();
  });
});
