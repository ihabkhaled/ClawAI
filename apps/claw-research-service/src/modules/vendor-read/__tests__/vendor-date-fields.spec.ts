import { PlatformReadMode, VendorPlatform } from '../enums/platform-read-kind.enum';
import { harnessOf } from './support/vendor-services.support';

describe('post dates of the Serpent profile rows', () => {
  it('reads an Instagram post date from `timestamp`', async () => {
    const h = await harnessOf(['serpent-instagram-profile'], [VendorPlatform.INSTAGRAM]);
    const [entry] = await h.service.rowsFor(VendorPlatform.INSTAGRAM, PlatformReadMode.SEARCH);
    const outcome = await h.service.call(entry!, 'job', 'instagram');
    expect(outcome.result?.items[0]?.publishedAt).toBe('2026-12-05T00:00:00Z');
  });

  it('treats an X post with no date as a post with no date, never a failure', async () => {
    const h = await harnessOf(['serpent-x-profile'], [VendorPlatform.X]);
    const [entry] = await h.service.rowsFor(VendorPlatform.X, PlatformReadMode.SEARCH);
    const outcome = await h.service.call(entry!, 'job', 'nasa');
    expect(outcome.skipped).toBeNull();
    expect(outcome.result?.items.map((i) => i.publishedAt)).toEqual([
      '2026-12-05T00:00:00Z',
      undefined,
    ]);
    expect(outcome.result?.items[1]?.text).toBe('An older post');
  });
});
