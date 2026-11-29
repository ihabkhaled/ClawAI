import { describe, expect, it } from 'vitest';
import { veoBase, xaiBase } from '../../../video-generation/utilities/video-provider-wire.utility';
import { geminiBase, openAiBase } from '../audio-wire.utility';

// The base-URL trims used a trailing-slash pattern that cost the square of a slash
// run (12 s on 200,000 slashes, measured 2026-11-29). Behaviour is unchanged.

const CONFIG = { apiKey: 'test-key' };

function within500ms(run: () => unknown): void {
  const started = performance.now();
  run();
  expect(performance.now() - started).toBeLessThan(500);
}

describe('audio wire base URLs', () => {
  it('geminiBase drops trailing slashes and the OpenAI-compatible suffix', () => {
    expect(geminiBase({ ...CONFIG, baseUrl: 'https://g.example.test/v1beta/openai//' })).toBe(
      'https://g.example.test/v1beta',
    );
    expect(geminiBase({ ...CONFIG, baseUrl: 'https://g.example.test/v1beta' })).toBe(
      'https://g.example.test/v1beta',
    );
  });

  it('openAiBase drops trailing slashes and falls back to the default when empty', () => {
    expect(openAiBase({ ...CONFIG, baseUrl: 'https://o.example.test/v1///' })).toBe(
      'https://o.example.test/v1',
    );
    expect(openAiBase({ ...CONFIG, baseUrl: '///' })).toBe(openAiBase({ ...CONFIG, baseUrl: '' }));
  });

  it('trim a base URL of 200,000 inner slashes in under 500 ms', () => {
    const hostile = `https://api.example.test${'/'.repeat(200_000)}x`;
    within500ms(() => {
      expect(geminiBase({ ...CONFIG, baseUrl: hostile })).toBe(hostile);
      expect(openAiBase({ ...CONFIG, baseUrl: hostile })).toBe(hostile);
    });
  });
});

describe('video wire base URLs', () => {
  it('veoBase drops trailing slashes and the OpenAI-compatible suffix', () => {
    expect(veoBase({ ...CONFIG, baseUrl: 'https://g.example.test/v1beta/openai/' })).toBe(
      'https://g.example.test/v1beta',
    );
  });

  it('xaiBase drops trailing slashes', () => {
    expect(xaiBase({ ...CONFIG, baseUrl: 'https://x.example.test/v1//' })).toBe(
      'https://x.example.test/v1',
    );
  });

  it('trim a base URL of 200,000 inner slashes in under 500 ms', () => {
    const hostile = `https://api.example.test${'/'.repeat(200_000)}x`;
    within500ms(() => {
      expect(veoBase({ ...CONFIG, baseUrl: hostile })).toBe(hostile);
      expect(xaiBase({ ...CONFIG, baseUrl: hostile })).toBe(hostile);
    });
  });
});
