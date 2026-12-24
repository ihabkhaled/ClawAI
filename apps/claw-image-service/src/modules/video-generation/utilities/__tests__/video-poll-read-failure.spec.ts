import { vi } from 'vitest';

import { httpGet } from '@common/utilities';

import { pollVeo } from '../../adapters/gemini-veo.adapter';
import { pollOpenrouterVideo } from '../../adapters/openrouter-video.adapter';
import { pollXaiVideo } from '../../adapters/xai-video.adapter';

vi.mock('@common/utilities', async (original) => ({
  ...(await original<Record<string, unknown>>()),
  httpGet: vi.fn(),
}));

const CONFIG = { apiKey: 'k', baseUrl: 'https://vendor.example/v1' };
const failure = (status?: number): Error =>
  Object.assign(new Error('read failed'), status === undefined ? {} : { response: { status } });

describe.each([
  ['Veo', pollVeo],
  ['Grok', pollXaiVideo],
  ['OpenRouter', pollOpenrouterVideo],
])('%s: reading a paid job', (_name, poll) => {
  it.each([undefined, 408, 429, 502])('asks again after a passing failure (%s)', async (status) => {
    vi.mocked(httpGet).mockRejectedValue(failure(status));

    await expect(poll(CONFIG, 'job-1')).resolves.toEqual({ state: 'PENDING' });
  });

  it('ends on a refusal that will not change', async () => {
    vi.mocked(httpGet).mockRejectedValue(failure(404));

    await expect(poll(CONFIG, 'job-1')).rejects.toThrow();
  });
});
