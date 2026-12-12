import { type Mock, vi } from 'vitest';
import { ClientSurface } from '@claw/shared-types';

import { IS_PUBLIC_KEY } from '../../../app/decorators/public.decorator';
import { type UsersRepository } from '../../users/repositories/users.repository';
import { MetricsController } from '../controllers/metrics.controller';
import { AuthMetricsService } from '../services/auth-metrics.service';

describe('auth-service metrics by client', () => {
  let countOnlineByClient: Mock;
  let metrics: AuthMetricsService;

  beforeEach(() => {
    countOnlineByClient = vi.fn().mockResolvedValue({ WEB: 3, VSCODE: 1, CLI: 0, UNKNOWN: 2 });
    metrics = new AuthMetricsService({ countOnlineByClient } as unknown as UsersRepository);
  });

  it('reports users online now per client as a gauge', async () => {
    const text = await metrics.render();

    expect(text).toContain('# TYPE claw_auth_online_users gauge');
    expect(text).toContain('claw_auth_online_users{client="web"} 3');
    expect(text).toContain('claw_auth_online_users{client="vscode"} 1');
    expect(text).toContain('claw_auth_online_users{client="cli"} 0');
    expect(text).toContain('claw_auth_online_users{client="unknown"} 2');
  });

  it('counts model requests per client, with no other label and no user in it', async () => {
    metrics.recordModelRequest(ClientSurface.VSCODE);
    metrics.recordModelRequest(ClientSurface.VSCODE);
    metrics.recordModelRequest(undefined);

    const text = await metrics.render();

    expect(text).toContain('claw_auth_model_requests_total{client="vscode"} 2');
    expect(text).toContain('claw_auth_model_requests_total{client="unknown"} 1');
    expect(text).not.toMatch(/\{[^}]*(user|email|session)[^}]*\}/iu);
  });

  it('still answers the scrape when the database cannot be read', async () => {
    countOnlineByClient.mockRejectedValue(new Error('db down'));
    metrics.recordModelRequest(ClientSurface.CLI);

    const text = await metrics.render();

    expect(text).toContain('claw_auth_model_requests_total{client="cli"} 1');
    expect(text).not.toContain('claw_auth_online_users{');
  });

  it('adds the series of a registered section to the scrape', async () => {
    metrics.registerSection(() => '# TYPE extra gauge\nextra 1\n');

    const text = await metrics.render();

    expect(text).toContain('claw_auth_online_users{client="web"} 3');
    expect(text).toContain('extra 1');
  });

  it('skips a section that throws, so a scrape never fails over it', async () => {
    metrics.registerSection(() => {
      throw new Error('boom');
    });
    metrics.registerSection(() => 'second 2\n');
    metrics.registerSection(() => {
      throw 'not an error object';
    });

    const text = await metrics.render();

    expect(text).toContain('second 2');
    expect(text).toContain('claw_auth_online_users{client="web"} 3');
  });

  // Reachable inside the Docker network only: nginx has no /api/v1/metrics route.
  it('serves the scrape without a user token', () => {
    expect(Reflect.getMetadata(IS_PUBLIC_KEY, MetricsController)).toBe(true);
  });
});
