import { IncidentMetric } from '../../../incidents/enums/incident-metric.enum';
import { IncidentMetricsService } from '../incident-metrics.service';

describe('IncidentMetricsService', () => {
  it('renders nothing before anything was counted', () => {
    expect(new IncidentMetricsService().render()).toBe('');
  });

  it('adds up a counter per label set', () => {
    const metrics = new IncidentMetricsService();
    metrics.increment(IncidentMetric.REFUSALS, 1, { reason: 'stale' });
    metrics.increment(IncidentMetric.REFUSALS, 2, { reason: 'stale' });
    metrics.increment(IncidentMetric.REFUSALS, 1, { reason: 'signature' });

    expect(metrics.render()).toBe(
      [
        '# TYPE claw_incident_refusals_total counter',
        'claw_incident_refusals_total{reason="stale"} 3',
        'claw_incident_refusals_total{reason="signature"} 1',
        '',
      ].join('\n'),
    );
  });

  it('never lets free text become a label', () => {
    const metrics = new IncidentMetricsService();
    metrics.increment(IncidentMetric.REFUSALS, 1, { reason: 'x"} 1\ninjected 1' });

    expect(metrics.render()).toContain('{reason="other"} 1');
    expect(metrics.render()).not.toContain('injected');
  });

  it('skips a section that throws, so a scrape never fails over it', () => {
    const metrics = new IncidentMetricsService();
    metrics.registerSection(() => {
      throw new Error('boom');
    });
    metrics.registerSection(() => 'second 2\n');

    expect(metrics.render()).toBe('second 2\n');
  });
});
