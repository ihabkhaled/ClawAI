import { VideoFailureCode } from '../../../../common/enums';
import { downloadXaiVideo, startXaiVideo } from '../xai-video.adapter';

const http = vi.hoisted(() => ({ httpGet: vi.fn(), httpPost: vi.fn() }));

vi.mock('@common/utilities', () => http);

const media = vi.hoisted(() => ({ downloadProviderMedia: vi.fn() }));

vi.mock('../../../image-generation/utilities/provider-media-download.utility', () => media);

const config = { baseUrl: 'https://api.x.ai/v1', apiKey: 'x-key' };
const base = {
  model: 'grok-imagine-video-1.5-lite',
  prompt: 'A harbour at dawn',
  durationSeconds: 8,
  aspectRatio: '1:1',
};

const refusal = async (request: Parameters<typeof startXaiVideo>[1]): Promise<string> => {
  try {
    await startXaiVideo(config, request);
  } catch (error: unknown) {
    return (error as { code: string }).code;
  }
  return 'accepted';
};

describe('xAI video start', () => {
  beforeEach(() => vi.clearAllMocks());

  it('sends the chosen height as the resolution on both models', async () => {
    http.httpPost.mockResolvedValue({ request_id: 'r1' });

    await startXaiVideo(config, { ...base, heightPixels: 1080 });
    await startXaiVideo(config, { ...base, model: 'grok-imagine-video-1.5', heightPixels: 480 });

    expect(http.httpPost.mock.calls[0]?.[1]).toMatchObject({
      resolution: '1080p',
      aspect_ratio: '1:1',
    });
    expect(http.httpPost.mock.calls[1]?.[1]).toMatchObject({ resolution: '480p' });
  });

  it('keeps 720p when no height is given', async () => {
    http.httpPost.mockResolvedValue({ request_id: 'r1' });

    await startXaiVideo(config, base);

    expect(http.httpPost.mock.calls[0]?.[1]).toMatchObject({ resolution: '720p', duration: 8 });
  });

  it('sends the reference picture', async () => {
    http.httpPost.mockResolvedValue({ request_id: 'r1' });

    await startXaiVideo(config, {
      ...base,
      sourceImage: { base64: 'QUJD', mimeType: 'image/png' },
    });

    expect(http.httpPost.mock.calls[0]?.[1]).toMatchObject({
      image: { url: 'data:image/png;base64,QUJD' },
    });
  });

  it('refuses lengths outside 1 to 15 seconds without calling the vendor', async () => {
    expect(await refusal({ ...base, durationSeconds: 0 })).toBe(VideoFailureCode.PROVIDER_REJECTED);
    expect(await refusal({ ...base, durationSeconds: 16 })).toBe(
      VideoFailureCode.PROVIDER_REJECTED,
    );
    expect(await refusal({ ...base, durationSeconds: 2.5 })).toBe(
      VideoFailureCode.PROVIDER_REJECTED,
    );
    expect(await refusal({ ...base, durationSeconds: 15 })).toBe('accepted');
    expect(await refusal({ ...base, durationSeconds: 1 })).toBe('accepted');
    expect(http.httpPost).toHaveBeenCalledTimes(2);
  });

  it('refuses a shape or a size the model does not take', async () => {
    http.httpPost.mockResolvedValue({ request_id: 'r1' });

    expect(await refusal({ ...base, aspectRatio: '7:3' })).toBe(VideoFailureCode.PROVIDER_REJECTED);
    expect(await refusal({ ...base, heightPixels: 2160 })).toBe(VideoFailureCode.PROVIDER_REJECTED);
    expect(await refusal({ ...base, model: 'grok-imagine-video', heightPixels: 1080 })).toBe(
      VideoFailureCode.PROVIDER_REJECTED,
    );
    expect(http.httpPost).not.toHaveBeenCalled();
  });

  it('types a vendor content refusal', async () => {
    http.httpPost.mockRejectedValue({
      response: { status: 400, data: { error: 'Blocked by content policy' } },
    });

    expect(await refusal(base)).toBe(VideoFailureCode.CONTENT_REJECTED);
  });
});

describe('xAI video download', () => {
  beforeEach(() => vi.clearAllMocks());

  it('refuses a result link that is not https', async () => {
    await expect(downloadXaiVideo(config, 'http://vidgen.x.ai/a.mp4')).rejects.toMatchObject({
      code: VideoFailureCode.NO_VIDEO_RETURNED,
    });
    expect(media.downloadProviderMedia).not.toHaveBeenCalled();
  });

  it('refuses a private result host', async () => {
    await expect(downloadXaiVideo(config, 'https://169.254.169.254/a.mp4')).rejects.toBeDefined();
    expect(media.downloadProviderMedia).not.toHaveBeenCalled();
  });

  it('downloads from a public https host without allowing private addresses', async () => {
    media.downloadProviderMedia.mockResolvedValue(Buffer.from([1]));

    await downloadXaiVideo(config, 'https://vidgen.x.ai/a.mp4');

    expect(media.downloadProviderMedia.mock.calls[0]?.[1]).toMatchObject({ allowPrivate: false });
  });
});
