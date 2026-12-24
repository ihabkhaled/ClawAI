import { vi } from 'vitest';

const httpPost = vi.fn();

vi.mock('@claw/shared-utilities', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  httpPost: (...args: unknown[]) => httpPost(...args),
  declaredHost: (url: string) => url,
  pinnedAxiosConfig: async () => ({}),
}));

const { transcribeWithGeminiTranscribe } = await import('../gemini-transcribe.adapter');

const answer = {
  status: 'completed',
  steps: [
    {
      type: 'model_output',
      content: [
        {
          type: 'text',
          text: 'Good morning team',
          annotations: [
            {
              type: 'word_info',
              text: 'Good',
              language_code: 'en',
              start_offset: '0.120s',
              end_offset: '0.350s',
            },
            { type: 'word_info', text: 'morning', start_offset: '0.400s', end_offset: '0.800s' },
            { type: 'word_info', text: 'team.', start_offset: '0.900s', end_offset: '1.200s' },
          ],
        },
      ],
    },
  ],
};

describe('transcribeWithGeminiTranscribe', () => {
  beforeEach(() => {
    httpPost.mockReset();
  });

  it('posts a verbatim word-timestamp request to the Interactions route with the key in a header', async () => {
    httpPost.mockResolvedValue(answer);

    await transcribeWithGeminiTranscribe(
      'https://generativelanguage.googleapis.com/v1beta/openai',
      'api-key-1',
      'YmFzZTY0',
      'audio/mpeg',
      'gemini-transcribe-1',
    );

    const [url, body, config] = httpPost.mock.calls[0] as [
      string,
      Record<string, unknown>,
      { headers: Record<string, string> },
    ];
    expect(url).toBe('https://generativelanguage.googleapis.com/v1beta/interactions');
    expect(url).not.toContain('api-key-1');
    expect(config.headers['x-goog-api-key']).toBe('api-key-1');
    expect(body).toEqual({
      model: 'gemini-transcribe-1',
      input: [{ type: 'audio', data: 'YmFzZTY0', mime_type: 'audio/mpeg' }],
      generation_config: {
        transcription_config: {
          mode: { type: 'verbatim', timestamp_granularities: ['word'] },
        },
      },
    });
  });

  it('returns the text, the words in ms, segments built from them and the language', async () => {
    httpPost.mockResolvedValue(answer);

    const result = await transcribeWithGeminiTranscribe(
      'https://generativelanguage.googleapis.com/v1beta',
      'k',
      'YmFzZTY0',
      'audio/mpeg',
      'gemini-transcribe-1',
    );

    expect(result.text).toBe('Good morning team');
    expect(result.words).toEqual([
      { startMs: 120, endMs: 350, text: 'Good' },
      { startMs: 400, endMs: 800, text: 'morning' },
      { startMs: 900, endMs: 1200, text: 'team.' },
    ]);
    expect(result.segments).toEqual([{ startMs: 120, endMs: 1200, text: 'Good morning team.' }]);
    expect(result.language).toBe('en');
    expect(result.usage).toBeUndefined();
  });

  it('returns an empty text, not a throw, when nothing was heard', async () => {
    httpPost.mockResolvedValue({ status: 'completed', steps: [] });

    const result = await transcribeWithGeminiTranscribe(
      'https://generativelanguage.googleapis.com/v1beta',
      'k',
      'YmFzZTY0',
      'audio/mpeg',
      'gemini-transcribe-1',
    );

    expect(result).toEqual({ text: '' });
  });
});
