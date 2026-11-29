import { seededRandom } from '../../../../common/utilities/__tests__/linear-text.fixtures';
import {
  IBAN_GROUP_SEPARATORS,
  IBAN_LENGTH_BY_COUNTRY,
} from '../../constants/publication-iban.constants';
import { findIbanRanges } from '../publication-iban.utility';
import { evaluatePublicationSafety } from '../publication-safety.utility';
import { findSensitiveSpans, redactSensitive } from '../publication-sensitive-spans.utility';

// Every country of the length table gets generated IBANs, so one wrong length or one broken letter
// value fails here, not only the 20 countries the examples cover. The check digits are computed
// with BigInt arithmetic of the ISO 13616 text, not with the scan's own remainder loop.
const BODY_ALPHABET = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ';
const LETTER_OFFSET = 55;
const CHECK_DIGIT_PAD = '00';
const MODULUS = 97n;
const CHECK_BASE = 98n;
const GROUP_SIZE = 4;
const SEPARATORS = [...IBAN_GROUP_SEPARATORS];

function digitsOf(text: string): string {
  return [...text]
    .map((character) =>
      /\d/u.test(character) ? character : String((character.codePointAt(0) ?? 0) - LETTER_OFFSET),
    )
    .join('');
}

function checkDigits(country: string, body: string): string {
  const remainder = BigInt(digitsOf(`${body}${country}${CHECK_DIGIT_PAD}`)) % MODULUS;
  return String(CHECK_BASE - remainder).padStart(2, '0');
}

function randomIban(country: string, length: number, random: () => number): string {
  let body = '';
  for (let index = 0; index < length - 4; index += 1) {
    body += BODY_ALPHABET.charAt(Math.floor(random() * BODY_ALPHABET.length));
  }
  return `${country}${checkDigits(country, body)}${body}`;
}

function grouped(compact: string, random: () => number): string {
  let text = '';
  for (let index = 0; index < compact.length; index += GROUP_SIZE) {
    if (index > 0) text += SEPARATORS[Math.floor(random() * SEPARATORS.length)] ?? ' ';
    text += compact.slice(index, index + GROUP_SIZE);
  }
  return text;
}

const COUNTRIES = [...IBAN_LENGTH_BY_COUNTRY];

describe('every country of the length table, generated IBANs', () => {
  it('has the shape the generator assumes', () => {
    expect(COUNTRIES.length).toBeGreaterThanOrEqual(100);
    for (const [country, length] of COUNTRIES) {
      expect(country).toMatch(/^[A-Z]{2}$/u);
      expect(length).toBeGreaterThanOrEqual(15);
      expect(length).toBeLessThanOrEqual(33);
    }
  });

  it('finds each one whole, however its groups are separated, and hides exactly it', () => {
    const random = seededRandom(20261129);
    for (const [country, length] of COUNTRIES) {
      for (let round = 0; round < 12; round += 1) {
        const compact = randomIban(country, length, random);
        const written = grouped(compact, random);
        const text = `Pay to ${written}. Thanks.`;

        const ranges = findIbanRanges(text);
        expect(
          ranges.map(([start, end]) => text.slice(start, end)),
          text,
        ).toEqual([written]);

        const spans = findSensitiveSpans(text);
        expect(
          spans.map((span) => [span.kind, span.value]),
          text,
        ).toEqual([['IBAN', written]]);
        const redacted = redactSensitive(text, spans);
        expect(redacted, text).toBe(`Pay to ${country}••••${compact.slice(-4)}. Thanks.`);
        expect(evaluatePublicationSafety(redacted).approved, redacted).toBe(true);
      }
    }
  });

  it('refuses a wrong check digit, a missing character and a glued extra character', () => {
    const random = seededRandom(7);
    for (const [country, length] of COUNTRIES) {
      const compact = randomIban(country, length, random);
      const wrongCheck = `${country}${String((Number(compact.slice(2, 4)) % 97) + 1).padStart(2, '0')}${compact.slice(4)}`;
      for (const candidate of [wrongCheck, compact.slice(0, -1), compact.toLowerCase()]) {
        const text = `Pay to ${grouped(candidate, random)} now.`;
        expect(findIbanRanges(text).length, text).toBe(0);
      }
      // One character glued to the last group makes it a longer word, not an IBAN.
      const glued = `Pay to ${grouped(compact, random)}7 now.`;
      expect(findIbanRanges(glued).length, glued).toBe(0);
    }
  });
});
