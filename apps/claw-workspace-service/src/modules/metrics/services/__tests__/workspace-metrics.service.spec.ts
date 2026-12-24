import { WorkspaceMetricsService } from '../workspace-metrics.service';

describe('WorkspaceMetricsService', () => {
  it('joins the sections and skips one that throws', () => {
    const metrics = new WorkspaceMetricsService();
    metrics.registerSection(() => 'claw_workspace_a 1\n');
    metrics.registerSection(() => {
      throw new Error('boom');
    });
    metrics.registerSection(() => 'claw_workspace_b 2\n');

    expect(metrics.render()).toBe('claw_workspace_a 1\nclaw_workspace_b 2\n');
  });
});
