import { describe, expect, it, vi } from 'vitest';

import { PrismaService } from '../prisma.service';

const { options } = vi.hoisted(() => ({ options: vi.fn() }));

vi.mock('../../../../generated/prisma', () => ({
  PrismaClient: class {
    constructor(value: unknown) {
      options(value);
    }
  },
}));
vi.mock('@prisma/adapter-pg', () => ({ PrismaPg: class {} }));
vi.mock('../../../../app/config/app.config', () => ({
  AppConfig: { get: () => ({ CONNECTOR_DATABASE_URL: 'postgresql://made-up.invalid/db' }) },
}));

describe('PrismaService', () => {
  it('gives a transaction longer than 5 s, so a sync of thousands of models is saved', () => {
    new PrismaService();

    expect(options).toHaveBeenCalledWith(
      expect.objectContaining({ transactionOptions: { timeout: 60_000 } }),
    );
  });
});
