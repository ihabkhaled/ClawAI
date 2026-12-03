import { describe, expect, it } from 'vitest';

import { findPrivateKeySpans, PRIVATE_KEY_HEADER_PATTERN } from '..';

// Armor lines and key material are put together at run time: no key-shaped literal in the source.
const DASHES = '-'.repeat(5);
const armor = (edge: 'BEGIN' | 'END', label = ''): string =>
  `${DASHES}${edge} ${label}PRIVATE KEY${label === 'PGP ' ? ' BLOCK' : ''}${DASHES}`;
const BEGIN = armor('BEGIN');
const END = armor('END');
const line64 = 'Qx7+'.repeat(16);
const line40 = 'aB3/'.repeat(10);
const shortTail = 'Zm9v1w==';
const body = [line64, line64, shortTail];
const block = (label = '', eol = '\n', lines = body): string =>
  [armor('BEGIN', label), ...lines, armor('END', label)].join(eol);
const LABELS = ['', 'RSA ', 'EC ', 'DSA ', 'OPENSSH ', 'ENCRYPTED ', 'PGP '];

const BEFORE = 'Here is the deploy key we use:\n';
const AFTER = '\nPlease rotate it on Monday. Thanks.';

/** What is left when every span is cut out. */
function withoutKeys(text: string): string {
  return findPrivateKeySpans(text)
    .reverse()
    .reduce((rest, { start, end }) => `${rest.slice(0, start)}*${rest.slice(end)}`, text);
}

describe('the header pattern', () => {
  it.each(LABELS)('matches a "%sPRIVATE KEY" header, in any case', (label) => {
    expect(PRIVATE_KEY_HEADER_PATTERN.test(armor('BEGIN', label))).toBe(true);
    expect(PRIVATE_KEY_HEADER_PATTERN.test(armor('BEGIN', label).toLowerCase())).toBe(true);
  });

  it.each([
    `${DASHES}BEGIN PUBLIC KEY${DASHES}`,
    `${DASHES}BEGIN CERTIFICATE${DASHES}`,
    'a private key is a secret',
    armor('END'),
  ])('does not match: %s', (text) => {
    expect(PRIVATE_KEY_HEADER_PATTERN.test(text)).toBe(false);
  });
});

describe('private key spans', () => {
  it.each(LABELS)('covers a whole "%sPRIVATE KEY" block and nothing else', (label) => {
    expect(withoutKeys(`${BEFORE}${block(label)}${AFTER}`)).toBe(`${BEFORE}*${AFTER}`);
  });

  it.each([
    ['CRLF lines', block('', '\r\n')],
    ['indented lines', block('', '\n    ')],
    ['quoted lines', block('', '\n> ')],
    ['one line with spaces', block('', ' ')],
    ['40-character lines', block('', '\n', [line40, line40])],
    [
      'encryption headers',
      block('RSA ', '\n', ['Proc-Type: 4,ENCRYPTED', 'DEK-Info: AES-128-CBC,00FF', '', ...body]),
    ],
    ['no END line', [BEGIN, line64, line40, shortTail].join('\n')],
  ])('covers a block with %s', (_name, key) => {
    expect(withoutKeys(`${BEFORE}${key}${AFTER}`)).toBe(`${BEFORE}*${AFTER}`);
  });

  it('covers a block written with escaped newlines inside a JSON string', () => {
    expect(withoutKeys(`{"key":"${block('', '\\n')}\\n"}`)).toBe('{"key":"*\\n"}');
  });

  it('covers only the header when armor lines are merely named in prose', () => {
    expect(withoutKeys(`Starts with ${BEGIN} and ends with ${END}.`)).toBe(
      `Starts with * and ends with ${END}.`,
    );
  });

  it('keeps the text between a truncated block and a full one', () => {
    const between = '\nand the second one:\n';
    expect(withoutKeys(`${BEGIN}\n${line64}${between}${block('RSA ')}`)).toBe(`*${between}*`);
  });

  it('finds nothing in ordinary text', () => {
    expect(findPrivateKeySpans(`Rotate the private key. ${line64}`)).toEqual([]);
  });

  const fill = (unit: string): string =>
    unit.repeat(Math.ceil(250_000 / unit.length)).slice(0, 250_000);

  it.each([
    ['headers with no end', fill(`${BEGIN}\n`)],
    ['headers then one end', `${fill(`${BEGIN} `)}${END}`],
    ['end lines only', fill(`${END}\n`)],
    ['one header and a huge body', `${BEGIN}\n${fill(`${line64}\n`)}`],
    ['one header and endless separators', `${BEGIN}${fill(' \n>')}x`],
    ['one header and endless escapes', `${BEGIN}${fill('\\n')}x`],
    ['one header and one huge run', `${BEGIN}\n${fill('A')}.`],
    ['one pair around spaced words', `${BEGIN}${fill('word ')}${END}`],
    ['broken headers', fill(`${DASHES}BEGIN RSA `)],
    ['headers with a long label', fill(`${DASHES}BEGIN ${'AB '.repeat(3)}`)],
    ['dashes', fill('-')],
  ])('stays fast on 250,000 characters: %s', (_name, text) => {
    const startedAt = performance.now();
    findPrivateKeySpans(text);
    PRIVATE_KEY_HEADER_PATTERN.test(text);
    expect(performance.now() - startedAt).toBeLessThan(1_500);
  });
});
