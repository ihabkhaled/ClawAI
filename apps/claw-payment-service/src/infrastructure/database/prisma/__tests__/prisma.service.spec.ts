import { vi } from 'vitest';
import { AppConfig } from '../../../../app/config/app.config';
import { PrismaService } from '../prisma.service';

// Mocked at the module boundary: the point of this suite is the lifecycle
// wiring (connect on init, close on destroy, URL sourced from AppConfig),
// not Prisma's own behaviour: a real client would need a live database.
const { createPrismaDatabase, connect, close } = vi.hoisted(() => {
  const members = {
    connect: vi.fn(async () => undefined),
    close: vi.fn(async () => undefined),
  };
  return {
    ...members,
    createPrismaDatabase: vi.fn(() => ({
      query: vi.fn(),
      execute: vi.fn(),
      transaction: vi.fn(),
      ...members,
    })),
  };
});

vi.mock('../../../../generated/prisma/client', () => ({ createPrismaDatabase }));

describe('PrismaService', () => {
  const originalEnv = process.env;

  beforeEach(() => {
    vi.clearAllMocks();
    process.env = {
      PAYMENT_DATABASE_URL: 'postgresql://u:p@payments-db:5432/claw_payments',
      REDIS_URL: 'redis://localhost:6379',
      RABBITMQ_URL: 'amqp://localhost:5672',
      JWT_SECRET: 's'.repeat(32),
      PAYMENT_TOKEN_ENCRYPTION_KEY: 'a'.repeat(64),
      INTER_SERVICE_AUTH_TOKEN: 't'.repeat(48),
    } as NodeJS.ProcessEnv;
    AppConfig.validate();
  });

  afterAll(() => {
    process.env = originalEnv;
  });

  it('builds the client from PAYMENT_DATABASE_URL', () => {
    // The payment service must connect to its OWN database, never auth's.
    new PrismaService();
    expect(createPrismaDatabase).toHaveBeenCalledWith(
      'postgresql://u:p@payments-db:5432/claw_payments',
    );
  });

  it('connects on module init', async () => {
    const service = new PrismaService();
    await service.onModuleInit();
    expect(connect).toHaveBeenCalledTimes(1);
  });

  it('disconnects on module destroy', async () => {
    const service = new PrismaService();
    await service.onModuleDestroy();
    expect(close).toHaveBeenCalledTimes(1);
  });

  it('propagates a connection failure instead of booting half-initialised', async () => {
    connect.mockRejectedValueOnce(new Error('ECONNREFUSED'));
    const service = new PrismaService();
    await expect(service.onModuleInit()).rejects.toThrow('ECONNREFUSED');
  });
});
