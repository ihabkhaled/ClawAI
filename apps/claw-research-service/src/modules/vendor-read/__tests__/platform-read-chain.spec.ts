import { beforeEach, vi } from 'vitest';

import { PlatformContentBlockedReason } from '../../platform-content/enums/platform-content-blocked-reason.enum';
import { PlatformContentKind } from '../../platform-content/enums/platform-content-kind.enum';
import { PlatformContentProvenance } from '../../platform-content/enums/platform-content-provenance.enum';
import { PlatformContentStatus } from '../../platform-content/enums/platform-content-status.enum';
import { PlatformContentService } from '../../platform-content/services/platform-content.service';
import { PlatformReadService } from '../services/platform-read.service';
import { VendorPlatform } from '../enums/platform-read-kind.enum';
import { VendorReadError, VendorReadFailure } from '../types/vendor-read-error';
import { type Harness, harnessOf } from './support/vendor-services.support';
import type { PlatformContentAdapter } from '../../platform-content/types/platform-content.types';

const LINK = 'https://www.youtube.com/watch?v=abcdefghijk';
const SLUGS = [
  'serpent-youtube-transcript',
  'serpent-youtube-comments',
  'apify-page-reader',
  'serpent-reddit-post',
];

function adapterFor(
  canonicalUrl: string,
  host: string,
  read: PlatformContentAdapter['read'],
): PlatformContentAdapter {
  return {
    id: 'demo',
    hosts: [host],
    match: (url) =>
      url.hostname.endsWith(host)
        ? { platform: 'Demo', canonicalUrl, kind: PlatformContentKind.VIDEO, params: {} }
        : null,
    read,
  };
}

const refused = (reason = PlatformContentBlockedReason.LOGIN_WALL) => ({
  blocked: true as const,
  reason,
  message: 'no',
});

describe('the vendor step of the platform-content chain', () => {
  const read = vi.fn<PlatformContentAdapter['read']>();
  const archived = vi.fn();
  const snippet = vi.fn();
  let harness: Harness;
  let service: PlatformContentService;

  async function build(
    platforms: readonly VendorPlatform[],
    slugs: readonly string[] = SLUGS,
    withVendor = true,
  ): Promise<void> {
    harness = await harnessOf(slugs, platforms);
    service = new PlatformContentService(
      [adapterFor(LINK, 'youtube.com', read)],
      { isEnabled: vi.fn(async () => true) } as never,
      {
        createContext: () => ({ signal: new AbortController().signal, fetchPublic: vi.fn() }),
      } as never,
      { archived, snippet } as never,
      undefined,
      withVendor ? new PlatformReadService(harness.service) : undefined,
    );
  }

  beforeEach(() => {
    for (const fn of [read, archived, snippet]) {
      fn.mockReset();
    }
    archived.mockResolvedValue(null);
    snippet.mockResolvedValue(null);
  });

  it('asks our own server first: a live read never reaches a vendor', async () => {
    await build([VendorPlatform.YOUTUBE]);
    read.mockResolvedValue({
      platform: 'YouTube',
      canonicalUrl: LINK,
      kind: PlatformContentKind.VIDEO,
      comments: [],
      provenance: PlatformContentProvenance.LIVE,
      warnings: [],
    });
    const out = await service.read({ url: LINK, userId: 'u', deepResearchJobId: 'job' });
    expect(out.status).toBe(PlatformContentStatus.OK);
    expect(harness.mapped.read).not.toHaveBeenCalled();
  });

  it('after our own server was refused, a Deep research job gets a labelled vendor copy before archive and snippet', async () => {
    await build([VendorPlatform.YOUTUBE]);
    read.mockResolvedValue(refused());
    const out = await service.read({ url: LINK, userId: 'user-1', deepResearchJobId: 'job-1' });
    expect(out).toMatchObject({
      status: PlatformContentStatus.OK,
      record: { provenance: 'vendor', platform: 'YouTube', canonicalUrl: LINK },
    });
    if (out.status !== PlatformContentStatus.OK) throw new Error('unreachable');
    expect(out.record.transcript?.map((l) => l.text)).toEqual([
      'First line of the talk',
      'Second line of the talk',
    ]);
    expect(out.record.comments.map((c) => c.author)).toEqual(['viewer1', 'viewer2']);
    expect(out.record.warnings.join(' ')).toMatch(/paid collecting service/u);
    expect(archived).not.toHaveBeenCalled();
    expect(snippet).not.toHaveBeenCalled();
    // The vendor got the public link and nothing of the user or the job.
    const sent = JSON.stringify(harness.mapped.read.mock.calls);
    expect(sent).toContain(LINK);
    expect(sent).not.toContain('user-1');
    expect(sent).not.toContain('job-1');
  });

  it('never asks a vendor without a job: chat (and the internal route) cannot reach one', async () => {
    await build([VendorPlatform.YOUTUBE]);
    read.mockResolvedValue(refused());
    await service.read({ url: LINK, userId: 'u' });
    expect(harness.mapped.read).not.toHaveBeenCalled();
    expect(archived).toHaveBeenCalledTimes(1);
    expect(snippet).toHaveBeenCalledTimes(1);
  });

  it('never asks a vendor for a page that is gone, or whose bytes the scanner refused', async () => {
    await build([VendorPlatform.YOUTUBE]);
    for (const reason of [
      PlatformContentBlockedReason.NOT_FOUND,
      PlatformContentBlockedReason.SCAN_REFUSED,
    ]) {
      read.mockResolvedValue(refused(reason));
      await service.read({ url: LINK, userId: 'u', deepResearchJobId: 'job' });
    }
    expect(harness.mapped.read).not.toHaveBeenCalled();
  });

  it('is not asked when the platform switch is off, then falls to archive and snippet', async () => {
    await build([]);
    read.mockResolvedValue(refused());
    archived.mockResolvedValue({
      platform: 'Demo',
      canonicalUrl: LINK,
      kind: PlatformContentKind.VIDEO,
      comments: [],
      provenance: PlatformContentProvenance.ARCHIVED,
      warnings: [],
    });
    const out = await service.read({ url: LINK, userId: 'u', deepResearchJobId: 'job' });
    expect(out).toMatchObject({
      status: PlatformContentStatus.OK,
      record: { provenance: 'archived' },
    });
    expect(harness.mapped.read).not.toHaveBeenCalled();
  });

  it('falls to the archive when the vendor is at its money cap or fails', async () => {
    await build([VendorPlatform.YOUTUBE]);
    harness.mapped.read.mockRejectedValue(new VendorReadError(VendorReadFailure.UNREACHABLE, 'x'));
    read.mockResolvedValue(refused());
    await service.read({ url: LINK, userId: 'u', deepResearchJobId: 'job' });
    expect(archived).toHaveBeenCalledTimes(1);
    await build([VendorPlatform.YOUTUBE]);
    await harness.spend.reserve('job', VendorPlatform.YOUTUBE, 399_900);
    read.mockResolvedValue(refused());
    await service.read({ url: LINK, userId: 'u', deepResearchJobId: 'job' });
    expect(harness.mapped.read).not.toHaveBeenCalled();
    expect(archived).toHaveBeenCalledTimes(2);
  });

  it('is skipped honestly with no vendor read model wired (the optional dependency is absent)', async () => {
    await build([VendorPlatform.YOUTUBE], SLUGS, false);
    read.mockResolvedValue(refused());
    const out = await service.read({ url: LINK, userId: 'u', deepResearchJobId: 'job' });
    expect(out.status).toBe(PlatformContentStatus.BLOCKED);
  });

  it('reads a link of a platform with no row through the page reader, and not for a link with a login in it', async () => {
    harness = await harnessOf(SLUGS, [VendorPlatform.WEB]);
    const reader = new PlatformReadService(harness.service);
    const { record, costMicroUsd } = await reader.read(
      'job',
      'https://example.org/page',
      PlatformContentKind.ARTICLE,
    );
    expect(costMicroUsd).toBe(25_000);
    expect(record).toMatchObject({
      provenance: 'vendor',
      title: 'A page',
      caption: expect.stringContaining('Clean text'),
    });
    const nothing = { record: null, costMicroUsd: 0 };
    expect(
      await reader.read('job', 'https://u:p@example.org/page', PlatformContentKind.ARTICLE),
    ).toEqual(nothing);
    expect(
      await reader.read(
        'job',
        'https://example.org/page?access_token=1',
        PlatformContentKind.ARTICLE,
      ),
    ).toEqual(nothing);
    expect(harness.actors.run).toHaveBeenCalledTimes(1);
  });

  it('pays for one read kind once even when two rows offer it', async () => {
    harness = await harnessOf(
      ['serpent-youtube-transcript', 'serpent-youtube-transcript'],
      [VendorPlatform.YOUTUBE],
    );
    await new PlatformReadService(harness.service).read('job', LINK, PlatformContentKind.VIDEO);
    expect(harness.mapped.read).toHaveBeenCalledTimes(1);
  });

  describe('what a link read costs', () => {
    const asked = { url: LINK, userId: 'u', deepResearchJobId: 'job' };

    it('reports the cost on the answer, and each counter holds it exactly once', async () => {
      await build([VendorPlatform.YOUTUBE]);
      read.mockResolvedValue(refused());
      const out = await service.read(asked);
      expect(out).toMatchObject({ status: PlatformContentStatus.OK, costMicroUsd: 400 });
      expect(harness.redis.total('job:job:all')).toBe(400);
      expect(harness.redis.total('day:')).toBe(400);
    });

    it('books a paid call that failed after the vendor may have charged, though nothing was read', async () => {
      await build([VendorPlatform.YOUTUBE]);
      harness.mapped.read.mockRejectedValue(new VendorReadError(VendorReadFailure.TIMED_OUT, 'x'));
      read.mockResolvedValue(refused());
      const out = await service.read(asked);
      expect(out).toMatchObject({ status: PlatformContentStatus.BLOCKED, costMicroUsd: 400 });
      expect(harness.redis.total('day:')).toBe(400);
    });

    it('books nothing, and says nothing, for a call the vendor never got', async () => {
      await build([VendorPlatform.YOUTUBE]);
      harness.mapped.read.mockRejectedValue(
        new VendorReadError(VendorReadFailure.UNREACHABLE, 'x'),
      );
      read.mockResolvedValue(refused());
      const out = await service.read(asked);
      expect(out).not.toHaveProperty('costMicroUsd');
      expect(harness.redis.total('day:')).toBe(0);
    });

    it('asks no paid row that could pass the job budget, and the free readers still follow', async () => {
      await build([VendorPlatform.YOUTUBE]);
      read.mockResolvedValue(refused());
      await service.read({ ...asked, deepResearchBudgetMicroUsd: 100 });
      expect(harness.mapped.read).not.toHaveBeenCalled();
      expect(archived).toHaveBeenCalledTimes(1);
      expect(snippet).toHaveBeenCalledTimes(1);
    });

    it('stops asking rows once the budget left is used up by the first one', async () => {
      await build([VendorPlatform.YOUTUBE]);
      read.mockResolvedValue(refused());
      const out = await service.read({ ...asked, deepResearchBudgetMicroUsd: 250 });
      expect(harness.mapped.read).toHaveBeenCalledTimes(1);
      expect(out).toMatchObject({ costMicroUsd: 200 });
    });

    it('a read without a job costs nothing and never moves a counter', async () => {
      await build([VendorPlatform.YOUTUBE]);
      read.mockResolvedValue(refused());
      const out = await service.read({ url: LINK, userId: 'u' });
      expect(out).not.toHaveProperty('costMicroUsd');
      expect(harness.redis.counters.size).toBe(0);
    });

    it('a platform switched off is not asked and costs nothing', async () => {
      await build([]);
      read.mockResolvedValue(refused());
      const out = await service.read(asked);
      expect(out).not.toHaveProperty('costMicroUsd');
      expect(harness.redis.counters.size).toBe(0);
    });

    it('a link with a login in it is never handed to a vendor and costs nothing', async () => {
      await build([VendorPlatform.YOUTUBE]);
      const url = 'https://u:p@www.youtube.com/watch?v=abcdefghijk';
      read.mockResolvedValue(refused());
      const out = await service.read({ ...asked, url });
      expect(harness.mapped.read).not.toHaveBeenCalled();
      expect(out).not.toHaveProperty('costMicroUsd');
    });
  });
});
