import { PlatformReadMode, VendorPlatform } from '../enums/platform-read-kind.enum';
import { VendorReadError, VendorReadFailure } from '../types/vendor-read-error';
import { VendorSkipReason } from '../types/vendor-read.types';
import { harnessOf } from './support/vendor-services.support';

const X = 'apify-x-search';

describe('VendorReadService', () => {
  it('lists no row for a platform that is switched off, even with a row and a key', async () => {
    const { service } = await harnessOf([X], []);
    expect(await service.rowsFor(VendorPlatform.X, PlatformReadMode.SEARCH)).toEqual([]);
  });

  it('lists the rows of one platform and mode, in the order the repository gives', async () => {
    const { service } = await harnessOf(
      [X, 'apify-facebook-search', 'serpent-x-profile'],
      [VendorPlatform.X],
    );
    const rows = await service.rowsFor(VendorPlatform.X, PlatformReadMode.SEARCH);
    expect(rows.map((r) => r.row.what)).toEqual(['X_SEARCH', 'X_PROFILE']);
  });

  it('calls an actor row and books the vendor-reported charge', async () => {
    const h = await harnessOf([X], [VendorPlatform.X]);
    const [entry] = await h.service.rowsFor(VendorPlatform.X, PlatformReadMode.SEARCH);
    const outcome = await h.service.call(entry!, 'job-1', 'climate', undefined);
    expect(outcome.skipped).toBeNull();
    expect(outcome.result?.items.map((i) => i.author)).toEqual(['someone', 'other']);
    expect(outcome.result?.costMicroUsd).toBe(25_000);
    expect(await h.spend.jobSpent('job-1')).toBe(25_000);
    // The vendor got the search words and the limit, nothing about the job.
    const [key, actor, query] = h.actors.run.mock.calls[0] as [string, unknown, string];
    expect(query).toBe('climate');
    expect(JSON.stringify([actor, query])).not.toContain('job-1');
    expect(key).toBeDefined();
  });

  it('calls a mapped row with the words, not with the job, and books its flat price', async () => {
    const h = await harnessOf(['serpent-reddit-search'], [VendorPlatform.REDDIT]);
    const [entry] = await h.service.rowsFor(VendorPlatform.REDDIT, PlatformReadMode.SEARCH);
    const outcome = await h.service.call(entry!, 'job-9', 'a topic', undefined);
    expect(outcome.result?.items[0]?.url).toContain('reddit.com');
    expect(h.mapped.read.mock.calls[0]?.[3]).toBe('a topic');
    expect(JSON.stringify(h.mapped.read.mock.calls[0])).not.toContain('job-9');
    expect(await h.spend.jobSpent('job-9')).toBe(120);
  });

  it('completes a path-only link with the fixed prefix of the row', async () => {
    const h = await harnessOf(['serpent-reddit-search'], [VendorPlatform.REDDIT]);
    const [entry] = await h.service.rowsFor(VendorPlatform.REDDIT, PlatformReadMode.SEARCH);
    const outcome = await h.service.call(entry!, 'job-9', 'a topic', undefined);
    expect(outcome.result?.items[0]?.url).toBe(
      'https://www.reddit.com/r/x/comments/1abcde/a_thread/',
    );
  });

  it('reads a Reddit post from its link: post id as the value, community as an extra parameter', async () => {
    const h = await harnessOf(['serpent-reddit-post'], [VendorPlatform.REDDIT]);
    const [entry] = await h.service.rowsFor(VendorPlatform.REDDIT, PlatformReadMode.LINK);
    const outcome = await h.service.call(
      entry!,
      'job-7',
      'https://www.reddit.com/r/python/comments/1AbCdE/some_title/',
      undefined,
    );
    expect(outcome.result?.items.map((i) => i.author)).toEqual(['commenter', 'other']);
    const call = h.mapped.read.mock.calls[0] as unknown[];
    expect(call[3]).toBe('1abcde');
    expect(call[7]).toEqual({ subreddit: 'python' });
  });

  it('does not call a vendor for a Reddit link that is not a post link', async () => {
    const h = await harnessOf(['serpent-reddit-post'], [VendorPlatform.REDDIT]);
    const [entry] = await h.service.rowsFor(VendorPlatform.REDDIT, PlatformReadMode.LINK);
    const outcome = await h.service.call(
      entry!,
      'job-7',
      'https://www.reddit.com/r/python/',
      undefined,
    );
    expect(outcome).toEqual({
      skipped: VendorSkipReason.NOT_PUBLIC,
      result: null,
      costMicroUsd: 0,
    });
    expect(h.mapped.read).not.toHaveBeenCalled();
  });

  it('skips at the money cap and never calls the vendor', async () => {
    const h = await harnessOf([X], [VendorPlatform.X], {
      'research.vendorJobCapMicroUsd': '50000',
    });
    const [entry] = await h.service.rowsFor(VendorPlatform.X, PlatformReadMode.SEARCH);
    const outcome = await h.service.call(entry!, 'job', 'q');
    expect(outcome).toEqual({ skipped: VendorSkipReason.JOB_CAP, result: null, costMicroUsd: 0 });
    expect(h.actors.run).not.toHaveBeenCalled();
  });

  it('skips when the platform was switched off after the rows were listed', async () => {
    const h = await harnessOf([X], [VendorPlatform.X]);
    const [entry] = await h.service.rowsFor(VendorPlatform.X, PlatformReadMode.SEARCH);
    const off = await harnessOf([X], []);
    const outcome = await off.service.call(entry!, 'job', 'q');
    expect(outcome.skipped).toBe(VendorSkipReason.PLATFORM_OFF);
  });

  it('turns every vendor failure into a skip, never a throw, and gives the hold back', async () => {
    for (const failure of [
      VendorReadFailure.RUN_FAILED,
      VendorReadFailure.TIMED_OUT,
      VendorReadFailure.UNREACHABLE,
    ]) {
      const h = await harnessOf([X], [VendorPlatform.X]);
      h.actors.run.mockRejectedValue(new VendorReadError(failure, 'x'));
      const [entry] = await h.service.rowsFor(VendorPlatform.X, PlatformReadMode.SEARCH);
      const outcome = await h.service.call(entry!, 'job', 'q');
      expect(outcome).toEqual({ skipped: VendorSkipReason.FAILED, result: null, costMicroUsd: 0 });
      expect(await h.spend.jobSpent('job')).toBe(0);
    }
  });

  it('books the charge of a run that was started and then failed', async () => {
    const h = await harnessOf([X], [VendorPlatform.X]);
    h.actors.run.mockRejectedValue(new VendorReadError(VendorReadFailure.TIMED_OUT, 'x', 60_000));
    const [entry] = await h.service.rowsFor(VendorPlatform.X, PlatformReadMode.SEARCH);
    const outcome = await h.service.call(entry!, 'job', 'q');
    expect(await h.spend.jobSpent('job')).toBe(60_000);
    // The same number comes back to the caller, so the job's cost ledger never reads $0 for a billed run.
    expect(outcome.costMicroUsd).toBe(60_000);
  });

  it('returns the booked cost on success, and the flat price of a mapped call that timed out', async () => {
    const ok = await harnessOf([X], [VendorPlatform.X]);
    const [entry] = await ok.service.rowsFor(VendorPlatform.X, PlatformReadMode.SEARCH);
    const done = await ok.service.call(entry!, 'job', 'q');
    expect(done.costMicroUsd).toBe(25_000);
    expect(done.costMicroUsd).toBe(await ok.spend.jobSpent('job'));

    const slow = await harnessOf(['serpent-reddit-search'], [VendorPlatform.REDDIT]);
    slow.mapped.read.mockRejectedValue(new VendorReadError(VendorReadFailure.TIMED_OUT, 'x'));
    const [row] = await slow.service.rowsFor(VendorPlatform.REDDIT, PlatformReadMode.SEARCH);
    const timedOut = await slow.service.call(row!, 'job-2', 'q');
    expect(timedOut.skipped).toBe(VendorSkipReason.FAILED);
    expect(timedOut.costMicroUsd).toBe(120);
    expect(await slow.spend.jobSpent('job-2')).toBe(120);

    const refused = await harnessOf(['serpent-reddit-search'], [VendorPlatform.REDDIT]);
    refused.mapped.read.mockRejectedValue(new VendorReadError(VendorReadFailure.UNREACHABLE, 'x'));
    const [other] = await refused.service.rowsFor(VendorPlatform.REDDIT, PlatformReadMode.SEARCH);
    expect((await refused.service.call(other!, 'job-3', 'q')).costMicroUsd).toBe(0);
  });

  it('on out of credit skips, switches the row off and says why, without throwing', async () => {
    const h = await harnessOf([X], [VendorPlatform.X]);
    h.actors.run.mockRejectedValue(new VendorReadError(VendorReadFailure.OUT_OF_CREDIT, 'x'));
    const [entry] = await h.service.rowsFor(VendorPlatform.X, PlatformReadMode.SEARCH);
    const outcome = await h.service.call(entry!, 'job', 'q');
    expect(outcome.skipped).toBe(VendorSkipReason.OUT_OF_CREDIT);
    expect(h.repository.update).toHaveBeenCalledWith(
      'id-apify-x-search',
      expect.objectContaining({ enabled: false, creditExhaustedAt: expect.any(Date) }),
    );
  });

  it('tells the admins once (through the credit service) before it switches an empty row off', async () => {
    const h = await harnessOf([X], [VendorPlatform.X]);
    h.actors.run.mockRejectedValue(new VendorReadError(VendorReadFailure.OUT_OF_CREDIT, 'x'));
    const [entry] = await h.service.rowsFor(VendorPlatform.X, PlatformReadMode.SEARCH);
    await h.service.call(entry!, 'job', 'q');
    expect(h.credit.markExhausted).toHaveBeenCalledTimes(1);
    expect(h.credit.markExhausted).toHaveBeenCalledWith(entry!.provider);
    const marked = h.credit.markExhausted.mock.invocationCallOrder[0] ?? 0;
    expect(marked).toBeLessThan(h.repository.update.mock.invocationCallOrder[0] ?? 0);
  });

  it('does not tell the admins for a failure that is not out of credit', async () => {
    const h = await harnessOf([X], [VendorPlatform.X]);
    h.actors.run.mockRejectedValue(new VendorReadError(VendorReadFailure.UNREACHABLE, 'x'));
    const [entry] = await h.service.rowsFor(VendorPlatform.X, PlatformReadMode.SEARCH);
    await h.service.call(entry!, 'job', 'q');
    expect(h.credit.markExhausted).not.toHaveBeenCalled();
  });

  it('skips a row that returns an unreadable reply', async () => {
    const h = await harnessOf([X], [VendorPlatform.X]);
    h.actors.run.mockResolvedValue({ items: 'not a list', costMicroUsd: 1_000 });
    const [entry] = await h.service.rowsFor(VendorPlatform.X, PlatformReadMode.SEARCH);
    expect((await h.service.call(entry!, 'job', 'q')).skipped).toBe(VendorSkipReason.FAILED);
  });

  it('survives concurrent jobs at the cap: only as many calls start as the cap pays for', async () => {
    const h = await harnessOf([X], [VendorPlatform.X], {
      'research.vendorDayCapMicroUsd': '300000',
    });
    const [entry] = await h.service.rowsFor(VendorPlatform.X, PlatformReadMode.SEARCH);
    const outcomes = await Promise.all(
      Array.from({ length: 12 }, (_, i) => h.service.call(entry!, `job-${String(i)}`, 'q')),
    );
    expect(outcomes.filter((o) => o.skipped === null)).toHaveLength(3);
    expect(h.actors.run).toHaveBeenCalledTimes(3);
  });
});
