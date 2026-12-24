import { vi } from 'vitest';

import { geminiVeoClient } from '../../constants/video-provider-clients.constants';
import {
  mp4DurationSeconds,
  omniDurationField,
  omniResolution,
} from '../../utilities/video-provider-wire.utility';

const http = vi.hoisted(() => ({ httpGet: vi.fn(), httpPost: vi.fn() }));

vi.mock('@common/utilities', () => http);

const gemini = {
  baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai',
  apiKey: 'g-key',
};
const request = {
  model: 'models/gemini-omni-1.2-flash',
  prompt: 'A lighthouse at dusk',
  durationSeconds: 6,
  aspectRatio: '9:16',
};

function box(type: string, body: Buffer): Buffer {
  const head = Buffer.alloc(8);
  head.writeUInt32BE(body.length + 8, 0);
  head.write(type, 4, 'latin1');
  return Buffer.concat([head, body]);
}

function mp4(timescale: number, units: number, version = 0): Buffer {
  const body = Buffer.alloc(version === 1 ? 32 : 20);
  body.writeUInt8(version, 0);
  if (version === 1) {
    body.writeUInt32BE(timescale, 20);
    body.writeBigUInt64BE(BigInt(units), 24);
  } else {
    body.writeUInt32BE(timescale, 12);
    body.writeUInt32BE(units, 16);
  }
  return Buffer.concat([box('ftyp', Buffer.alloc(8)), box('moov', box('mvhd', body))]);
}

function reply(bytes: Buffer): { steps: unknown[] } {
  return {
    steps: [
      {
        type: 'model_output',
        content: [{ type: 'video', mime_type: 'video/mp4', data: bytes.toString('base64') }],
      },
    ],
  };
}

describe('Gemini Omni 1.2 wire', () => {
  beforeEach(() => vi.clearAllMocks());

  it('sends the asked length and size in response_format, not in the prompt', async () => {
    http.httpPost.mockResolvedValue(reply(mp4(1000, 6000)));

    await geminiVeoClient.start(gemini, { ...request, heightPixels: 1080 });

    const body = http.httpPost.mock.calls[0]?.[1];
    expect(body).toEqual({
      model: 'gemini-omni-1.2-flash',
      input: 'A lighthouse at dusk',
      response_format: {
        type: 'video',
        aspect_ratio: '9:16',
        resolution: '1080p',
        duration: '6s',
      },
      background: true,
    });
  });

  it('keeps 720p when no height is given', async () => {
    http.httpPost.mockResolvedValue(reply(mp4(1000, 6000)));

    await geminiVeoClient.start(gemini, request);

    const body = http.httpPost.mock.calls[0]?.[1] as { response_format: { resolution: string } };
    expect(body.response_format.resolution).toBe('720p');
  });

  it('returns the measured length of the clip when polled', async () => {
    http.httpPost.mockResolvedValue(reply(mp4(1000, 9960)));

    const operation = await geminiVeoClient.start(gemini, request);

    expect(await geminiVeoClient.poll(gemini, operation)).toEqual({
      state: 'DONE',
      downloadUrl: operation,
      durationSeconds: 10,
    });
  });

  it('polls without a length when the header cannot be read', async () => {
    http.httpPost.mockResolvedValue(reply(Buffer.from('not an mp4')));

    const operation = await geminiVeoClient.start(gemini, request);

    expect(await geminiVeoClient.poll(gemini, operation)).toEqual({
      state: 'DONE',
      downloadUrl: operation,
    });
  });

  it('puts one picture first, then the text, with no task', async () => {
    http.httpPost.mockResolvedValue(reply(mp4(1000, 6000)));

    await geminiVeoClient.start(gemini, {
      ...request,
      sourceImage: { base64: 'SU1H', mimeType: 'image/png' },
    });

    const body = http.httpPost.mock.calls[0]?.[1] as {
      input: Array<{ type: string }>;
      generation_config?: unknown;
    };
    expect(body.input.map((part) => part.type)).toEqual(['image', 'text']);
    expect(body.generation_config).toBeUndefined();
  });

  it('sends several references as reference_to_video, never as a first and last frame', async () => {
    http.httpPost.mockResolvedValue(reply(mp4(1000, 6000)));

    await geminiVeoClient.start(gemini, {
      ...request,
      referenceImages: [
        { base64: 'QQ==', mimeType: 'image/png' },
        { base64: 'Qg==', mimeType: 'image/jpeg' },
      ],
    });

    const body = http.httpPost.mock.calls[0]?.[1] as {
      input: Array<{ type: string; mime_type?: string }>;
      generation_config: unknown;
    };
    expect(body.input.map((part) => part.type)).toEqual(['image', 'image', 'text']);
    expect(body.generation_config).toEqual({ video_config: { task: 'reference_to_video' } });
  });

  it('refuses more than six pictures before any call', async () => {
    const image = { base64: 'QQ==', mimeType: 'image/png' };

    await expect(
      geminiVeoClient.start(gemini, { ...request, referenceImages: Array(7).fill(image) }),
    ).rejects.toBeDefined();
    expect(http.httpPost).not.toHaveBeenCalled();
  });

  it('refuses a length outside 3 to 15 seconds before any call', async () => {
    await expect(
      geminiVeoClient.start(gemini, { ...request, durationSeconds: 2 }),
    ).rejects.toBeDefined();
    await expect(
      geminiVeoClient.start(gemini, { ...request, durationSeconds: 16 }),
    ).rejects.toBeDefined();
    expect(http.httpPost).not.toHaveBeenCalled();
  });
});

describe('Gemini Omni background job', () => {
  beforeEach(() => vi.clearAllMocks());

  const running = { id: 'v1_abc', status: 'in_progress' };

  it('returns a job id that names the Google job, before the film exists', async () => {
    http.httpPost.mockResolvedValue(running);

    expect(await geminiVeoClient.start(gemini, request)).toBe('omni-job:v1_abc');
  });

  it('reads that job by id alone and hands over the finished clip', async () => {
    http.httpGet.mockResolvedValueOnce(running);
    expect(await geminiVeoClient.poll(gemini, 'omni-job:v1_abc')).toEqual({ state: 'PENDING' });

    http.httpGet.mockResolvedValueOnce({ ...reply(mp4(1000, 6000)), status: 'completed' });
    const done = await geminiVeoClient.poll(gemini, 'omni-job:v1_abc');

    expect(http.httpGet.mock.calls[0]?.[0]).toBe(
      'https://generativelanguage.googleapis.com/v1beta/interactions/v1_abc',
    );
    expect(done).toMatchObject({ state: 'DONE', durationSeconds: 6 });
    expect(http.httpPost).not.toHaveBeenCalled();
    if (done.state === 'DONE') {
      const bytes = await geminiVeoClient.download(gemini, done.downloadUrl);
      expect(bytes.equals(mp4(1000, 6000))).toBe(true);
    }
  });

  it('asks the blocking way when background is refused with 400', async () => {
    http.httpPost
      .mockRejectedValueOnce({ response: { status: 400 } })
      .mockResolvedValueOnce(reply(mp4(1000, 6000)));

    expect(await geminiVeoClient.start(gemini, request)).toMatch(/^omni:/u);
    expect(http.httpPost.mock.calls[1]?.[1]).not.toHaveProperty('background');
  });

  it('never asks twice after a failure that may have been billed', async () => {
    http.httpPost.mockRejectedValue({ response: { status: 503 } });

    await expect(geminiVeoClient.start(gemini, request)).rejects.toBeDefined();
    expect(http.httpPost).toHaveBeenCalledTimes(1);
  });

  it.each([
    [{ response: { status: 404 } }, 'FAILED'],
    [{ response: { status: 429 } }, 'PENDING'],
    [{ response: { status: 503 } }, 'PENDING'],
    [{ code: 'ECONNRESET' }, 'PENDING'],
  ])('after %j the job is %s', async (error, state) => {
    http.httpGet.mockRejectedValue(error);

    expect(await geminiVeoClient.poll(gemini, 'omni-job:v1_abc')).toMatchObject({ state });
  });

  it('fails a job Google ended without a film', async () => {
    http.httpGet.mockResolvedValue({ status: 'failed' });

    expect(await geminiVeoClient.poll(gemini, 'omni-job:v1_abc')).toMatchObject({
      state: 'FAILED',
    });
  });
});

describe('Omni wire helpers', () => {
  it('writes whole seconds', () => {
    expect(omniDurationField(3)).toBe('3s');
    expect(omniDurationField(15)).toBe('15s');
  });

  it('maps a height to the vendor size name', () => {
    expect(omniResolution(360)).toBe('360p');
    expect(omniResolution(480)).toBe('720p');
    expect(omniResolution(720)).toBe('720p');
    expect(omniResolution(1080)).toBe('1080p');
    expect(omniResolution(2160)).toBe('4k');
  });

  it('reads the length from a version 0 and a version 1 header', () => {
    expect(mp4DurationSeconds(mp4(600, 3000))).toBe(5);
    expect(mp4DurationSeconds(mp4(1000, 12000, 1))).toBe(12);
  });

  it('gives nothing for a fragmented, truncated or foreign file', () => {
    expect(mp4DurationSeconds(mp4(1000, 0))).toBeUndefined();
    expect(mp4DurationSeconds(mp4(1000, 5000).subarray(0, 30))).toBeUndefined();
    expect(mp4DurationSeconds(Buffer.alloc(0))).toBeUndefined();
  });
});
