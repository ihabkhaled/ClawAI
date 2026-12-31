import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { PreflightReason } from '../../../../common/enums';
import type { LlamacppEventsPublisher } from '../../../../common/events/llamacpp-events.publisher';
import type { PrismaService } from '../../../../infrastructure/database/prisma/prisma.service';
import {
  connectSpecDatabase,
  specDatabaseUrl,
} from '../../../../infrastructure/database/prisma/__tests__/support/spec-database.helper';
import type { CatalogEntry } from '../../../catalog/types/catalog.types';
import type { HardwareSnapshot } from '../../types/hardware.types';
import { PreflightValidatorManager } from '../preflight-validator.manager';

describe.skipIf(!specDatabaseUrl)('PreflightValidatorManager override audit on PostgreSQL', () => {
  let prisma: PrismaService;
  let close: () => Promise<void>;

  beforeAll(() => {
    const database = connectSpecDatabase();
    prisma = database.prisma;
    close = database.close;
  });

  afterAll(async () => close());

  const hardware = {
    totalRamGb: 4,
    gpus: [],
    capturedAt: new Date('2026-01-01T00:00:00.000Z'),
  } as unknown as HardwareSnapshot;

  it('stores who overrode which checks on what hardware, then announces it', async () => {
    const preflightOverridden = vi.fn();
    const manager = new PreflightValidatorManager(prisma, {
      preflightOverridden,
    } as unknown as LlamacppEventsPublisher);
    const model = { id: randomUUID(), name: 'big', tag: 'Q4' } as unknown as CatalogEntry;

    await manager.recordOverride('user-1', model, hardware, [PreflightReason.RAM_INSUFFICIENT]);

    const row = await prisma.orm.public.PreflightOverrideAudit.where({ modelId: model.id }).first();
    expect(row).toMatchObject({
      userId: 'user-1',
      modelName: 'big:Q4',
      reasons: [PreflightReason.RAM_INSUFFICIENT],
      hardwareSnapshot: { totalRamGb: 4, gpus: [], capturedAt: '2026-01-01T00:00:00.000Z' },
    });
    expect(preflightOverridden).toHaveBeenCalledWith({
      userId: 'user-1',
      modelId: model.id,
      modelName: 'big:Q4',
      reasons: [PreflightReason.RAM_INSUFFICIENT],
    });
  });

  it('announces nothing and does not throw when the audit cannot be written', async () => {
    const failing = connectSpecDatabase();
    await failing.close();
    const preflightOverridden = vi.fn();
    const manager = new PreflightValidatorManager(failing.prisma, {
      preflightOverridden,
    } as unknown as LlamacppEventsPublisher);
    const model = { id: randomUUID(), name: 'big', tag: 'Q4' } as unknown as CatalogEntry;

    await manager.recordOverride('user-1', model, hardware, []);

    expect(preflightOverridden).not.toHaveBeenCalled();
  });
});
