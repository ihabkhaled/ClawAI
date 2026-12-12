import { type Mock, vi } from 'vitest';
// Files of an account that is gone from auth-service are handed to the ordinary purge, and only
// then. Auth saying EXISTS, or saying nothing clear, hands over nothing.

import { ORPHAN_OWNER_SWEEP_OWNERS_PER_PASS } from '../constants/account-deletion.constants';
import { AccountStanding } from '../enums/account-standing.enum';
import { OrphanOwnerSweeperManager } from '../managers/orphan-owner-sweeper.manager';
import { type AccountExistenceClient } from '../clients/account-existence.client';
import { type AccountPurgeManager } from '../managers/account-purge.manager';
import { type DeletedAccountsRepository } from '../repositories/deleted-accounts.repository';
import { type FilesRepository } from '../../files/repositories/files.repository';

describe('OrphanOwnerSweeperManager', () => {
  let findOwnerIdsAfter: Mock;
  let standing: Mock;
  let record: Mock;
  let runDue: Mock;
  let sweeper: OrphanOwnerSweeperManager;
  const now = new Date('2026-12-12T10:00:00.000Z');

  beforeEach(() => {
    findOwnerIdsAfter = vi.fn().mockResolvedValue(['user-a', 'user-b', 'user-c']);
    standing = vi.fn();
    record = vi.fn().mockResolvedValue(true);
    runDue = vi.fn().mockResolvedValue(0);
    sweeper = new OrphanOwnerSweeperManager(
      { findOwnerIdsAfter } as unknown as FilesRepository,
      { standing } as unknown as AccountExistenceClient,
      { record } as unknown as DeletedAccountsRepository,
      { runDue } as unknown as AccountPurgeManager,
    );
  });

  it('records a deletion only for the owner auth says is gone, and starts the purge', async () => {
    standing.mockImplementation(async (id: string) =>
      id === 'user-b' ? AccountStanding.GONE : AccountStanding.EXISTS,
    );

    const handed = await sweeper.sweep(now);

    expect(handed).toBe(1);
    expect(record).toHaveBeenCalledTimes(1);
    expect(record).toHaveBeenCalledWith(
      expect.objectContaining({ userId: 'user-b', round: 1, deletedAt: now.toISOString() }),
    );
    expect(record.mock.calls[0]?.[0].eventId).toMatch(/^orphan-sweep:[0-9a-f]{32}$/);
    expect(runDue).toHaveBeenCalledTimes(1);
  });

  it('hands over nothing while auth exists or does not answer clearly', async () => {
    standing.mockResolvedValueOnce(AccountStanding.EXISTS);
    standing.mockResolvedValueOnce(AccountStanding.UNKNOWN);
    standing.mockResolvedValueOnce(AccountStanding.EXISTS);

    expect(await sweeper.sweep(now)).toBe(0);
    expect(record).not.toHaveBeenCalled();
    expect(runDue).not.toHaveBeenCalled();
  });

  it('asks about a bounded number of owners and continues where it stopped, then wraps', async () => {
    const full = Array.from(
      { length: ORPHAN_OWNER_SWEEP_OWNERS_PER_PASS },
      (_, i) => `u${String(i).padStart(3, '0')}`,
    );
    findOwnerIdsAfter.mockResolvedValueOnce(full).mockResolvedValueOnce(['z1']);
    standing.mockResolvedValue(AccountStanding.EXISTS);

    await sweeper.sweep(now);
    await sweeper.sweep(now);
    await sweeper.sweep(now);

    expect(findOwnerIdsAfter).toHaveBeenNthCalledWith(1, '', ORPHAN_OWNER_SWEEP_OWNERS_PER_PASS);
    expect(findOwnerIdsAfter).toHaveBeenNthCalledWith(
      2,
      full.at(-1),
      ORPHAN_OWNER_SWEEP_OWNERS_PER_PASS,
    );
    // The short page was the end of the list: the next pass starts over.
    expect(findOwnerIdsAfter).toHaveBeenNthCalledWith(3, '', ORPHAN_OWNER_SWEEP_OWNERS_PER_PASS);
  });

  it('never raises when the database fails, and a later pass still runs', async () => {
    findOwnerIdsAfter.mockRejectedValueOnce(new Error('database down'));

    expect(await sweeper.sweep(now)).toBe(0);
    standing.mockResolvedValue(AccountStanding.EXISTS);
    expect(await sweeper.sweep(now)).toBe(0);
    expect(findOwnerIdsAfter).toHaveBeenCalledTimes(2);
  });

  it('does not run two passes at once', async () => {
    let release: () => void = () => 0;
    findOwnerIdsAfter.mockImplementationOnce(
      () =>
        new Promise<string[]>((resolve) => {
          release = () => resolve([]);
        }),
    );

    const first = sweeper.sweep(now);
    expect(await sweeper.sweep(now)).toBe(0);
    release();
    await first;

    expect(findOwnerIdsAfter).toHaveBeenCalledTimes(1);
  });
});
