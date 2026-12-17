import { actorInputError, fillActorInput } from '../utilities/actor-input.utility';
import { findCredentialKey } from '../utilities/credential-key.utility';
import { toVendorRow, vendorReadConfigError } from '../utilities/vendor-row.utility';
import { vendorPublicLink, vendorQueryOf } from '../utilities/vendor-input.utility';

const goodActor = {
  actorId: 'apidojo/tweet-scraper',
  input: { searchTerms: ['{{query}}'], maxItems: '{{limit}}' },
  fields: { url: 'url', text: 'text' },
  maxItems: 20,
  maxChargeUsd: 0.1,
};
const read = { platform: 'X', what: 'X_SEARCH' };

describe('refused credential configs (public content only)', () => {
  it.each([
    ['cookie', { cookies: [{ name: 'a', value: 'b' }] }],
    ['session', { sessionId: '' }],
    ['token', { authToken: 'x' }],
    ['password', { password: '' }],
    ['login', { loginUrl: 'x' }],
    ['private profile option', { includePrivate: true }],
    ['custom proxy url', { proxyUrls: ['http://x'] }],
    ['csrf', { csrfToken: 'x' }],
  ])('refuses %s anywhere in an actor input, with a clear sentence', (_name, extra) => {
    const error = vendorReadConfigError('ACTOR_RUN', {
      actor: { ...goodActor, input: { ...goodActor.input, nested: { deep: [extra] } } },
      read,
    });
    expect(error).toMatch(/public content only/u);
  });

  it('refuses a credential name even when its value is empty or in the read block', () => {
    expect(findCredentialKey({ a: { cookie: '' } })).toBe('a.cookie');
    expect(vendorReadConfigError('GENERIC_HTTP', { read: { ...read, session: 1 } })).toMatch(
      /public/u,
    );
  });

  it('refuses a mapped row whose fixed parameter or parameter name carries a login', () => {
    const mapping = (request: Record<string, unknown>): Record<string, unknown> => ({
      mapping: { request: { method: 'GET', path: '/x', queryParam: 'q', ...request } },
    });
    expect(vendorReadConfigError('GENERIC_HTTP', mapping({ fixed: { sessionid: 'x' } }))).toMatch(
      /public/u,
    );
    expect(vendorReadConfigError('GENERIC_HTTP', mapping({ queryParam: 'auth_token' }))).toMatch(
      /public/u,
    );
    // The vendor key header is not a login: its name lives in `auth`, which is not scanned.
    expect(
      vendorReadConfigError('GENERIC_HTTP', {
        mapping: {
          request: { queryParam: 'q', path: '/x', method: 'GET' },
          auth: { in: 'HEADER', name: 'X-API-Key' },
        },
      }),
    ).toBeNull();
  });

  it('refuses an own __proto__ key', () => {
    expect(findCredentialKey(JSON.parse('{"a":{"__proto__":{"x":1}}}'))).toBe('a.__proto__');
  });

  it('accepts a clean actor row', () => {
    expect(vendorReadConfigError('ACTOR_RUN', { actor: goodActor, read })).toBeNull();
  });
});

describe('actor id and money cap shape', () => {
  it.each(['owner/name', 'apify/rag-web-browser', 'AbCdEfGhIjKlMnOpQ'])('allows %s', (actorId) => {
    expect(
      vendorReadConfigError('ACTOR_RUN', { actor: { ...goodActor, actorId }, read }),
    ).toBeNull();
  });
  it.each([
    '../etc/passwd',
    'owner/name/extra',
    'https://evil.example/x',
    'a b/c',
    'owner/na?me',
    '',
  ])('refuses actor id %j', (actorId) => {
    expect(
      vendorReadConfigError('ACTOR_RUN', { actor: { ...goodActor, actorId }, read }),
    ).not.toBeNull();
  });
  it('refuses a missing, zero, negative or huge money cap and too many items', () => {
    for (const maxChargeUsd of [undefined, 0, -1, 500]) {
      expect(
        vendorReadConfigError('ACTOR_RUN', { actor: { ...goodActor, maxChargeUsd }, read }),
      ).not.toBeNull();
    }
    expect(
      vendorReadConfigError('ACTOR_RUN', { actor: { ...goodActor, maxItems: 100_000 }, read }),
    ).not.toBeNull();
  });
  it('refuses an unknown key in the actor block', () => {
    expect(
      vendorReadConfigError('ACTOR_RUN', { actor: { ...goodActor, webhook: 'https://x' }, read }),
    ).not.toBeNull();
  });
});

describe('placeholder injection', () => {
  it('puts the words and the limit in as JSON values only', () => {
    expect(fillActorInput(goodActor.input, 'climate change', 20)).toEqual({
      searchTerms: ['climate change'],
      maxItems: 20,
    });
  });

  it('never re-reads the words: a placeholder, quote or JSON inside them stays text', () => {
    const hostile = '{{limit}}","cookies":[1],"x":"';
    const filled = fillActorInput({ q: '{{query}}', n: '{{limit}}' }, hostile, 5);
    expect(filled).toEqual({ q: hostile, n: 5 });
    expect(Object.keys(JSON.parse(JSON.stringify(filled)))).toEqual(['q', 'n']);
  });

  it('does not change the template', () => {
    const template = { a: ['{{query}}'] };
    fillActorInput(template, 'x', 1);
    expect(template).toEqual({ a: ['{{query}}'] });
  });

  it('answers a text made of opening braces at once (CodeQL js/polynomial-redos)', () => {
    const started = performance.now();
    expect(actorInputError({ q: '{'.repeat(200_000) })).toContain('too long');
    expect(actorInputError({ q: `${'{'.repeat(200_000)}}}` })).toContain('placeholder');
    expect(performance.now() - started).toBeLessThan(1000);
  });

  it('refuses a placeholder inside longer text and any other placeholder', () => {
    expect(actorInputError({ q: 'from:{{query}}' })).toMatch(/whole value/u);
    expect(actorInputError({ q: '{{user}}' })).toMatch(/whole value/u);
    expect(actorInputError({ q: '{{query}}', n: '{{limit}}' })).toBeNull();
  });

  it('refuses a deep, wide or long input and a non-finite number', () => {
    expect(actorInputError({ a: { b: { c: { d: { e: { f: { g: { h: 1 } } } } } } } })).toMatch(
      /deep/u,
    );
    expect(actorInputError({ list: Array.from({ length: 50 }, () => 'x') })).toMatch(/too many/u);
    expect(actorInputError({ s: 'x'.repeat(600) })).toMatch(/too long/u);
    expect(actorInputError({ n: Number.POSITIVE_INFINITY })).toMatch(/finite/u);
  });
});

describe('what a vendor may be given (privacy)', () => {
  it('passes plain search words, cut at a word boundary', () => {
    expect(vendorQueryOf('  climate   change  ')).toBe('climate change');
    expect(vendorQueryOf(`${'word '.repeat(80)}`)?.length).toBeLessThanOrEqual(200);
  });
  it('never passes an email address or a key-shaped word', () => {
    expect(vendorQueryOf('contact someone@example.org about it')).toBeNull();
    expect(vendorQueryOf('x a@@b.co')).toBeNull();
    expect(vendorQueryOf('what did @user.name post')).toBe('what did @user.name post');
    expect(vendorQueryOf('price @ 5.50 today')).toBe('price @ 5.50 today');
    expect(vendorQueryOf('use abcdef0123456789abcdef0123456789ab now')).toBeNull();
    expect(vendorQueryOf('   ')).toBeNull();
  });
  it('passes a public link and drops the fragment', () => {
    expect(vendorPublicLink('https://www.youtube.com/watch?v=abc#t=5')).toBe(
      'https://www.youtube.com/watch?v=abc',
    );
  });
  it('refuses a link with a login or a key-like parameter, or not http(s)', () => {
    expect(vendorPublicLink('https://user:pw@example.org/')).toBeNull();
    expect(vendorPublicLink('https://example.org/p?access_token=1')).toBeNull();
    expect(vendorPublicLink('https://example.org/p?sig=1')).toBeNull();
    expect(vendorPublicLink('file:///etc/passwd')).toBeNull();
    expect(vendorPublicLink('not a link')).toBeNull();
  });
});

describe('a row edited in the database is not trusted', () => {
  it('toVendorRow gives null for a row that would not pass the save check', () => {
    const row = {
      id: 'a',
      name: 'n',
      kind: 'ACTOR_RUN',
      costMicroUsdPerCall: null,
      publicConfig: { actor: { ...goodActor, input: { cookies: [] } }, read },
    };
    expect(toVendorRow(row)).toBeNull();
    expect(toVendorRow({ ...row, publicConfig: { actor: goodActor, read } })?.platform).toBe('X');
  });
  it('holds the money cap of an actor row for the spend check', () => {
    const row = toVendorRow({
      id: 'a',
      name: 'n',
      kind: 'ACTOR_RUN',
      costMicroUsdPerCall: null,
      publicConfig: { actor: goodActor, read },
    });
    expect(row?.reserveMicroUsd).toBe(100_000);
  });
});
