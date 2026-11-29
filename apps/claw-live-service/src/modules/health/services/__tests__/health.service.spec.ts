import { HealthCheckStatus } from '@claw/shared-types';
import { LIVE_SERVICE } from '@claw/shared-constants';

import { HighlightEngineState } from '../../../highlights/contracts/enums/highlight-engine-state.enum';
import { HealthService } from '../health.service';

describe('HealthService', () => {
  it('reports the Live service and owned database as healthy', async () => {
    const prisma = { $queryRaw: vi.fn().mockResolvedValue([{ '?column?': 1 }]) };
    const result = await new HealthService(prisma as never).check();

    expect(result.status).toBe(HealthCheckStatus.OK);
    expect(result.service).toBe(LIVE_SERVICE);
    expect(result.database).toBe('up');
    expect(Number.isNaN(Date.parse(result.timestamp))).toBe(false);
  });

  it('leaves the highlights field out while no engine is installed', async () => {
    const prisma = { $queryRaw: vi.fn().mockResolvedValue([{ '?column?': 1 }]) };
    const result = await new HealthService(prisma as never).check();

    expect(Object.hasOwn(result, 'highlights')).toBe(false);
  });

  it.each([HighlightEngineState.READY, HighlightEngineState.OFF])(
    'reports the engine as %s next to a healthy service',
    async (state) => {
      const prisma = { $queryRaw: vi.fn().mockResolvedValue([{ '?column?': 1 }]) };
      const engine = { health: () => ({ state, missingStages: [] }) };
      const result = await new HealthService(prisma as never, engine as never).check();

      expect(result.highlights).toBe(state);
      expect(result.status).toBe(HealthCheckStatus.OK);
    },
  );

  it('reports highlights degraded without taking the service down', async () => {
    const prisma = { $queryRaw: vi.fn().mockResolvedValue([{ '?column?': 1 }]) };
    const engine = {
      health: () => ({ state: HighlightEngineState.DEGRADED, missingStages: ['JUDGE'] }),
    };
    const result = await new HealthService(prisma as never, engine as never).check();

    expect(result.highlights).toBe('degraded');
    expect(result.status).toBe(HealthCheckStatus.OK);
    expect(result.database).toBe('up');
  });

  it('reports down when the owned database cannot be reached', async () => {
    const prisma = { $queryRaw: vi.fn().mockRejectedValue(new Error('unavailable')) };
    const result = await new HealthService(prisma as never).check();

    expect(result.status).toBe(HealthCheckStatus.DOWN);
    expect(result.database).toBe('down');
  });
});
