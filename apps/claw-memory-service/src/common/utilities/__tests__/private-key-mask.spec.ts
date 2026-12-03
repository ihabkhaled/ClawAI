import { maskSecrets } from '../mask-secrets.utility';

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

const BEFORE = 'Here is the deploy key we use:\n';
const AFTER = '\nPlease rotate it on Monday. Thanks, see you at 2024-style standup.';

function expectHidden(masked: string, original: string): void {
  expect(masked).toHaveLength(original.length);
  for (const material of [line64, line40, shortTail, line64.slice(0, 16)]) {
    expect(masked).not.toContain(material);
  }
}

describe('private key blocks are masked whole', () => {
  it.each(['', 'RSA ', 'EC ', 'DSA ', 'OPENSSH ', 'ENCRYPTED ', 'PGP '])(
    'masks a "%sPRIVATE KEY" block and keeps the text around it',
    (label) => {
      const text = `${BEFORE}${block(label)}${AFTER}`;
      const { masked, matched } = maskSecrets(text);
      expect(matched).toContain('private_key_block');
      expectHidden(masked, text);
      expect(masked.startsWith(BEFORE)).toBe(true);
      expect(masked.endsWith(AFTER)).toBe(true);
    },
  );

  it.each([
    ['CRLF lines', block('', '\r\n')],
    ['indented lines', block('', '\n    ')],
    ['quoted lines', block('', '\n> ')],
    ['one line with spaces', block('', ' ')],
    ['escaped newlines inside a JSON string', `{"key":"${block('', '\\n')}\\n"}`],
    ['40-character lines', block('', '\n', [line40, line40])],
    [
      'encryption headers',
      block('RSA ', '\n', ['Proc-Type: 4,ENCRYPTED', 'DEK-Info: AES-128-CBC,00FF', '', ...body]),
    ],
  ])('masks a block with %s', (_name, key) => {
    const text = `${BEFORE}${key}${AFTER}`;
    const { masked } = maskSecrets(text);
    expectHidden(masked, text);
    expect(masked.startsWith(BEFORE)).toBe(true);
    expect(masked.endsWith(AFTER)).toBe(true);
  });

  it.each([
    ['at the end of the text', ''],
    ['followed by prose', '\n\nThat is all I could copy. Rotate it today.'],
    ['followed by one word', '\nThanks'],
  ])('masks a truncated block with no END line, %s', (_name, rest) => {
    const text = `${BEFORE}${[BEGIN, line64, line40, shortTail].join('\n')}${rest}`;
    const { masked } = maskSecrets(text);
    expectHidden(masked, text);
    expect(masked.startsWith(BEFORE)).toBe(true);
    expect(masked.endsWith(rest)).toBe(true);
  });

  it('masks a truncated block cut in the middle of a line with an ellipsis', () => {
    const text = `${BEGIN}\n${line64}\n${line64.slice(0, 30)}... and so on`;
    const { masked } = maskSecrets(text);
    expectHidden(masked, text);
    expect(masked.endsWith('... and so on')).toBe(true);
  });

  it('masks only the header when armor lines are merely mentioned in prose', () => {
    const between = ' and ends with the line ';
    const text = `A PEM file starts with ${BEGIN}${between}${END}, as the docs say.`;
    const { masked } = maskSecrets(text);
    expect(masked).toContain(between);
    expect(masked.endsWith(', as the docs say.')).toBe(true);
  });

  it.each(['\n2024 was the year we changed it.', ' is the header. Version 2 follows.'])(
    'does not eat the prose after a lone header: %s',
    (rest) => {
      expect(maskSecrets(`${BEGIN}${rest}`).masked.endsWith(rest)).toBe(true);
    },
  );

  it('keeps the prose between two blocks, and between a truncated and a full block', () => {
    const between = '\nand this is the second one:\n';
    for (const first of [block(), `${BEGIN}\n${line64}`]) {
      const text = `${first}${between}${block('RSA ')}`;
      const { masked } = maskSecrets(text);
      expectHidden(masked, text);
      expect(masked).toContain(between);
    }
  });

  it('is stable: masking the masked text changes nothing', () => {
    const { masked } = maskSecrets(`${BEFORE}${block()}${AFTER}`);
    expect(maskSecrets(masked)).toEqual({ masked, matched: [] });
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
    ['dashes', fill('-')],
  ])('stays fast on 250,000 characters: %s', (_name, text) => {
    const startedAt = performance.now();
    maskSecrets(text);
    expect(performance.now() - startedAt).toBeLessThan(1_500);
  });
});
