import { HealthCheckStatus } from '@claw/shared-types';
import { LIVE_SERVICE } from '@claw/shared-constants';

import { HighlightEngineState } from '../../../highlights/contracts/enums/highlight-engine-state.enum';
import { HealthService } from '../health.service';
import { prismaDouble } from '../../../../infrastructure/database/prisma/__tests__/support/prisma-double.helper';

describe('HealthService', () => {
  it('reports the Live service and owned database as healthy', async () => {
    const prisma = { $queryRaw: vi.fn().mockResolvedValue([{ '?column?': 1 }]) };
    const result = await new HealthService(prismaDouble(prisma)).check();

    expect(result.status).toBe(HealthCheckStatus.OK);
    expect(result.service).toBe(LIVE_SERVICE);
    expect(result.database).toBe('up');
    expect(Number.isNaN(Date.parse(result.timestamp))).toBe(false);
  });

  it('leaves the highlights field out while no engine is installed', async () => {
    const prisma = { $queryRaw: vi.fn().mockResolvedValue([{ '?column?': 1 }]) };
    const result = await new HealthService(prismaDouble(prisma)).check();

    expect(Object.hasOwn(result, 'highlights')).toBe(false);
  });

  it.each([HighlightEngineState.READY, HighlightEngineState.OFF])(
    'reports the engine as %s next to a healthy service',
    async (state) => {
      const prisma = { $queryRaw: vi.fn().mockResolvedValue([{ '?column?': 1 }]) };
      const engine = { health: () => ({ state, missingStages: [] }) };
      const result = await new HealthService(prismaDouble(prisma), engine as never).check();

      expect(result.highlights).toBe(state);
      expect(result.status).toBe(HealthCheckStatus.OK);
    },
  );

  it('reports highlights degraded without taking the service down', async () => {
    const prisma = { $queryRaw: vi.fn().mockResolvedValue([{ '?column?': 1 }]) };
    const engine = {
      health: () => ({ state: HighlightEngineState.DEGRADED, missingStages: ['JUDGE'] }),
    };
    const result = await new HealthService(prismaDouble(prisma), engine as never).check();

    expect(result.highlights).toBe('degraded');
    expect(result.status).toBe(HealthCheckStatus.OK);
    expect(result.database).toBe('up');
  });

  it('adds the upload scanner rows and the signature age when the worker has reported', async () => {
    const prisma = { $queryRaw: vi.fn().mockResolvedValue([{ '?column?': 1 }]) };
    const scanner = {
      report: vi.fn().mockResolvedValue({
        services: { highlightClamav: 'up', highlightClamavSignatures: 'down' },
        scannerSignatureAgeSeconds: 200_000,
      }),
    };
    const result = await new HealthService(
      prismaDouble(prisma),
      undefined,
      scanner as never,
    ).check();

    expect(result.services).toEqual({
      highlightClamav: 'up',
      highlightClamavSignatures: 'down',
    });
    expect(result.scannerSignatureAgeSeconds).toBe(200_000);
    // A scanner problem is another component: it never takes Live down.
    expect(result.status).toBe(HealthCheckStatus.OK);
  });

  it('stays healthy, and reports no scanner, when the scanner row cannot be read', async () => {
    const prisma = { $queryRaw: vi.fn().mockResolvedValue([{ '?column?': 1 }]) };
    const scanner = { report: vi.fn().mockRejectedValue(new Error('no such table')) };
    const result = await new HealthService(
      prismaDouble(prisma),
      undefined,
      scanner as never,
    ).check();

    expect(result.status).toBe(HealthCheckStatus.OK);
    expect(Object.hasOwn(result, 'services')).toBe(false);
  });

  it('does not ask for the scanner row when the database check failed', async () => {
    const prisma = { $queryRaw: vi.fn().mockRejectedValue(new Error('unavailable')) };
    const scanner = { report: vi.fn().mockResolvedValue({}) };
    const result = await new HealthService(
      prismaDouble(prisma),
      undefined,
      scanner as never,
    ).check();

    expect(result.database).toBe('down');
    expect(scanner.report).not.toHaveBeenCalled();
    expect(Object.hasOwn(result, 'services')).toBe(false);
  });

  it('puts the process rows next to the scanner rows', async () => {
    const prisma = { $queryRaw: vi.fn().mockResolvedValue([{ '?column?': 1 }]) };
    const scanner = { report: vi.fn().mockResolvedValue({ services: { highlightClamav: 'up' } }) };
    const processes = { report: vi.fn().mockResolvedValue({ videoDownloader: 'down' }) };
    const result = await new HealthService(
      prismaDouble(prisma),
      undefined,
      scanner as never,
      processes as never,
    ).check();

    expect(result.services).toEqual({ highlightClamav: 'up', videoDownloader: 'down' });
    expect(result.status).toBe(HealthCheckStatus.OK);
    expect(processes.report).toHaveBeenCalledWith(true);
  });

  it('reports down when the owned database cannot be reached', async () => {
    const prisma = { $queryRaw: vi.fn().mockRejectedValue(new Error('unavailable')) };
    const result = await new HealthService(prismaDouble(prisma)).check();

    expect(result.status).toBe(HealthCheckStatus.DOWN);
    expect(result.database).toBe('down');
  });
});
