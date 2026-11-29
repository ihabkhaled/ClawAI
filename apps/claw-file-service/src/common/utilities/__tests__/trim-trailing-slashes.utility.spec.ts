import { trimTrailingSlashes } from '../trim-trailing-slashes.utility';
import { trailingPartNumber } from '../ooxml-parser.utility';
import {
  normalizeBaseUrl,
  toGeminiNativeBaseUrl,
} from '../../../modules/files/utilities/transcription-format.utility';

function rng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(state, 1_664_525) + 1_013_904_223) >>> 0;
    return state / 4_294_967_296;
  };
}

function sample(random: () => number, pieces: readonly string[], max: number): string {
  const length = Math.floor(random() * (max + 1));
  return Array.from({ length }, () => pieces[Math.floor(random() * pieces.length)] ?? '').join('');
}

/** What trailingPartNumber replaced in ooxml-parser.utility.ts (until 2026-11-29). */
function oldTrailingNumber(entryName: string): number {
  const digits = /(\d+)\.xml$/.exec(entryName)?.[1];
  return digits === undefined ? 0 : Number.parseInt(digits, 10);
}

describe('trimTrailingSlashes', () => {
  it('equals both old trailing-slash regexes on 20,000 strings', () => {
    const random = rng(108);
    for (let index = 0; index < 20_000; index += 1) {
      const text = sample(random, ['/', '//', 'a', ':', '.', 'é', ' ', '\\'], 12);
      expect(trimTrailingSlashes(text)).toBe(text.replace(/\/+$/, ''));
      expect(trimTrailingSlashes(text)).toBe(text.replace(/\/+$/u, ''));
    }
  });

  it('keeps the base URL helpers as they were', () => {
    expect(normalizeBaseUrl('https://api.example.test/v1///')).toBe('https://api.example.test/v1');
    expect(toGeminiNativeBaseUrl('https://g.example.test/v1beta/openai/')).toBe(
      'https://g.example.test/v1beta',
    );
  });

  it('stays linear on 200,000 slashes between two letters', () => {
    const hostile = `a${'/'.repeat(200_000)}b`;
    const started = performance.now();
    expect(trimTrailingSlashes(hostile)).toBe(hostile);
    expect(normalizeBaseUrl(hostile)).toBe(hostile);
    expect(performance.now() - started).toBeLessThan(500);
  });
});

describe('trailingPartNumber', () => {
  it('equals the old /(\\d+)\\.xml$/ read on 20,000 part names', () => {
    const random = rng(285);
    const pieces = ['0', '1', '7', '9', '.xml', 'xml', '.', 'x', 'sheet', 'slide', '/', '.XML'];
    for (let index = 0; index < 20_000; index += 1) {
      const name = sample(random, pieces, 8);
      expect({ name, value: trailingPartNumber(name) }).toEqual({
        name,
        value: oldTrailingNumber(name),
      });
    }
  });

  it('orders the parts a deck and a workbook really have', () => {
    expect(trailingPartNumber('ppt/slides/slide12.xml')).toBe(12);
    expect(trailingPartNumber('xl/worksheets/sheet2.xml')).toBe(2);
    expect(trailingPartNumber('xl/workbook.xml')).toBe(0);
  });

  it('stays linear on 200,000 digits that do not end in .xml', () => {
    const started = performance.now();
    expect(trailingPartNumber(`${'0'.repeat(200_000)}x`)).toBe(0);
    expect(performance.now() - started).toBeLessThan(500);
  });
});
