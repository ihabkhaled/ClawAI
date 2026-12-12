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
});
