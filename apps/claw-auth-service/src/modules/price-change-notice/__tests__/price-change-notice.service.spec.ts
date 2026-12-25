import { beforeEach, describe, expect, it, vi } from 'vitest';

import { priceChangeNoticeSettingDefinitions as settings } from '../settings/price-change-notice.settings';
import { PriceChangeNoticeService } from '../services/price-change-notice.service';
import { candidate, daysFromNow, NOW, raised, version } from './price-change-notice.fixtures';

const values = new Map<string, number | boolean>();
const redis = { acquireLock: vi.fn(), releaseLock: vi.fn() };
const reader = { get: (definition: { key: string }) => values.get(definition.key) };
const repository = {
  findCandidates: vi.fn(),
  findOnSale: vi.fn(),
  findPaidVersion: vi.fn(),
  claim: vi.fn(),
  markSent: vi.fn(),
  markFailed: vi.fn(),
};
const renewals = { findTerm: vi.fn() };
const monthly = { interval: 'MONTHLY', endsAt: daysFromNow(10) };
const mailer = {
  isAvailable: vi.fn(),
  isReachable: vi.fn(),
  send: vi.fn(),
  siteUrl: () => 'https://example.test',
};

const service = new PriceChangeNoticeService(
  repository as never,
  mailer as never,
  renewals as never,
  redis as never,
  reader as never,
);

beforeEach(() => {
  vi.resetAllMocks();
  values.clear();
  values.set(settings.priceChangeNoticeEnabled.key, true);
  values.set(settings.priceChangeNoticeDaysBeforeEnd.key, 14);
  values.set(settings.priceChangeNoticeBatchSize.key, 100);
  values.set(settings.priceChangeNoticeMaxAttempts.key, 3);
  redis.acquireLock.mockResolvedValue(true);
  redis.releaseLock.mockResolvedValue(true);
  mailer.isAvailable.mockReturnValue(true);
  mailer.isReachable.mockResolvedValue(true);
  repository.findCandidates.mockResolvedValueOnce([candidate()]).mockResolvedValue([]);
  repository.findOnSale.mockResolvedValue(raised);
  repository.claim.mockResolvedValue('n-1');
  renewals.findTerm.mockResolvedValue(monthly);
});

describe('the daily price change notice', () => {
  it('is off by default', () => {
    expect(settings.priceChangeNoticeEnabled.default).toBe(false);
    expect(settings.priceChangeNoticeDaysBeforeEnd.default).toBe(14);
  });

  it('does nothing at all while off', async () => {
    values.set(settings.priceChangeNoticeEnabled.key, false);

    await service.run(NOW);

    expect(redis.acquireLock).not.toHaveBeenCalled();
    expect(repository.findCandidates).not.toHaveBeenCalled();
    expect(mailer.send).not.toHaveBeenCalled();
  });

  it('keeps the timer alive when a run fails', async () => {
    repository.findCandidates.mockReset().mockRejectedValue(new Error('database down'));

    await expect(service.tick()).resolves.toBeUndefined();
    expect(redis.releaseLock).toHaveBeenCalled();
  });

  it('claims before it sends, then records the send', async () => {
    const order: string[] = [];
    repository.claim.mockImplementation(async () => {
      order.push('claim');
      return 'n-1';
    });
    mailer.send.mockImplementation(async () => {
      order.push('send');
    });

    expect(await service.run(NOW)).toBe(1);

    expect(order).toEqual(['claim', 'send']);
    expect(repository.findCandidates).toHaveBeenCalledWith(NOW, daysFromNow(21), null);
    expect(repository.claim).toHaveBeenCalledWith(
      {
        userId: 'u-1',
        assignmentId: 'a-1',
        newPriceVersionId: 'v-new',
        oldPriceVersionId: 'v-old',
        oldAmountMinor: 500,
        newAmountMinor: 700,
        currency: 'USD',
        periodEnd: daysFromNow(10),
      },
      3,
    );
    expect(mailer.send.mock.calls[0]?.[0]).toBe('person@example.test');
    expect(mailer.send.mock.calls[0]?.[1].text).toContain('$2.80');
    expect(repository.markSent).toHaveBeenCalledWith('n-1', NOW);
  });

  it('says nothing to somebody who cancelled, and tells them once they resume', async () => {
    repository.findCandidates
      .mockReset()
      .mockImplementation(async (_now, _until, after) => (after === null ? [candidate()] : []));
    renewals.findTerm.mockResolvedValueOnce(null);

    expect(await service.run(NOW)).toBe(0);
    // No claim is taken, so nothing stops the mail later.
    expect(repository.claim).not.toHaveBeenCalled();
    expect(mailer.send).not.toHaveBeenCalled();
    expect(renewals.findTerm).toHaveBeenCalledWith('sub-1', 'u-1');

    expect(await service.run(NOW)).toBe(1);
    expect(mailer.send).toHaveBeenCalledTimes(1);
  });

  it('states the paid end, not the end of the grace window', async () => {
    repository.findCandidates
      .mockReset()
      .mockResolvedValueOnce([candidate({ validUntil: daysFromNow(13) })])
      .mockResolvedValue([]);

    await service.run(NOW);

    expect(repository.claim.mock.calls[0]?.[0].periodEnd).toEqual(daysFromNow(10));
    expect(mailer.send.mock.calls[0]?.[1].text).toContain('January 20, 2027');
  });

  it.each([
    ['is further away than the notice window', daysFromNow(16)],
    ['has passed and only grace is left', daysFromNow(-1)],
  ])('waits or stays silent when the paid end %s', async (_name, endsAt) => {
    renewals.findTerm.mockResolvedValue({ interval: 'MONTHLY', endsAt });

    expect(await service.run(NOW)).toBe(0);
    expect(repository.claim).not.toHaveBeenCalled();
  });

  it('sends nothing when somebody else holds the claim', async () => {
    repository.claim.mockResolvedValue(null);

    expect(await service.run(NOW)).toBe(0);
    expect(mailer.send).not.toHaveBeenCalled();
  });

  it('sends nothing when the price does not rise', async () => {
    repository.findOnSale.mockResolvedValue(version());

    await service.run(NOW);

    expect(repository.claim).not.toHaveBeenCalled();
    expect(mailer.send).not.toHaveBeenCalled();
  });

  it('compares a yearly term with the yearly price, not the monthly pin', async () => {
    repository.findCandidates
      .mockReset()
      // Written again in mid-term (a plan move, reconciliation): its length says nothing about the term.
      .mockResolvedValueOnce([candidate({ startsAt: daysFromNow(-2) })])
      .mockResolvedValue([]);
    renewals.findTerm.mockResolvedValue({ interval: 'YEARLY', endsAt: daysFromNow(10) });
    repository.findPaidVersion.mockResolvedValue(null);

    await service.run(NOW);

    expect(repository.findOnSale).toHaveBeenCalledWith('p-1', 'YEARLY');
    expect(repository.findPaidVersion).toHaveBeenCalledWith('p-1', 'YEARLY', daysFromNow(-2));
    expect(mailer.send).not.toHaveBeenCalled();
  });

  it('records a failed send and goes on with the next person', async () => {
    repository.findCandidates
      .mockReset()
      .mockResolvedValueOnce([candidate(), candidate({ assignmentId: 'a-2', userId: 'u-2' })])
      .mockResolvedValue([]);
    repository.claim.mockResolvedValueOnce('n-1').mockResolvedValueOnce('n-2');
    mailer.send.mockRejectedValueOnce(new Error('smtp down'));

    expect(await service.run(NOW)).toBe(1);
    expect(repository.markFailed).toHaveBeenCalledWith('n-1', 'Error');
    expect(repository.markSent).toHaveBeenCalledWith('n-2', NOW);
  });

  it('claims nobody while the mail server is down, so no attempt is used up', async () => {
    mailer.isReachable.mockResolvedValue(false);

    expect(await service.run(NOW)).toBe(0);
    expect(repository.claim).not.toHaveBeenCalled();
    expect(mailer.send).not.toHaveBeenCalled();
  });

  it('stops the run when the mail server goes away in the middle', async () => {
    repository.findCandidates
      .mockReset()
      .mockResolvedValueOnce([candidate(), candidate({ assignmentId: 'a-2', userId: 'u-2' })])
      .mockResolvedValue([]);
    mailer.isReachable.mockResolvedValueOnce(true).mockResolvedValue(false);
    mailer.send.mockRejectedValue(new Error('gone'));

    expect(await service.run(NOW)).toBe(0);
    expect(repository.claim).toHaveBeenCalledTimes(1);
  });

  it('claims nothing while mail is not configured', async () => {
    mailer.isAvailable.mockReturnValue(false);

    await service.run(NOW);

    expect(repository.claim).not.toHaveBeenCalled();
  });

  it('stops at the batch size', async () => {
    values.set(settings.priceChangeNoticeBatchSize.key, 1);
    repository.findCandidates
      .mockReset()
      .mockResolvedValueOnce([candidate(), candidate({ assignmentId: 'a-2', userId: 'u-2' })]);

    expect(await service.run(NOW)).toBe(1);
    expect(mailer.send).toHaveBeenCalledTimes(1);
  });

  it('has nobody to tell when no term was bought, and says so', async () => {
    repository.findCandidates.mockReset().mockResolvedValue([]);

    await expect(service.run(NOW)).resolves.toBe(0);
    await expect(service.status(NOW)).resolves.toEqual({
      enabled: true,
      mailConfigured: true,
      daysBeforeEnd: 14,
      recipients: 0,
    });
    expect(repository.claim).not.toHaveBeenCalled();
    expect(renewals.findTerm).not.toHaveBeenCalled();
    expect(mailer.send).not.toHaveBeenCalled();
  });

  it('counts who would be told before it is switched on, without claiming or sending', async () => {
    values.set(settings.priceChangeNoticeEnabled.key, false);

    await expect(service.status(NOW)).resolves.toMatchObject({ enabled: false, recipients: 1 });
    expect(repository.claim).not.toHaveBeenCalled();
    expect(mailer.send).not.toHaveBeenCalled();
  });

  it('lets only one replica run', async () => {
    redis.acquireLock.mockResolvedValue(false);

    await service.run(NOW);

    expect(repository.findCandidates).not.toHaveBeenCalled();
    expect(redis.releaseLock).not.toHaveBeenCalled();
  });
});
