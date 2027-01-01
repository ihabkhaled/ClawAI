import { type Mock, vi } from 'vitest';
import {
  ReconciliationClassification,
  ReconciliationEntityType,
  ReconciliationResolution,
  ReconciliationRunStatus,
} from '../../../../common/enums/reconciliation.enum';
import { ReconciliationRepository } from '../reconciliation.repository';
import { prismaDouble } from '../../../../infrastructure/database/prisma/__tests__/support/prisma-double.helper';

describe('ReconciliationRepository', () => {
  let run: { create: Mock; update: Mock };
  let divergence: { create: Mock };
  let repository: ReconciliationRepository;

  beforeEach(() => {
    run = {
      create: vi.fn().mockResolvedValue({ id: 'run-1' }),
      update: vi.fn().mockResolvedValue({ id: 'run-1' }),
    };
    divergence = { create: vi.fn() };
    repository = new ReconciliationRepository(
      prismaDouble({ reconciliationRun: run, reconciliationDivergence: divergence }),
    );
  });

  it('opens a durable running row before gateway work begins', async () => {
    await repository.createRun();

    expect(run.create).toHaveBeenCalledWith({
      data: { status: ReconciliationRunStatus.RUNNING },
    });
  });

  it('stores only classified state facts for a divergence', async () => {
    const repairedAt = new Date('2026-07-26T00:00:00.000Z');
    await repository.recordFinding({
      runId: 'run-1',
      entityType: ReconciliationEntityType.CHECKOUT_SESSION,
      entityId: 'checkout-1',
      gateway: 'PAYPAL',
      classification: ReconciliationClassification.LOCAL_PENDING_PROVIDER_PAID,
      localStatus: 'AWAITING_PAYMENT',
      providerStatus: 'COMPLETED',
      resolution: ReconciliationResolution.REPAIRED,
      repairedAt,
    });

    expect(divergence.create).toHaveBeenCalledWith({
      data: {
        runId: 'run-1',
        entityType: ReconciliationEntityType.CHECKOUT_SESSION,
        entityId: 'checkout-1',
        gateway: 'PAYPAL',
        classification: ReconciliationClassification.LOCAL_PENDING_PROVIDER_PAID,
        localStatus: 'AWAITING_PAYMENT',
        providerStatus: 'COMPLETED',
        resolution: ReconciliationResolution.REPAIRED,
        repairedAt,
      },
    });
  });

  it('persists final counts and a sanitized failure code', async () => {
    await repository.completeRun({
      runId: 'run-1',
      status: ReconciliationRunStatus.FAILED,
      scannedCount: 2,
      repairedCount: 0,
      quarantinedCount: 2,
      unprocessedCount: 10,
      errorCode: 'RECONCILIATION_RUN_FAILED',
    });

    expect(run.update).toHaveBeenCalledWith({
      where: { id: 'run-1' },
      data: expect.objectContaining({
        status: ReconciliationRunStatus.FAILED,
        scannedCount: 2,
        errorCode: 'RECONCILIATION_RUN_FAILED',
        completedAt: expect.any(Date),
      }),
    });
  });
});
