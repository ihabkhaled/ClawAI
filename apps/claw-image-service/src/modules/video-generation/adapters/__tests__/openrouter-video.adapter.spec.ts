import { vi } from 'vitest';

import { VideoFailureCode } from '../../../../common/enums';
import { createOpenrouterVideoClient } from '../openrouter-video.adapter';

const http = vi.hoisted(() => ({ httpGet: vi.fn(), httpPost: vi.fn() }));
vi.mock('@common/utilities', () => http);

const media = vi.hoisted(() => ({ downloadProviderMedia: vi.fn() }));
vi.mock('../../../image-generation/utilities/provider-media-download.utility', () => media);

const config = { baseUrl: 'https://openrouter.ai/api/v1/', apiKey: 'or-key' };
const limits = { startTimeoutMs: 1000, pollTimeoutMs: 2000, downloadTimeoutMs: 3000, maxBytes: 99 };
const client = createOpenrouterVideoClient(limits);
const request = {
  model: 'alibaba/wan-3.0',
  prompt: 'A lighthouse',
  durationSeconds: 10,
  aspectRatio: '16:9',
};
const content = 'https://openrouter.ai/api/v1/videos/abc123/content?index=0';

describe('OpenRouter video client', () => {
  beforeEach(() => vi.clearAllMocks());

  it('starts a job with the bearer key and the bound timeout', async () => {
    http.httpPost.mockResolvedValue({ id: 'abc123', status: 'pending' });

    await expect(client.start(config, request)).resolves.toBe('abc123');

    const [url, body, cfg] = http.httpPost.mock.calls[0] ?? [];
    expect(url).toBe('https://openrouter.ai/api/v1/videos');
    expect(body).toMatchObject({ model: 'alibaba/wan-3.0', duration: 10, aspect_ratio: '16:9' });
    expect(cfg).toEqual({ headers: { Authorization: 'Bearer or-key' }, timeout: 1000 });
  });

  it('sends a source image as the first frame', async () => {
    http.httpPost.mockResolvedValue({ id: 'j' });
    await client.start(config, {
      ...request,
      sourceImage: { base64: 'QUJD', mimeType: 'image/png' },
    });
    const [, body] = http.httpPost.mock.calls[0] ?? [];
    expect(body.frame_images[0].frame_type).toBe('first_frame');
  });

  it('refuses a start without a job id', async () => {
    http.httpPost.mockResolvedValue({});
    await expect(client.start(config, request)).rejects.toMatchObject({
      code: VideoFailureCode.NO_VIDEO_RETURNED,
    });
  });

  it('reports a full in-flight budget as a quota refusal', async () => {
    http.httpPost.mockRejectedValue({
      response: {
        status: 402,
        data: { error: { metadata: { reason: 'in_flight_budget_exhausted' } } },
      },
    });
    await expect(client.start(config, request)).rejects.toMatchObject({
      code: VideoFailureCode.PROVIDER_QUOTA_EXCEEDED,
    });
  });

  it('polls pending, then done with the job content link', async () => {
    http.httpGet.mockResolvedValueOnce({ status: 'in_progress' });
    await expect(client.poll(config, 'abc123')).resolves.toEqual({ state: 'PENDING' });
    http.httpGet.mockResolvedValueOnce({ status: 'completed', unsigned_urls: [content] });
    await expect(client.poll(config, 'abc123')).resolves.toEqual({
      state: 'DONE',
      downloadUrl: content,
    });
  });

  it('fails a completed job whose link points to another host', async () => {
    http.httpGet.mockResolvedValue({
      status: 'completed',
      unsigned_urls: ['https://evil.example/api/v1/videos/abc123/content?index=0'],
    });
    await expect(client.poll(config, 'abc123')).resolves.toMatchObject({
      state: 'FAILED',
      code: VideoFailureCode.NO_VIDEO_RETURNED,
    });
  });

  it('maps failed, cancelled and expired, and a policy block', async () => {
    http.httpGet.mockResolvedValueOnce({ status: 'failed', error: 'blocked by safety filter' });
    await expect(client.poll(config, 'a')).resolves.toMatchObject({
      code: VideoFailureCode.CONTENT_REJECTED,
    });
    http.httpGet.mockResolvedValueOnce({ status: 'expired' });
    await expect(client.poll(config, 'a')).resolves.toMatchObject({
      state: 'FAILED',
      code: VideoFailureCode.PROVIDER_FAILURE,
    });
  });

  it('downloads with the key, the declared host, the size and time limits', async () => {
    media.downloadProviderMedia.mockResolvedValue(Buffer.from('x'));
    await client.download(config, content);
    const [url, options] = media.downloadProviderMedia.mock.calls[0] ?? [];
    expect(url).toBe(content);
    expect(options).toMatchObject({
      allowPrivate: false,
      timeoutMs: 3000,
      maxBytes: 99,
      headers: { Authorization: 'Bearer or-key' },
    });
    expect([...options.allowedHosts]).toEqual(['openrouter.ai']);
  });

  it('never sends the key to a link off the connector host', async () => {
    await expect(
      client.download(config, 'https://evil.example/api/v1/videos/abc123/content'),
    ).rejects.toMatchObject({ code: VideoFailureCode.NO_VIDEO_RETURNED });
    expect(media.downloadProviderMedia).not.toHaveBeenCalled();
  });
});
