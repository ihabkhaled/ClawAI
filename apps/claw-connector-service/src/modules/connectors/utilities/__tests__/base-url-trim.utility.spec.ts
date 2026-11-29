import { describe, expect, it } from 'vitest';
import { CHAT_PATH_SUFFIX } from '../../constants/chat-path.constants';
import { chatBaseUrlWithPrefix } from '../chat-path.utility';
import { geminiNativeBaseUrl } from '../model-context-window.utility';

// The base-URL trims used a trailing-slash pattern that cost the square of a slash
// run (12 s on 200,000 slashes, measured 2026-11-29). Behaviour is unchanged.

function within500ms(run: () => unknown): void {
  const started = performance.now();
  run();
  expect(performance.now() - started).toBeLessThan(500);
}

describe('chatBaseUrlWithPrefix', () => {
  it('folds the path prefix into the base URL without doubling the slash', () => {
    expect(chatBaseUrlWithPrefix('https://api.example.test//', `/v1${CHAT_PATH_SUFFIX}`)).toBe(
      'https://api.example.test/v1',
    );
  });

  it('hands the base URL back unchanged when the path has no prefix', () => {
    expect(chatBaseUrlWithPrefix('https://api.example.test/', CHAT_PATH_SUFFIX)).toBe(
      'https://api.example.test/',
    );
  });

  it('trims a base URL of 200,000 inner slashes in under 500 ms', () => {
    const hostile = `https://api.example.test${'/'.repeat(200_000)}x`;
    within500ms(() => {
      expect(chatBaseUrlWithPrefix(hostile, `/v1${CHAT_PATH_SUFFIX}`)).toBe(`${hostile}/v1`);
    });
  });
});

describe('geminiNativeBaseUrl', () => {
  it.each([
    [
      'https://generativelanguage.googleapis.com/v1beta/openai',
      'https://generativelanguage.googleapis.com/v1beta',
    ],
    [
      'https://generativelanguage.googleapis.com/v1beta/openai///',
      'https://generativelanguage.googleapis.com/v1beta',
    ],
    [
      'https://generativelanguage.googleapis.com/v1beta',
      'https://generativelanguage.googleapis.com/v1beta',
    ],
    ['', ''],
  ])('%j gives %j', (input, expected) => {
    expect(geminiNativeBaseUrl(input)).toBe(expected);
  });

  it('trims a base URL of 200,000 inner slashes in under 500 ms', () => {
    const hostile = `https://api.example.test${'/'.repeat(200_000)}x`;
    within500ms(() => expect(geminiNativeBaseUrl(hostile)).toBe(hostile));
  });
});
