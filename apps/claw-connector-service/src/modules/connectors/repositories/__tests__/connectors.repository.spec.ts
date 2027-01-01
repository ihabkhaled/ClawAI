import { type Mock, vi } from 'vitest';
import { Test, type TestingModule } from '@nestjs/testing';
import { ConnectorsRepository } from '../connectors.repository';
import { PrismaService } from '../../../../infrastructure/database/prisma/prisma.service';
import { prismaDouble } from '../../../../infrastructure/database/prisma/__tests__/support/prisma-double.helper';

describe('ConnectorsRepository', () => {
  let repository: ConnectorsRepository;
  let prismaMock: {
    $transaction: Mock;
    connector: {
      create: Mock;
      findUnique: Mock;
      findFirst: Mock;
      findMany: Mock;
      update: Mock;
      delete: Mock;
      count: Mock;
    };
  };

  beforeEach(async () => {
    prismaMock = {
      $transaction: vi.fn(async (operation: (transaction: unknown) => Promise<unknown>) =>
        operation({
          connector: { create: (...args: unknown[]) => prismaMock.connector.create(...args) },
          connectorProviderDefinition: { update: vi.fn() },
        }),
      ),
      connector: {
        create: vi.fn().mockResolvedValue({ id: 'c1' }),
        findUnique: vi.fn().mockResolvedValue({ id: 'c1' }),
        findFirst: vi.fn().mockResolvedValue({ id: 'c1' }),
        findMany: vi.fn().mockResolvedValue([{ id: 'c1' }]),
        update: vi.fn().mockResolvedValue({ id: 'c1' }),
        delete: vi.fn().mockResolvedValue({ id: 'c1' }),
        count: vi.fn().mockResolvedValue(2),
      },
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        ConnectorsRepository,
        { provide: PrismaService, useValue: prismaDouble(prismaMock) },
      ],
    }).compile();

    repository = module.get<ConnectorsRepository>(ConnectorsRepository);
  });

  it('create persists via prisma', async () => {
    await repository.create({ name: 'OpenAI', provider: 'OPENAI' } as never);
    expect(prismaMock.connector.create).toHaveBeenCalled();
  });

  // The rollup must see disabled rows too, so a provider whose only metered
  // connector is switched off still surfaces as an explicit false instead of
  // vanishing from the map. A `where` clause here would silently break that.
  it('findPaygPolicyRows projects three columns and filters nothing', async () => {
    prismaMock.connector.findMany.mockResolvedValue([
      { provider: 'OPENAI', isEnabled: true, isPayAsYouGo: true, providerDefinition: null },
    ]);

    const rows = await repository.findPaygPolicyRows();

    const argsCall = prismaMock.connector.findMany.mock.calls[0];
    expect(argsCall).toBeDefined();
    const args = argsCall?.[0];
    expect(args.where).toBeUndefined();
    expect(args.select).toEqual({
      provider: true,
      isEnabled: true,
      isPayAsYouGo: true,
      providerDefinition: { select: { key: true, isActive: true } },
    });
    expect(rows).toEqual([{ provider: 'OPENAI', isEnabled: true, isPayAsYouGo: true }]);
  });

  it('findById uses prisma findUnique', async () => {
    await repository.findById('c1');
    expect(prismaMock.connector.findUnique).toHaveBeenCalledWith({
      where: { id: 'c1' },
      include: {
        _count: { select: { models: true } },
        providerDefinition: { select: { key: true, displayName: true } },
      },
    });
  });

  describe('findAll', () => {
    it('paginates with skip/take and includes _count.models', async () => {
      await repository.findAll({} as never, 2, 10);
      const argsCall = prismaMock.connector.findMany.mock.calls[0];
      expect(argsCall).toBeDefined();
      const args = argsCall?.[0];
      expect(args.skip).toBe(10);
      expect(args.take).toBe(10);
      expect(args.include._count.select.models).toBe(true);
    });

    it('orders by createdAt desc', async () => {
      await repository.findAll({} as never, 1, 20);
      const argsCall = prismaMock.connector.findMany.mock.calls[0];
      expect(argsCall).toBeDefined();
      const args = argsCall?.[0];
      expect(args.orderBy).toEqual({ createdAt: 'desc' });
    });

    it('applies provider/status/isEnabled filters', async () => {
      await repository.findAll(
        {
          provider: 'OPENAI',
          status: 'ACTIVE',
          isEnabled: true,
        } as never,
        1,
        20,
      );
      const argsCall = prismaMock.connector.findMany.mock.calls[0];
      expect(argsCall).toBeDefined();
      const args = argsCall?.[0];
      expect(args.where.provider).toBe('OPENAI');
      expect(args.where.status).toBe('ACTIVE');
      expect(args.where.isEnabled).toBe(true);
    });

    it('applies search filter', async () => {
      await repository.findAll({ search: 'open' } as never, 1, 20);
      const argsCall = prismaMock.connector.findMany.mock.calls[0];
      expect(argsCall).toBeDefined();
      const args = argsCall?.[0];
      expect(args.where.name).toEqual({ contains: 'open', mode: 'insensitive' });
    });
  });

  it('update delegates to prisma', async () => {
    await repository.update('c1', { name: 'Renamed' } as never);
    expect(prismaMock.connector.update).toHaveBeenCalledWith({
      where: { id: 'c1' },
      data: { name: 'Renamed' },
    });
  });

  it('findByProvider finds the most recent enabled connector for the provider', async () => {
    await repository.findByProvider('OPENAI');
    const argsCall = prismaMock.connector.findFirst.mock.calls[0];
    expect(argsCall).toBeDefined();
    const args = argsCall?.[0];
    expect(args.where.isEnabled).toBe(true);
    expect(args.orderBy).toEqual({ createdAt: 'desc' });
  });

  it('findEnabled returns every enabled connector', async () => {
    await repository.findEnabled();

    expect(prismaMock.connector.findMany).toHaveBeenCalledWith({
      where: {
        isEnabled: true,
        OR: [{ providerDefinitionId: null }, { providerDefinition: { isActive: true } }],
      },
      orderBy: { createdAt: 'desc' },
    });
  });

  it('delete delegates to prisma', async () => {
    await repository.delete('c1');
    expect(prismaMock.connector.delete).toHaveBeenCalledWith({ where: { id: 'c1' } });
  });

  it('countAll returns count from prisma', async () => {
    const result = await repository.countAll({} as never);
    expect(result).toBe(2);
  });
});
