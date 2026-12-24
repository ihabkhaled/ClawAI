import { LiveMetricsService } from '../live-metrics.service';

describe('LiveMetricsService', () => {
  it('joins the sections and skips one that throws', () => {
    const metrics = new LiveMetricsService();
    metrics.registerSection(() => 'claw_live_a 1\n');
    metrics.registerSection(() => {
      throw new Error('boom');
    });
    metrics.registerSection(() => 'claw_live_b 2\n');

    expect(metrics.render()).toBe('claw_live_a 1\nclaw_live_b 2\n');
  });
});
