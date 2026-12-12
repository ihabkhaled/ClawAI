import { IS_PUBLIC_KEY } from '@claw/shared-auth';

import { ThreadsMetricsService } from '../../services/threads-metrics.service';
import { MetricsController } from '../metrics.controller';

describe('threads-service metrics controller', () => {
  it('returns what the registered sections render', () => {
    const metrics = new ThreadsMetricsService();
    metrics.registerSection(() => 'claw_threads_x 1\n');

    expect(new MetricsController(metrics).scrape()).toBe('claw_threads_x 1\n');
  });

  // Reachable inside the Docker network only: nginx has no /api/v1/metrics route to this service.
  it('serves the scrape without a user token', () => {
    expect(Reflect.getMetadata(IS_PUBLIC_KEY, MetricsController)).toBe(true);
  });
});
