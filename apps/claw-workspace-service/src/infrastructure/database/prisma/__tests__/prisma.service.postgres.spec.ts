import { describe, expect, it, vi } from 'vitest';

import {
  releaseAdvisoryLock,
  tryAcquireAdvisoryLock,
} from '../../../../common/utilities/advisory-lock.utility';
import { PrismaService } from '../prisma.service';
import { specDatabaseUrl } from './support/spec-database.helper';

vi.mock('../../../../app/config/app.config', () => ({
  AppConfig: { get: () => ({ WORKSPACE_DATABASE_URL: process.env['CLAW_SPEC_DATABASE_URL'] }) },
}));

describe.skipIf(!specDatabaseUrl)('PrismaService on PostgreSQL', () => {
  it('connects, runs queries and transactions, takes an advisory lock and closes', async () => {
    const prisma = new PrismaService();
    await prisma.onModuleInit();
    const namespace = `spec.${String(Date.now())}`;

    expect(await tryAcquireAdvisoryLock(prisma, namespace)).toBe(true);
    expect(typeof (await releaseAdvisoryLock(prisma, namespace))).toBe('boolean');
    const rolledBack = prisma.transaction(async (transaction) => {
      await transaction.orm.public.UserEmailSignature.create({
        userId: namespace,
        name: 'n',
        body: 'b',
      });
      throw new Error('undo');
    });
    await expect(rolledBack).rejects.toThrow('undo');
    expect(await prisma.orm.public.UserEmailSignature.where({ userId: namespace }).all()).toEqual(
      [],
    );

    await prisma.onModuleDestroy();
  });
});
