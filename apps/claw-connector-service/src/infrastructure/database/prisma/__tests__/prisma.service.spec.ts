import { describe, expect, it, vi } from 'vitest';

import { PrismaService } from '../prisma.service';

const { createPrismaDatabase } = vi.hoisted(() => ({
  createPrismaDatabase: vi.fn(() => ({
    query: vi.fn(),
    execute: vi.fn(),
    transaction: vi.fn(),
    connect: vi.fn(),
    close: vi.fn(),
  })),
}));

vi.mock('../../../../generated/prisma/client', () => ({ createPrismaDatabase }));
vi.mock('../../../../app/config/app.config', () => ({
  AppConfig: { get: () => ({ CONNECTOR_DATABASE_URL: 'postgresql://made-up.invalid/db' }) },
}));

describe('PrismaService', () => {
  it('gives a transaction longer than 5 s, so a sync of thousands of models is saved', () => {
    new PrismaService();

    expect(createPrismaDatabase).toHaveBeenCalledWith('postgresql://made-up.invalid/db', {
      transactionOptions: { timeout: 60_000 },
    });
  });

  it('connects on start and closes on stop', async () => {
    const service = new PrismaService();
    const database = createPrismaDatabase.mock.results.at(-1)?.value;

    await service.onModuleInit();
    await service.onModuleDestroy();

    expect(database?.connect).toHaveBeenCalledTimes(1);
    expect(database?.close).toHaveBeenCalledTimes(1);
  });
});
