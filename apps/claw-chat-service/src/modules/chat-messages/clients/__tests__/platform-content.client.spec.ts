import { vi } from 'vitest';

import { PlatformContentStatus } from '../../../../common/enums/platform-content-status.enum';
import { PlatformContentClient } from '../platform-content.client';

const readPlatformContent = vi.hoisted(() => vi.fn());
vi.mock('../../../../common/utilities', () => ({ readPlatformContent }));

describe('PlatformContentClient', () => {
  it('asks with a 20 s limit of its own and a shorter one for research-service, and passes Stop on', async () => {
    readPlatformContent.mockResolvedValue({ status: 'unsupported', message: 'no adapter' });
    const signal = new AbortController().signal;

    const outcome = await new PlatformContentClient().read(
      'user-1',
      'https://a.example.test/x',
      signal,
    );

    expect(outcome).toEqual({ status: PlatformContentStatus.UNSUPPORTED, message: 'no adapter' });
    expect(readPlatformContent).toHaveBeenCalledWith(
      {
        userId: 'user-1',
        url: 'https://a.example.test/x',
        timeoutMs: 20_000,
        serviceTimeoutMs: 18_000,
      },
      signal,
    );
  });

  it('answers null when there is no answer or it is not an outcome', async () => {
    readPlatformContent.mockResolvedValueOnce(null).mockResolvedValueOnce({ status: 'weird' });

    const client = new PlatformContentClient();

    expect(await client.read('u', 'https://a.example.test/x')).toBeNull();
    expect(await client.read('u', 'https://a.example.test/x')).toBeNull();
  });
});
