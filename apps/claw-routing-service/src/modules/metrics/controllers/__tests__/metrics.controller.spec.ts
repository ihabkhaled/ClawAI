import { IS_PUBLIC_KEY } from '../../../../app/decorators/public.decorator';
import { RoutingMetricsService } from '../../services/routing-metrics.service';
import { MetricsController } from '../metrics.controller';

describe('routing-service metrics controller', () => {
  it('returns what the registered sections render', () => {
    const metrics = new RoutingMetricsService();
    metrics.registerSection(() => 'claw_routing_x 1\n');

    expect(new MetricsController(metrics).scrape()).toBe('claw_routing_x 1\n');
  });

  // Reachable inside the Docker network only: nginx has no /api/v1/metrics route.
  it('serves the scrape without a user token', () => {
    expect(Reflect.getMetadata(IS_PUBLIC_KEY, MetricsController)).toBe(true);
  });
});
