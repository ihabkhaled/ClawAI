import { describe, expect, it, vi } from 'vitest';

import { ByteBudget } from '../byte-budget.utility';
import { readablePage } from '../readable-page.utility';

// The limit on page readers must hold: a task that waited too long is refused, not started.

vi.mock('../../constants/whole-file-memory.constants', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  PAGE_READ_SLOTS: 1,
  PAGE_READ_MAX_WAIT_MS: 100,
}));

const DEEP = `<html><body>${'<div>'.repeat(1_500)}words${'</div>'.repeat(1_500)}</body></html>`;

describe('readablePage when every reader is taken', () => {
  it('refuses the waiting pages with a busy reason', async () => {
    const results = await Promise.allSettled([
      readablePage(DEEP, 1_500),
      readablePage(DEEP, 1_500),
      readablePage(DEEP, 1_500),
    ]);

    const codes = results.map((result) =>
      result.status === 'rejected' ? (result.reason as { code: string }).code : 'ok',
    );
    expect(codes).toEqual(['PAGE_TOO_COMPLEX', 'PAGE_READER_BUSY', 'PAGE_READER_BUSY']);
  }, 30_000);
});

describe('ByteBudget', () => {
  const hold = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 200));

  it('refuses after the wait when it is given a reason', async () => {
    const budget = new ByteBudget(1, 0, 20, () => new Error('busy'));
    const first = budget.run(1, hold);

    await expect(budget.run(1, async () => 'ran')).rejects.toThrow('busy');
    await first;
    await expect(budget.run(1, async () => 'ran')).resolves.toBe('ran');
  });

  it('still starts the task anyway when it is given none', async () => {
    const budget = new ByteBudget(1, 0, 20);
    const first = budget.run(1, hold);

    await expect(budget.run(1, async () => 'ran')).resolves.toBe('ran');
    await first;
  });
});
