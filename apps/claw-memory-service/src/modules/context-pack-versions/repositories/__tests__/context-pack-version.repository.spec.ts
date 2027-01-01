import { vi } from 'vitest';

import { prismaDouble } from '../../../../infrastructure/database/prisma/__tests__/support/prisma-double.helper';
import { ContextPackVersionRepository } from '../context-pack-version.repository';

describe('ContextPackVersionRepository.listForPack', () => {
  // 2026-11-29: the list sent every version's whole pack to the browser, which never read it.
  it('lists versions without their snapshots', async () => {
    const findMany = vi.fn().mockResolvedValue([]);
    const repository = new ContextPackVersionRepository(
      prismaDouble({ contextPackVersion: { findMany } }),
    );

    await repository.listForPack('pack-1');

    expect(findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { contextPackId: 'pack-1' } }),
    );
    const columns = Object.keys((findMany.mock.calls[0]?.[0] as { select: object }).select);
    expect(columns).toEqual(expect.arrayContaining(['id', 'version', 'summary', 'changedBy']));
    expect(columns).not.toContain('payloadJson');
  });
});
