import { afterEach, describe, expect, it, vi } from 'vitest';

import { MediaTranscriptionClient } from '../media-transcription.client';

vi.mock('../../../../app/config/app.config', () => ({
  AppConfig: {
    get: () => ({
      FILE_SERVICE_URL: 'https://file-service:4006',
      INTER_SERVICE_AUTH_TOKEN: 't'.repeat(32),
    }),
  },
}));

const answer = {
  outcome: 'TRANSCRIBED',
  reason: null,
  segments: [{ startSec: 4, text: 'One small step.' }],
  language: null,
  provider: 'GEMINI',
  model: 'flash-lite',
  durationSeconds: 25,
  costMicroUsd: 258,
  costKnown: true,
};

const request = {
  requestId: 'job-1',
  fileName: 'a.wav',
  mimeType: 'audio/x-wav',
  bytes: Buffer.from('abc'),
  maxSeconds: 600,
  maxCostMicroUsd: 150_000,
};

describe('MediaTranscriptionClient', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('sends the recording with its caps and the patience file-service must answer within', async () => {
    const send = vi.fn(async () => new Response(JSON.stringify(answer), { status: 200 }));
    vi.stubGlobal('fetch', send);

    expect(await new MediaTranscriptionClient().transcribe(request)).toEqual(answer);

    const [url, init] = send.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('https://file-service:4006/api/v1/internal/files/transcribe-media');
    expect(init.redirect).toBe('error');
    expect(init.headers).toMatchObject({
      Authorization: `Service ${'t'.repeat(32)}`,
      'x-caller-timeout-ms': '150000',
    });
    expect(JSON.parse(String(init.body))).toEqual({
      requestId: 'job-1',
      fileName: 'a.wav',
      mimeType: 'audio/x-wav',
      contentBase64: Buffer.from('abc').toString('base64'),
      maxSeconds: 600,
      maxCostMicroUsd: 150_000,
    });
  });

  it.each([
    ['an error status', new Response('{}', { status: 503 })],
    ['an answer it cannot read', new Response(JSON.stringify({ ...answer, costMicroUsd: -1 }))],
  ])('throws on %s, so the caller counts the whole hold', async (_name, response) => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => response),
    );
    await expect(new MediaTranscriptionClient().transcribe(request)).rejects.toThrow();
  });
});
