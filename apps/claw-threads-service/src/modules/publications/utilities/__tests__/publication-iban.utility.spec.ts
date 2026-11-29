import { elapsedMs } from '../../../../common/utilities/__tests__/linear-text.fixtures';
import { findIbanRanges, isValidIban } from '../publication-iban.utility';
import {
  describePublicationSafety,
  evaluatePublicationSafety,
} from '../publication-safety.utility';
import { safetyResolutionOptions } from '../publication-safety-options.utility';
import {
  findSensitiveSpans,
  hashSensitiveValue,
  redactSensitive,
} from '../publication-sensitive-spans.utility';

// ADR-236 addendum (2026-11-29): IBANs written in groups were not detected, only unbroken ones.
// Values are the public documentation examples of each country's IBAN format.
const GROUPED = [
  'EG38 0019 0005 0000 0000 2631 8000 2',
  'DE89 3704 0044 0532 0130 00',
  'GB29-NWBK-6016-1331-9268-19',
  'FR14 2004 1010 0505 0001 3M02 606',
  'SA03 8000 0000 6080 1016 7519',
  'AE07 0331 2345 6789 0123 456',
  'IR06 2960 0000 0010 0324 2000 01',
  'MA64 0115 1900 0001 2050 0053 4921',
  'NL91 ABNA 0417 1643 00',
  'NO93 8601 1117 947',
  'BE68 5390 0754 7034',
  'CH93 0076 2011 6238 5295 7',
  'IT60 X054 2811 1010 0000 0123 456',
  'PL61 1090 1014 0000 0712 1981 2874',
  'QA58 DOHB 0000 1234 5678 90AB CDEF G',
  'MT84 MALT 0110 0001 2345 MTLC AST0 01S',
  'LC55 HEMM 0001 0001 0012 0012 0002 3015',
  'RU02 0445 2560 0407 0281 0412 3456 7890 1',
  'BR18 0036 0305 0000 1000 9795 493C 1',
  'TR33 0006 1005 1978 6457 8413 26',
];
const compact = (value: string): string => value.replaceAll(/[\s-]/gu, '');
const ibansIn = (text: string): string[] =>
  findIbanRanges(text).map(([start, end]) => text.slice(start, end));

describe('isValidIban', () => {
  it('accepts each country example and refuses one changed digit, length or country', () => {
    for (const value of GROUPED) {
      expect(isValidIban(compact(value)), value).toBe(true);
      const altered = compact(value).replace(/\d(?=\D*$)/u, (digit) =>
        String((Number(digit) + 1) % 10),
      );
      expect(isValidIban(altered), altered).toBe(false);
    }
    expect(isValidIban('DE8937040044053201300')).toBe(false);
    expect(isValidIban('XX89370400440532013000')).toBe(false);
    expect(isValidIban('DE00370400440532013000')).toBe(false);
  });
});

describe('findIbanRanges reads grouped IBANs', () => {
  it.each(GROUPED)('finds %s whole, separators included', (value) => {
    expect(ibansIn(`Donations: ${value}. Thank you.`)).toEqual([value]);
  });

  it('reads no-break spaces, and Chinese and Arabic text touching the number', () => {
    const noBreak = 'DE89\u00A03704\u00A00044\u00A00532\u00A00130\u00A000';
    expect(ibansIn(`IBAN ${noBreak}`)).toEqual([noBreak]);
    expect(ibansIn('账号DE89 3704 0044 0532 0130 00。')).toEqual(['DE89 3704 0044 0532 0130 00']);
    expect(ibansIn('الحساب EG38 0019 0005 0000 0000 2631 8000 2 للتبرع')).toEqual([
      'EG38 0019 0005 0000 0000 2631 8000 2',
    ]);
  });

  it('keeps unbroken IBANs as before and prefers the whole grouped number', () => {
    expect(ibansIn('IBAN GB82WEST12345698765432 listed')).toEqual(['GB82WEST12345698765432']);
    expect(ibansIn('to DE8937040044053201 3000 now')).toEqual(['DE8937040044053201 3000']);
  });

  it.each([
    ['a phone number', 'Call +44 20 7946 0958 or +20 10 1234 5678 or (555) 123-4567.'],
    ['an invoice number', 'Invoice INV-2024-0001-2345 and order AB12 3456 7890 1234 56.'],
    ['dates', 'From 2024-11-29 to 29.11.2024, on 2024 11 29 at 10 30.'],
    ['card-like runs', 'Card 4111 1111 1111 1111 and 1000 0000 0000 0008.'],
    ['a wrong check digit', 'DE88 3704 0044 0532 0130 00'],
    ['one digit too many', 'DE89 3704 0044 0532 0130 001'],
    ['one digit too few', 'DE89 3704 0044 0532 0130 0'],
    ['two separators in a row', 'DE89  3704 0044 0532 0130 00'],
    ['a lower-case country', 'de89 3704 0044 0532 0130 00'],
    ['a letter glued in front', 'xDE89 3704 0044 0532 0130 00'],
    ['a code that is no country', 'ZZ89 3704 0044 0532 0130 00'],
  ])('does not take %s for an IBAN', (_name, text) => {
    expect(ibansIn(text)).toEqual([]);
  });

  it('reads 200,000 characters of IBAN-like noise within the budget', () => {
    for (const text of [
      'DE89 '.repeat(40_000),
      `GB29 ${'1234 '.repeat(40_000)}`,
      'AB12'.repeat(50_000),
      'DE89 3704 0044 0532 0130 001 '.repeat(7_000),
    ]) {
      expect(elapsedMs(() => findIbanRanges(text))).toBeLessThan(500);
    }
  });
});

describe('the safety scan, redaction and consent on grouped IBANs', () => {
  const article =
    '# Relief fund\n\nDonate to EG38 0019 0005 0000 0000 2631 8000 2 (Banque Misr) or GB29-NWBK-6016-1331-9268-19.\n\nSee [a5505c418699ab68].';

  it('blocks the article and names one consentable IBAN, not its digit groups as a card', () => {
    const report = describePublicationSafety(article);

    expect(report.approved).toBe(false);
    expect(report.findings).toEqual([
      expect.objectContaining({
        kind: 'IBAN',
        consentable: true,
        excerpt: expect.stringContaining('EG38 0019 0005 0000 0000 2631 8000 2'),
      }),
    ]);
  });

  it('finds each grouped IBAN as one span holding exactly the written number', () => {
    const spans = findSensitiveSpans(article);

    expect(spans.map(({ kind, value }) => [kind, value])).toEqual([
      ['IBAN', 'EG38 0019 0005 0000 0000 2631 8000 2'],
      ['IBAN', 'GB29-NWBK-6016-1331-9268-19'],
    ]);
    for (const span of spans) expect(article.slice(span.start, span.end)).toBe(span.value);
  });

  it('redaction replaces the whole grouped IBAN and nothing else, and the article then passes', () => {
    const redacted = redactSensitive(article, findSensitiveSpans(article));

    expect(redacted).toBe(
      '# Relief fund\n\nDonate to EG••••0002 (Banque Misr) or GB••••6819.\n\nSee [a5505c418699ab68].',
    );
    expect(evaluatePublicationSafety(redacted)).toEqual({ approved: true, reasons: [] });
  });

  it('a consent covers the number however it is grouped, and only that number', () => {
    const egypt = hashSensitiveValue('EG380019000500000000263180002');
    const britain = hashSensitiveValue('gb29 nwbk 6016 1331 9268 19');

    expect(hashSensitiveValue('EG38 0019 0005 0000 0000 2631 8000 2')).toBe(egypt);
    expect(evaluatePublicationSafety(article, [], new Set([egypt, britain])).approved).toBe(true);
    expect(evaluatePublicationSafety(article, [], new Set([egypt]))).toEqual({
      approved: false,
      reasons: ['POSSIBLE_PII'],
    });
    expect(safetyResolutionOptions(article, [], new Set())).toEqual({
      canRedact: true,
      canConsent: true,
    });
  });

  it('still flags a real card number written after a grouped IBAN', () => {
    const text = 'Pay DE89 3704 0044 0532 0130 00 or card 4111 1111 1111 1111.';

    expect(findSensitiveSpans(text).map(({ kind, value }) => [kind, value])).toEqual([
      ['IBAN', 'DE89 3704 0044 0532 0130 00'],
      ['CARD', '4111 1111 1111 1111'],
    ]);
    expect(safetyResolutionOptions(text, [], new Set()).canConsent).toBe(false);
  });

  it('scans a 100,000-character hostile article within the budget', () => {
    const hostile = `# T\n\n${'DE89 3704 0044 0532 0130 001 '.repeat(3_500)}`;
    expect(elapsedMs(() => describePublicationSafety(hostile))).toBeLessThan(500);
    expect(elapsedMs(() => findSensitiveSpans(hostile))).toBeLessThan(500);
  });
});
