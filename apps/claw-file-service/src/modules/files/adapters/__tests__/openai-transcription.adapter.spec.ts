import { vi } from 'vitest';

const httpPost = vi.fn();

vi.mock('@claw/shared-utilities', () => ({
  httpPost: (...args: unknown[]) => httpPost(...args),
  declaredHost: (url: string) => url,
  // The pin itself runs for real in `transcription-pinned.spec.ts`.
  pinnedAxiosConfig: async () => ({}),
}));

const { transcribeWithOpenAi } = await import('../openai-transcription.adapter');

// Multimodal batch 4 — whisper reports no tokens. `verbose_json` reports the
// clip's `duration`, which is the measured unit PAYG finalizes on.
describe('transcribeWithOpenAi', () => {
  beforeEach(() => {
    httpPost.mockReset();
  });

  it('asks for verbose_json and returns the measured duration', async () => {
    httpPost.mockResolvedValue({ text: ' hello ', duration: 12.5 });

    const result = await transcribeWithOpenAi(
      'https://api.openai.com/v1',
      'sk-test',
      'YmFzZTY0',
      'audio/webm',
      'whisper-1',
    );

    expect(result).toEqual({ text: 'hello', durationSeconds: 12.5 });
    const [url, form] = httpPost.mock.calls[0] as [string, FormData, unknown, unknown];
    expect(url).toBe('https://api.openai.com/v1/audio/transcriptions');
    expect(form.get('response_format')).toBe('verbose_json');
    expect(form.get('model')).toBe('whisper-1');
  });

  it('leaves the duration undefined when the provider omits it', async () => {
    httpPost.mockResolvedValue({ text: 'hi' });

    const result = await transcribeWithOpenAi(
      'https://api.openai.com/v1',
      'k',
      'YmFzZTY0',
      'audio/webm',
      'whisper-1',
    );

    expect(result).toEqual({ text: 'hi', durationSeconds: undefined });
  });

  it('asks gpt-4o-mini-transcribe for json (verbose_json is rejected) and returns no duration', async () => {
    httpPost.mockResolvedValue({ text: ' plain words ' });

    const result = await transcribeWithOpenAi(
      'https://api.openai.com/v1',
      'k',
      'YmFzZTY0',
      'audio/mpeg',
      'gpt-4o-mini-transcribe',
    );

    expect(result).toEqual({ text: 'plain words', durationSeconds: undefined });
    const [, form] = httpPost.mock.calls[0] as [string, FormData, unknown, unknown];
    expect(form.get('response_format')).toBe('json');
    expect(form.get('model')).toBe('gpt-4o-mini-transcribe');
  });

  it('turns whisper-1 segments into whole-ms lines', async () => {
    httpPost.mockResolvedValue({
      text: 'a b',
      duration: 3,
      segments: [{ start: 0, end: 1.5, text: ' a ' }],
    });

    const result = await transcribeWithOpenAi(
      'https://api.openai.com/v1',
      'k',
      'YmFzZTY0',
      'audio/webm',
      'whisper-1',
    );

    expect(result.segments).toEqual([{ startMs: 0, endMs: 1500, text: 'a' }]);
  });

  it('adds nothing to the form when no hints are given', async () => {
    httpPost.mockResolvedValue({ text: 'hi' });

    await transcribeWithOpenAi('https://api.openai.com/v1', 'k', 'YmFzZTY0', 'audio/wav', 'm');

    const [, form] = httpPost.mock.calls[0] as [string, FormData, unknown, unknown];
    expect(form.has('language')).toBe(false);
    expect(form.has('prompt')).toBe(false);
  });

  it('sends the language and the prompt it was given', async () => {
    httpPost.mockResolvedValue({ text: 'hi' });

    await transcribeWithOpenAi(
      'https://api.openai.com/v1',
      'k',
      'YmFzZTY0',
      'audio/wav',
      'gpt-4o-mini-transcribe',
      undefined,
      5_000,
      { language: 'ar', prompt: 'A Fortnite live' },
    );

    const [, form] = httpPost.mock.calls[0] as [string, FormData, unknown, unknown];
    expect(form.get('language')).toBe('ar');
    expect(form.get('prompt')).toBe('A Fortnite live');
  });

  it('sends only the hint that is present, never an empty one', async () => {
    httpPost.mockResolvedValue({ text: 'hi' });

    await transcribeWithOpenAi(
      'https://api.openai.com/v1',
      'k',
      'YmFzZTY0',
      'audio/wav',
      'm',
      undefined,
      5_000,
      { language: '', prompt: 'only a prompt' },
    );

    const [, form] = httpPost.mock.calls[0] as [string, FormData, unknown, unknown];
    expect(form.has('language')).toBe(false);
    expect(form.get('prompt')).toBe('only a prompt');
  });
});
