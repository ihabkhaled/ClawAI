import { IS_PUBLIC_KEY } from '@claw/shared-auth';

import { ThreadGenerationMetricsService } from '../../services/thread-generation-metrics.service';
import { MetricsController } from '../metrics.controller';

describe('thread-generation-service metrics controller', () => {
  it('returns what the registered sections render', () => {
    const metrics = new ThreadGenerationMetricsService();
    metrics.registerSection(() => 'claw_threadgen_x 1\n');

    expect(new MetricsController(metrics).scrape()).toContain('claw_threadgen_x 1\n');
  });

  // Reachable inside the Docker network only: nginx has no /api/v1/metrics route to this service.
  it('serves the scrape without a user token', () => {
    expect(Reflect.getMetadata(IS_PUBLIC_KEY, MetricsController)).toBe(true);
  });
});
