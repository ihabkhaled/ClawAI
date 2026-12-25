import { type Mock, vi } from 'vitest';

import { SidecarHealthState } from '../../fetch/enums/sidecar-health-state.enum';
import { ResearchHealthStatus } from '../enums/research-health-status.enum';
import { HealthController } from '../health.controller';
import { ResearchHealthService } from '../services/research-health.service';

// Contract with health-service (apps/claw-health-service DEPENDENCY_PROBES):
// it reads `services.crawl4ai|flaresolverr|firecrawl|deepWorker` = 'up'|'down'|'disabled'
// from this exact body. Changing a key or a value here breaks its rows.
describe('research-service /health', () => {
  let report: Mock;
  let getBounded: Mock;
  let isListening: Mock;
  let controller: HealthController;

  beforeEach(() => {
    report = vi.fn();
    getBounded = vi.fn().mockResolvedValue('1700000000000');
    isListening = vi.fn().mockResolvedValue(true);
    controller = new HealthController(
      new ResearchHealthService(
        { report } as never,
        { getBounded } as never,
        {
          isListening,
        } as never,
      ),
    );
  });

  it('is ok with every sidecar disabled (the seeded default) and the worker beating', async () => {
    report.mockResolvedValue({
      crawl4ai: SidecarHealthState.DISABLED,
      flaresolverr: SidecarHealthState.DISABLED,
      firecrawl: SidecarHealthState.DISABLED,
    });

    await expect(controller.check()).resolves.toEqual({
      status: 'ok',
      service: 'research-service',
      services: {
        crawl4ai: 'disabled',
        flaresolverr: 'disabled',
        firecrawl: 'disabled',
        deepWorker: 'up',
        researchBrowser: 'up',
      },
    });
  });

  it('is degraded, never down, when an enabled sidecar does not answer', async () => {
    report.mockResolvedValue({
      crawl4ai: SidecarHealthState.UP,
      flaresolverr: SidecarHealthState.DOWN,
      firecrawl: SidecarHealthState.DISABLED,
    });

    const body = await controller.check();

    expect(body.status).toBe(ResearchHealthStatus.DEGRADED);
    expect(body.services).toMatchObject({
      crawl4ai: 'up',
      flaresolverr: 'down',
      firecrawl: 'disabled',
    });
  });

  it('is ok with only the worker row when the config table was unreadable', async () => {
    report.mockResolvedValue({});

    await expect(controller.check()).resolves.toMatchObject({
      status: 'ok',
      services: { deepWorker: 'up' },
    });
  });

  it('reports the worker down, and the service degraded, when its beat has lapsed', async () => {
    report.mockResolvedValue({});
    getBounded.mockResolvedValue(null);

    const body = await controller.check();

    expect(body.status).toBe(ResearchHealthStatus.DEGRADED);
    expect(body.services).toEqual({ deepWorker: 'down', researchBrowser: 'up' });
  });

  it('reports the headless browser down, and the service degraded, when its port is closed', async () => {
    report.mockResolvedValue({});
    isListening.mockResolvedValue(false);

    const body = await controller.check();

    expect(body.status).toBe(ResearchHealthStatus.DEGRADED);
    expect(body.services).toEqual({ deepWorker: 'up', researchBrowser: 'down' });
  });

  it('leaves the worker row out, never down, when Redis does not answer', async () => {
    report.mockResolvedValue({});
    getBounded.mockRejectedValue(new Error('timeout'));

    const body = await controller.check();

    expect(body.status).toBe(ResearchHealthStatus.OK);
    expect(body.services).toEqual({ researchBrowser: 'up' });
  });
});
