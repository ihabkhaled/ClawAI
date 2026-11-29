import {
  describePublicationSafety,
  evaluatePublicationSafety,
} from '../publication-safety.utility';
import {
  findSensitiveSpans,
  hashSensitiveValue,
  redactSensitive,
} from '../publication-sensitive-spans.utility';

// Owner 2026-11-29: a public bank account in an incident article. Either the author consents to
// publish it, or only that part is hidden and the article is otherwise unchanged. Test values are
// the public documentation examples.
const IBAN = 'GB82WEST12345698765432';
const ACCOUNT = '1000 0000 0000 0008'; // passes Luhn, no card network starts with 1
const CARD = '4111 1111 1111 1111';
const article = `# Bridge appeal\n\nDonate to IBAN ${IBAN} or account ${ACCOUNT}.\n\nSee [a5505c418699ab68].`;

describe('findSensitiveSpans', () => {
  it('finds every value at its place in the article, and says which can be consented to', () => {
    const spans = findSensitiveSpans(article);

    expect(spans.map(({ kind, consentable }) => [kind, consentable])).toEqual([
      ['IBAN', true],
      ['ACCOUNT', true],
    ]);
    for (const span of spans) expect(article.slice(span.start, span.end)).toBe(span.value);
  });

  it('never lets a card number, a national id or a secret be consented to', () => {
    const spans = findSensitiveSpans(
      `Card ${CARD}, SSN 123-45-6789, api_key=${'A'.repeat(20)} here.`,
    );

    expect(spans.map((span) => span.kind).sort()).toEqual(['CARD', 'SECRET', 'SSN']);
    expect(spans.every((span) => !span.consentable)).toBe(true);
  });

  it('reads an account written with other digits', () => {
    expect(findSensitiveSpans('الحساب ١٠٠٠ ٠٠٠٠ ٠٠٠٠ ٠٠٠٨ للتبرع')[0]?.kind).toBe('ACCOUNT');
  });
});

describe('redactSensitive', () => {
  it('hides only the flagged characters, keeping the last four, and the article then passes', () => {
    const redacted = redactSensitive(article, findSensitiveSpans(article));

    expect(redacted).toBe(
      '# Bridge appeal\n\nDonate to IBAN GB••••5432 or account ••••0008.\n\nSee [a5505c418699ab68].',
    );
    expect(evaluatePublicationSafety(redacted)).toEqual({ approved: true, reasons: [] });
  });

  it('removes secrets and addresses completely', () => {
    const text = `Mail person@example.com, api_key=${'A'.repeat(20)}`;

    const redacted = redactSensitive(text, findSensitiveSpans(text));

    expect(redacted).not.toContain('example.com');
    expect(redacted).not.toContain('AAAA');
    expect(evaluatePublicationSafety(redacted).approved).toBe(true);
  });
});

describe('consent', () => {
  const consented = new Set([hashSensitiveValue(IBAN), hashSensitiveValue(ACCOUNT)]);

  it('passes exactly the values consented to, however they are spaced', () => {
    expect(evaluatePublicationSafety(article, [], consented).approved).toBe(true);
    expect(evaluatePublicationSafety('account 1000-0000-0000-0008', [], consented).approved).toBe(
      true,
    );
  });

  it('still blocks any other value and says which findings can be consented to', () => {
    const report = describePublicationSafety(`${article}\n\nCard ${CARD}`, [], consented);

    expect(report.approved).toBe(false);
    expect(report.findings).toEqual([
      expect.objectContaining({ kind: 'CARD', consentable: false }),
    ]);
  });

  it('never honours a consent for a card, even if one is stored', () => {
    expect(
      evaluatePublicationSafety(`Card ${CARD}`, [], new Set([hashSensitiveValue(CARD)])).approved,
    ).toBe(false);
  });
});
