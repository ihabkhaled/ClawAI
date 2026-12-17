import { DeepResearchJobOutcome } from '../../enums/research-metric-outcome.enum';
import { ResearchMetricsService } from '../research-metrics.service';

describe('ResearchMetricsService sections', () => {
  it('renders its own series with no section registered', () => {
    const metrics = new ResearchMetricsService();
    metrics.recordPlatformCall('openalex', true);

    expect(metrics.render()).toContain('claw_research_platform_calls_total');
  });

  it('appends every registered section after its own series', () => {
    const metrics = new ResearchMetricsService();
    metrics.recordPlatformCall('openalex', true);
    metrics.registerSection(() => 'claw_research_settings_x 1\n');

    const output = metrics.render();

    expect(output.indexOf('claw_research_platform_calls_total')).toBeLessThan(
      output.indexOf('claw_research_settings_x 1'),
    );
  });

  it('skips a section that throws and keeps the others', () => {
    const metrics = new ResearchMetricsService();
    metrics.registerSection(() => {
      throw new Error('boom');
    });
    metrics.registerSection(() => 'claw_research_ok 1\n');

    expect(metrics.render()).toContain('claw_research_ok 1');
  });

  it('skips a section that throws something that is not an Error', () => {
    const metrics = new ResearchMetricsService();
    metrics.registerSection(() => {
      throw 'plain text';
    });

    expect(() => metrics.render()).not.toThrow();
  });

  it('counts the K1, K2 and K3 measures of Deep research as plain totals', () => {
    const metrics = new ResearchMetricsService();
    metrics.recordDeepPages(8, 2);
    metrics.recordDeepSearches(9, 1);
    metrics.recordDeepJob(DeepResearchJobOutcome.PARTIAL);

    const output = metrics.render();

    expect(output).toContain('claw_research_deep_pages_total{outcome="ok"} 8');
    expect(output).toContain('claw_research_deep_pages_total{outcome="failed"} 2');
    expect(output).toContain('claw_research_deep_searches_total{outcome="ok"} 9');
    expect(output).toContain('claw_research_deep_jobs_total{outcome="partial"} 1');
  });
});
