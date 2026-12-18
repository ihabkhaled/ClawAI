import { vi } from 'vitest';

import type { AuthenticatedUser } from '../../../../common/types/auth.types';
import type { CatalogProbeRunService } from '../../services/catalog-probe-run.service';
import type { ReadingBlockService } from '../../services/reading-block.service';
import { CatalogProbeRunController } from '../catalog-probe-run.controller';
import { ReadingBlockController } from '../reading-block.controller';

const admin = { id: 'admin1' } as AuthenticatedUser;

describe('CatalogProbeRunController', () => {
  it('passes the admin id to start and cancel and reads recent runs and one run', async () => {
    const service = {
      recent: vi.fn(() => Promise.resolve([])),
      get: vi.fn(() => Promise.resolve({ id: 'r1' })),
      start: vi.fn(() => Promise.resolve({ id: 'r1' })),
      cancel: vi.fn(() => Promise.resolve({ id: 'r1' })),
    };
    const controller = new CatalogProbeRunController(service as unknown as CatalogProbeRunService);

    await controller.recent();
    await controller.getOne('r1');
    await controller.start({ country: 'EG' } as never, admin);
    await controller.cancel('r1', admin);

    expect(service.get).toHaveBeenCalledWith('r1');
    expect(service.start).toHaveBeenCalledWith({ country: 'EG' }, 'admin1');
    expect(service.cancel).toHaveBeenCalledWith('r1', 'admin1');
    expect(service.recent).toHaveBeenCalledTimes(1);
  });
});

describe('ReadingBlockController', () => {
  it('lists, adds and removes with the admin id', async () => {
    const service = {
      list: vi.fn(() => Promise.resolve([])),
      add: vi.fn(() => Promise.resolve({ id: 'b1' })),
      remove: vi.fn(() => Promise.resolve()),
    };
    const controller = new ReadingBlockController(service as unknown as ReadingBlockService);

    await controller.list();
    await controller.add({ domain: 'a.example', reason: 'asked' } as never, admin);
    await controller.remove('b1', admin);

    expect(service.add).toHaveBeenCalledWith({ domain: 'a.example', reason: 'asked' }, 'admin1');
    expect(service.remove).toHaveBeenCalledWith('b1', 'admin1');
    expect(service.list).toHaveBeenCalledTimes(1);
  });
});
