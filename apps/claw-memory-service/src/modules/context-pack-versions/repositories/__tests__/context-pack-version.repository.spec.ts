import { vi } from 'vitest';

import { ContextPackVersionRepository } from '../context-pack-version.repository';

describe('ContextPackVersionRepository.listForPack', () => {
  // 2026-11-29: the list sent every version's whole pack to the browser, which never read it.
  it('lists versions without their snapshots', async () => {
    const findMany = vi.fn().mockResolvedValue([]);
    const repository = new ContextPackVersionRepository({
      contextPackVersion: { findMany },
    } as never);

    await repository.listForPack('pack-1');

    expect(findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { contextPackId: 'pack-1' }, omit: { payloadJson: true } }),
    );
  });
});
