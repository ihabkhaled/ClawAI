import { Test } from '@nestjs/testing';

import { PrismaService } from '../../infrastructure/database/prisma/prisma.service';
import { LIVE_REDIS_CLIENT } from '../../infrastructure/redis/constants/redis.constants';
import { DeletionRepository } from '../../modules/deletion/repositories/deletion.repository';
import { DeletionService } from '../../modules/deletion/services/deletion.service';
import { HealthService } from '../../modules/health/services/health.service';
import {
  HIGHLIGHT_ENGINE_HEALTH_PORT,
  HIGHLIGHT_USER_PURGE_PORT,
} from '../../modules/highlights/contracts/constants/highlight-tokens.constants';
import { HighlightEngineState } from '../../modules/highlights/contracts/enums/highlight-engine-state.enum';
import { prismaDouble } from '../../infrastructure/database/prisma/__tests__/support/prisma-double.helper';

/** The Highlight ports Live reads are optional: Live must boot and work with no Highlight package installed. */
describe('Live providers that read an optional Highlight port (real Nest injection)', () => {
  const prisma = { $queryRaw: vi.fn().mockResolvedValue([{ '?column?': 1 }]) };
  const deletionRepository = {
    deleteForScope: vi
      .fn()
      .mockResolvedValue({ sessionsDeleted: 0, skippedActive: 0, tombstonedRunIds: [] }),
    anonymiseAccountRecords: vi.fn().mockResolvedValue(undefined),
    deleteOwnStreams: vi.fn().mockResolvedValue(0),
  };
  const baseProviders = [
    { provide: PrismaService, useValue: prismaDouble(prisma) },
    { provide: DeletionRepository, useValue: deletionRepository },
    { provide: LIVE_REDIS_CLIENT, useValue: { del: vi.fn() } },
  ];

  it('boots HealthService and DeletionService with no engine and no purge provider', async () => {
    const moduleRef = await Test.createTestingModule({
      providers: [...baseProviders, HealthService, DeletionService],
    }).compile();

    const health = await moduleRef.get(HealthService).check();
    expect(Object.hasOwn(health, 'highlights')).toBe(false);
    await expect(
      moduleRef.get(DeletionService).handleUserDeleted({
        eventId: 'e1',
        userId: 'u1',
        deletedAt: '2026-11-29T10:00:00.000Z',
      }),
    ).resolves.toBeUndefined();
    expect(deletionRepository.deleteForScope).toHaveBeenCalled();
  });

  it('hands HealthService the engine port and DeletionService the purge port when they are provided', async () => {
    const purgeUser = vi.fn().mockResolvedValue(undefined);
    const moduleRef = await Test.createTestingModule({
      providers: [
        ...baseProviders,
        {
          provide: HIGHLIGHT_ENGINE_HEALTH_PORT,
          useValue: { health: () => ({ state: HighlightEngineState.DEGRADED, missingStages: [] }) },
        },
        { provide: HIGHLIGHT_USER_PURGE_PORT, useValue: { purgeUser } },
        HealthService,
        DeletionService,
      ],
    }).compile();

    expect((await moduleRef.get(HealthService).check()).highlights).toBe('degraded');
    await moduleRef.get(DeletionService).handleUserDeleted({
      eventId: 'e2',
      userId: 'u2',
      deletedAt: '2026-11-29T10:00:00.000Z',
    });
    expect(purgeUser).toHaveBeenCalledWith('u2');
  });
});
