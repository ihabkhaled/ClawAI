import { ThreadGenerationMetricsService } from '../thread-generation-metrics.service';

describe('ThreadGenerationMetricsService', () => {
  it('serves the deferred-claim counter at 0 before the first deferral', () => {
    const output = new ThreadGenerationMetricsService().render();

    expect(output).toContain('# TYPE claw_threadgen_claim_deferred_total counter');
    expect(output).toContain('claw_threadgen_claim_deferred_total 0');
  });

  it('counts each deferral and carries no label', () => {
    const metrics = new ThreadGenerationMetricsService();

    metrics.recordClaimDeferred();
    metrics.recordClaimDeferred();

    expect(metrics.render()).toContain('claw_threadgen_claim_deferred_total 2\n');
    expect(metrics.render()).not.toContain('claw_threadgen_claim_deferred_total{');
  });

  it('appends every registered section after its own series', () => {
    const metrics = new ThreadGenerationMetricsService();
    metrics.registerSection(() => 'claw_threadgen_settings_x 1\n');

    const output = metrics.render();

    expect(output.indexOf('claw_threadgen_claim_deferred_total')).toBeLessThan(
      output.indexOf('claw_threadgen_settings_x 1'),
    );
  });

  it('skips a section that throws and keeps the others', () => {
    const metrics = new ThreadGenerationMetricsService();
    metrics.registerSection(() => {
      throw new Error('boom');
    });
    metrics.registerSection(() => 'claw_threadgen_ok 1\n');

    expect(metrics.render()).toContain('claw_threadgen_ok 1');
  });

  it('skips a section that throws something that is not an Error', () => {
    const metrics = new ThreadGenerationMetricsService();
    metrics.registerSection(() => {
      throw 'plain text';
    });

    expect(metrics.render()).toContain('claw_threadgen_claim_deferred_total');
  });
});
