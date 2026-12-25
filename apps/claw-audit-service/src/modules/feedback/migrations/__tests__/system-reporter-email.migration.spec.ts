import { vi } from 'vitest';

import { SystemReporterEmailMigration } from '../system-reporter-email.migration';

import type { FeedbackRepository } from '../../repositories/feedback.repository';

function build(adoptSystemReporter: ReturnType<typeof vi.fn>): SystemReporterEmailMigration {
  return new SystemReporterEmailMigration({
    adoptSystemReporter,
  } as unknown as FeedbackRepository);
}

describe('SystemReporterEmailMigration', () => {
  it('runs on bootstrap, whether or not rows change', async () => {
    for (const touched of [3, 0]) {
      const adopt = vi.fn().mockResolvedValue(touched);
      await build(adopt).onApplicationBootstrap();
      expect(adopt).toHaveBeenCalledTimes(1);
    }
  });

  it('never blocks boot when it fails', async () => {
    const adopt = vi.fn().mockRejectedValue(new Error('mongo down'));
    await expect(build(adopt).onApplicationBootstrap()).resolves.toBeUndefined();
  });
});
