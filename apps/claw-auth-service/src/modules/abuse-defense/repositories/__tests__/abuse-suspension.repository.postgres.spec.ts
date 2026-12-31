import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import {
  connectSpecDatabase,
  specDatabaseUrl,
} from '../../../../infrastructure/database/prisma/__tests__/support/spec-database.helper';
import { seedUser } from '../../../../infrastructure/database/prisma/__tests__/support/spec-factories.helper';
import { type PrismaService } from '../../../../infrastructure/database/prisma/prisma.service';
import { AbuseSignalCode } from '../../enums/abuse-signal-code.enum';
import { autoSuspensionReason } from '../../utilities/auto-suspension.utility';
import { AbuseSuspensionRepository } from '../abuse-suspension.repository';

const HOUR = 3_600_000;

describe.skipIf(!specDatabaseUrl)('AbuseSuspensionRepository on PostgreSQL', () => {
  let prisma: PrismaService;
  let close: () => Promise<void>;
  let repository: AbuseSuspensionRepository;

  beforeAll(() => {
    const database = connectSpecDatabase();
    prisma = database.prisma;
    close = database.close;
    repository = new AbuseSuspensionRepository(prisma);
  });

  afterAll(async () => close());

  const startedAt = new Date();
  const endsAt = new Date(startedAt.getTime() + HOUR);
  const suspend = (userId: string) =>
    repository.apply({
      userId,
      level: 1,
      reasonCode: AbuseSignalCode.ATTACK_BLOCK,
      evidence: {},
      startedAt,
      endsAt,
      banReason: autoSuspensionReason(AbuseSignalCode.ATTACK_BLOCK),
    });
  const user = async (userId: string) => prisma.orm.public.User.where({ id: userId }).first();

  it('suspends once and lifts its own ban', async () => {
    const { id } = await seedUser(prisma);
    const window = {
      userId: id,
      startedFrom: new Date(startedAt.getTime() - 1000),
      startedTo: new Date(startedAt.getTime() + 1000),
    };

    expect(await suspend(id)).toMatchObject({ level: 1 });
    expect(await suspend(id)).toBeNull();
    expect(await repository.countLiveSince(id, window.startedFrom)).toBe(1);
    expect(await repository.hasLiveAttackBan(id, startedAt)).toBe(true);
    expect(await repository.liftAttackBan(window, 'admin', startedAt)).toBe(true);
    expect(await repository.liftAttackBan(window, 'admin', startedAt)).toBe(false);
    expect((await user(id))?.bannedAt).toBeNull();
    expect(await repository.hasLiveAttackBan(id, startedAt)).toBe(false);
    expect(await repository.listRecent(id)).toEqual([
      expect.objectContaining({ liftedByUserId: 'admin' }),
    ]);
  });

  it('marks running suspensions lifted when an administrator unbans', async () => {
    const { id } = await seedUser(prisma);
    await suspend(id);

    expect(await repository.liftActive(id, 'admin', startedAt)).toBe(1);
    expect(await repository.liftActive(id, 'admin', startedAt)).toBe(0);
    expect(await repository.countLiveSince(id, new Date(0))).toBe(0);
  });
});
