import { describe, expect, it, vi } from 'vitest';

import { IncidentAuditAction } from '../../incidents/enums/incident-audit-action.enum';
import { IncidentConfigKey } from '../../incidents/enums/incident-config-key.enum';
import { IncidentAuditRepository } from '../repositories/incident-audit.repository';
import { IncidentConfigRepository } from '../repositories/incident-config.repository';
import { prismaDouble } from '../../../infrastructure/database/prisma/__tests__/support/prisma-double.helper';

const change = {
  key: IncidentConfigKey.INGEST,
  value: 'ON',
  expectedVersion: 0,
  reason: 'turning intake on',
  actorId: 'admin-1',
};

function make(current: { value: string; version: number } | null, written = 1) {
  const tx = {
    incidentConfig: {
      findUnique: vi.fn().mockResolvedValue(current),
      createMany: vi.fn().mockResolvedValue({ count: written }),
      updateMany: vi.fn().mockResolvedValue({ count: written }),
    },
    incidentAudit: { create: vi.fn().mockResolvedValue({ id: 'audit-1' }) },
  };
  const prisma = {
    $transaction: (run: (client: typeof tx) => unknown) => run(tx),
    incidentAudit: { create: vi.fn() },
  };
  const audit = new IncidentAuditRepository(prismaDouble(prisma));
  return { repository: new IncidentConfigRepository(prismaDouble(prisma), audit), tx, prisma };
}

describe('IncidentConfigRepository', () => {
  it('creates the first row and audits it inside the same transaction', async () => {
    const { repository, tx, prisma } = make(null);
    await repository.change(change);
    expect(tx.incidentConfig.createMany).toHaveBeenCalledOnce();
    expect(tx.incidentAudit.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: {
          actorId: 'admin-1',
          action: IncidentAuditAction.CONFIG_CHANGED,
          target: IncidentConfigKey.INGEST,
          before: 'OFF',
          after: 'ON',
          reason: 'turning intake on',
        },
      }),
    );
    expect(prisma.incidentAudit.create).not.toHaveBeenCalled();
  });

  it('updates only the version the admin read', async () => {
    const { repository, tx } = make({ value: 'ON', version: 3 });
    await repository.change({ ...change, value: 'OFF', expectedVersion: 3 });
    expect(tx.incidentConfig.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { key: IncidentConfigKey.INGEST, version: 3 } }),
    );
  });

  it.each([
    ['a stale version', { value: 'ON', version: 4 }, 1],
    ['a race lost at the write', null, 0],
  ])('writes no audit row for %s', async (_name, current, written) => {
    const { repository, tx } = make(current, written);
    expect(await repository.change(change)).toBeNull();
    expect(tx.incidentAudit.create).not.toHaveBeenCalled();
  });

  it('fails the change when its audit row cannot be written', async () => {
    const { repository, tx } = make(null);
    tx.incidentAudit.create.mockRejectedValue(new Error('disk full'));
    await expect(repository.change(change)).rejects.toThrow('disk full');
  });

  it('audits the enrolment list as a count, never as account ids', async () => {
    const { repository, tx } = make({ value: 'user-a', version: 1 });
    await repository.change({
      ...change,
      key: IncidentConfigKey.ENROLLED_USERS,
      value: 'user-a,user-b',
      expectedVersion: 1,
    });
    expect(tx.incidentAudit.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ before: '1 accounts', after: '2 accounts' }),
      }),
    );
  });
});
