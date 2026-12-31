import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { AgentSessionStatus } from '../../../../common/enums/agent-session-status.enum';
import { DeviceStatus } from '../../../../common/enums/device-status.enum';
import { RefreshTokenStatus } from '../../../../common/enums/refresh-token-status.enum';
import {
  agentRows,
  at,
  DAY_MS,
} from '../../../../infrastructure/database/prisma/__tests__/support/agent-rows.helper';
import {
  connectSpecDatabase,
  specDatabaseUrl,
} from '../../../../infrastructure/database/prisma/__tests__/support/spec-database.helper';
import type { PrismaService } from '../../../../infrastructure/database/prisma/prisma.service';
import { ACCOUNT_BLOCKED_REVOKE_REASON } from '../../constants/account-standing.constants';
import { AccountCredentialRepository } from '../account-credential.repository';

describe.skipIf(!specDatabaseUrl)('AccountCredentialRepository on PostgreSQL', () => {
  let repository: AccountCredentialRepository;
  let prisma: PrismaService;
  let rows: ReturnType<typeof agentRows>;
  let close: () => Promise<void>;

  beforeAll(() => {
    const database = connectSpecDatabase();
    prisma = database.prisma;
    repository = new AccountCredentialRepository(prisma);
    rows = agentRows(prisma);
    close = database.close;
  });

  afterAll(async () => close());

  const account = async (userId: string) => {
    const device = await rows.device(userId);
    const session = await rows.session(userId, { status: AgentSessionStatus.EXPIRED });
    const token = await prisma.orm.public.RefreshToken.create({
      deviceId: device.id,
      tokenHash: randomUUID(),
      jti: randomUUID(),
      expiresAt: at(DAY_MS),
    });
    await prisma.orm.public.RunnerCredential.create({
      sessionId: session.id,
      userId,
      tokenHash: randomUUID(),
      tokenPrefix: 'clwr_x',
    });
    return { device, session, token };
  };

  it('revokes every live credential of one user and nobody else’s', async () => {
    const userId = randomUUID();
    const other = randomUUID();
    const mine = await account(userId);
    const theirs = await account(other);

    const listed = await repository.findUserIdsWithLiveCredentials();
    expect(listed.filter((id) => id === userId)).toHaveLength(1);

    expect(await repository.revokeAllForUser(userId)).toEqual({
      devices: [{ id: mine.device.id, tokenClass: 'device' }],
      sessions: 1,
      runners: 1,
    });
    const device = await prisma.orm.public.Device.where({ id: mine.device.id }).first();
    expect(device).toMatchObject({
      status: DeviceStatus.REVOKED,
      revokeReason: ACCOUNT_BLOCKED_REVOKE_REASON,
    });
    const token = await prisma.orm.public.RefreshToken.where({ id: mine.token.id }).first();
    expect(token?.status).toBe(RefreshTokenStatus.REVOKED);
    const kept = await prisma.orm.public.RefreshToken.where({ id: theirs.token.id }).first();
    expect(kept?.status).toBe(RefreshTokenStatus.ACTIVE);
    const after = await repository.findUserIdsWithLiveCredentials();
    expect(after).not.toContain(userId);
    expect(after).toContain(other);
    expect(await repository.revokeAllForUser(userId)).toEqual({
      devices: [],
      sessions: 0,
      runners: 0,
    });
  });
});
