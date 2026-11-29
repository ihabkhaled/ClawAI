import { trimTrailingCharacters } from '../trailing-characters.utility';
import { allTexts, elapsedMs } from './text-samples.helper';

describe('trimTrailingCharacters', () => {
  it('removes only the trailing run', () => {
    expect(trimTrailingCharacters('https://gitlab.example.com///', '/')).toBe(
      'https://gitlab.example.com',
    );
    expect(trimTrailingCharacters('https://gitlab.example.com/api/v4/', '/')).toBe(
      'https://gitlab.example.com/api/v4',
    );
    expect(trimTrailingCharacters('///', '/')).toBe('');
    expect(trimTrailingCharacters('', '/')).toBe('');
  });

  it('answers as /\\/+$/ on every text of up to 8 characters', () => {
    const texts = allTexts(['/', '\\', 'a', ' '], 8);
    expect(texts.length).toBeGreaterThan(87_000);
    expect(
      texts.filter((text) => trimTrailingCharacters(text, '/') !== text.replace(/\/+$/, '')),
    ).toEqual([]);
  });

  // The former /\/+$/ took 13 seconds on this input (measured 2026-11-29).
  it('trims 200,000 characters of "/" that end in a letter in under 500 ms', () => {
    const input = `${'/'.repeat(199_999)}x`;
    expect(elapsedMs((text) => trimTrailingCharacters(text, '/'), input)).toBeLessThan(500);
    expect(trimTrailingCharacters(input, '/')).toBe(input);
  });
});
