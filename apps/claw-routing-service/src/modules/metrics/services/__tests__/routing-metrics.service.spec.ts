import { RoutingMetricsService } from '../routing-metrics.service';

describe('RoutingMetricsService', () => {
  it('renders nothing when no module registered a section', () => {
    expect(new RoutingMetricsService().render()).toBe('');
  });

  it('joins the series of every registered section, in order', () => {
    const metrics = new RoutingMetricsService();
    metrics.registerSection(() => '# TYPE a gauge\na 1\n');
    metrics.registerSection(() => 'b 2\n');

    expect(metrics.render()).toBe('# TYPE a gauge\na 1\nb 2\n');
  });

  it('skips a section that throws, so a scrape never fails over it', () => {
    const metrics = new RoutingMetricsService();
    metrics.registerSection(() => {
      throw new Error('boom');
    });
    metrics.registerSection(() => 'second 2\n');
    metrics.registerSection(() => {
      throw 'not an error object';
    });

    expect(metrics.render()).toBe('second 2\n');
  });
});
