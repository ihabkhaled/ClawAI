import { type Mock, vi } from 'vitest';
import { Test, type TestingModule } from '@nestjs/testing';
import { HealthEventsRepository } from '../health-events.repository';
import { PrismaService } from '../../../../infrastructure/database/prisma/prisma.service';
import { prismaDouble } from '../../../../infrastructure/database/prisma/__tests__/support/prisma-double.helper';

describe('HealthEventsRepository', () => {
  let repository: HealthEventsRepository;
  let prismaMock: {
    connectorHealthEvent: { create: Mock; findMany: Mock };
  };

  beforeEach(async () => {
    prismaMock = {
      connectorHealthEvent: {
        create: vi.fn().mockResolvedValue({ id: 'h1' }),
        findMany: vi.fn().mockResolvedValue([{ id: 'h1' }]),
      },
    };
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        HealthEventsRepository,
        { provide: PrismaService, useValue: prismaDouble(prismaMock) },
      ],
    }).compile();
    repository = module.get<HealthEventsRepository>(HealthEventsRepository);
  });

  it('create persists via prisma', async () => {
    await repository.create({ connectorId: 'c1', status: 'HEALTHY', latencyMs: 50 });
    expect(prismaMock.connectorHealthEvent.create).toHaveBeenCalled();
  });

  it('findByConnectorId orders by checkedAt desc with limit', async () => {
    await repository.findByConnectorId('c1', 10);
    expect(prismaMock.connectorHealthEvent.findMany).toHaveBeenCalledWith({
      where: { connectorId: 'c1' },
      orderBy: { checkedAt: 'desc' },
      take: 10,
    });
  });
});
