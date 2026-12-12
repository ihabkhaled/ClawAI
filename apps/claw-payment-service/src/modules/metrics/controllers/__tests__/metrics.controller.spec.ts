import { IS_PUBLIC_KEY } from '@claw/shared-auth';

import { PaymentMetricsService } from '../../services/payment-metrics.service';
import { MetricsController } from '../metrics.controller';

describe('payment-service metrics controller', () => {
  it('returns what the registered sections render', () => {
    const metrics = new PaymentMetricsService();
    metrics.registerSection(() => 'claw_payment_x 1\n');

    expect(new MetricsController(metrics).scrape()).toBe('claw_payment_x 1\n');
  });

  // Reachable inside the Docker network only: nginx has no /api/v1/metrics route.
  it('serves the scrape without a user token', () => {
    expect(Reflect.getMetadata(IS_PUBLIC_KEY, MetricsController)).toBe(true);
  });
});
