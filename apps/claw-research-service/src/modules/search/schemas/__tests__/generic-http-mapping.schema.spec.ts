import { genericHttpMappingSchema } from '../generic-http-mapping.schema';
import { mappingOf } from '../../adapters/__tests__/support/generic-http.support';

type Mapping = Record<string, unknown>;
const block = (name: string, over: Mapping): Mapping => ({
  ...(mappingOf()[name] as Mapping),
  ...over,
});
const withBlock = (name: string, over: Mapping): Mapping =>
  mappingOf({ [name]: block(name, over) });
const valid = (mapping: unknown): boolean => genericHttpMappingSchema.safeParse(mapping).success;

describe('genericHttpMappingSchema', () => {
  it('accepts the contract shape, with and without the optional blocks', () => {
    expect(valid(mappingOf())).toBe(true);
    expect(
      valid(
        mappingOf({
          errors: { outOfCredit: [402], rateLimited: [429], retryable: [502, 503] },
          health: { path: '/api/health', query: 'ping' },
          paging: { style: 'PAGE', param: 'page', perPage: 10, maxPages: 5, firstPage: 0 },
        }),
      ),
    ).toBe(true);
    expect(
      valid({
        version: 1,
        request: { method: 'POST', path: '/s', queryParam: 'query' },
        auth: { in: 'NONE' },
        response: { itemsPath: '', fields: { title: 't', url: 'u' } },
        paging: { style: 'NONE', perPage: 5, maxPages: 1 },
      }),
    ).toBe(true);
  });

  it('refuses an unknown key at every level', () => {
    expect(valid({ ...mappingOf(), extra: 1 })).toBe(false);
    expect(valid(withBlock('request', { headers: { X: 'y' } }))).toBe(false);
    expect(valid(withBlock('auth', { cookie: 'a=b' }))).toBe(false);
    expect(
      valid(
        mappingOf({
          response: { itemsPath: 'a', fields: { title: 't', url: 'u', raw: 'r' }, x: 1 },
        }),
      ),
    ).toBe(false);
    expect(valid(withBlock('paging', { burst: 3 }))).toBe(false);
    expect(valid(mappingOf({ errors: { teapot: [418] } }))).toBe(false);
    expect(valid(mappingOf({ health: { query: 'p', method: 'DELETE' } }))).toBe(false);
  });

  it('refuses another version, another method and a missing block', () => {
    expect(valid({ ...mappingOf(), version: 2 })).toBe(false);
    expect(valid(withBlock('request', { method: 'DELETE' }))).toBe(false);
    expect(valid(withBlock('request', { method: 'get' }))).toBe(false);
    for (const name of ['request', 'auth', 'response', 'paging']) {
      const { [name]: _removed, ...rest } = mappingOf();
      expect(valid(rest)).toBe(false);
    }
    expect(valid(null)).toBe(false);
    expect(valid('mapping')).toBe(false);
    expect(valid([])).toBe(false);
  });

  describe('a field path is a plain dotted property path', () => {
    it.each([
      '__proto__',
      'prototype',
      'constructor',
      'a.__proto__.b',
      'a.constructor.prototype',
      'results.prototype',
    ])('refuses %s in the items path and in every field path', (path) => {
      expect(
        valid(mappingOf({ response: { itemsPath: path, fields: { title: 't', url: 'u' } } })),
      ).toBe(false);
      for (const field of ['title', 'url', 'snippet', 'publishedAt']) {
        const fields = { title: 't', url: 'u', [field]: path };
        expect(valid(mappingOf({ response: { itemsPath: 'items', fields } }))).toBe(false);
      }
    });

    it.each([
      'a[0]',
      'a.b()',
      '$.items',
      'a..b',
      '.a',
      'a.',
      'a b',
      '${x}',
      'a;b',
      '`x`',
      'a?.b',
      "a['b']",
      'a/b',
      '*',
      'a|b',
      '(a)',
    ])('refuses the expression-like path %s', (path) => {
      expect(
        valid(mappingOf({ response: { itemsPath: path, fields: { title: 't', url: 'u' } } })),
      ).toBe(false);
      expect(
        valid(mappingOf({ response: { itemsPath: 'i', fields: { title: path, url: 'u' } } })),
      ).toBe(false);
    });

    it('an empty items path is the whole reply; an empty field path is refused; depth and length are capped', () => {
      expect(
        valid(mappingOf({ response: { itemsPath: '', fields: { title: 't', url: 'u' } } })),
      ).toBe(true);
      expect(
        valid(mappingOf({ response: { itemsPath: 'i', fields: { title: '', url: 'u' } } })),
      ).toBe(false);
      expect(
        valid(
          mappingOf({
            response: { itemsPath: 'a.b.c.d.e.f.g.h', fields: { title: 't', url: 'u' } },
          }),
        ),
      ).toBe(true);
      expect(
        valid(
          mappingOf({
            response: { itemsPath: 'a.b.c.d.e.f.g.h.i', fields: { title: 't', url: 'u' } },
          }),
        ),
      ).toBe(false);
      expect(
        valid(
          mappingOf({ response: { itemsPath: 'a'.repeat(201), fields: { title: 't', url: 'u' } } }),
        ),
      ).toBe(false);
    });
  });

  describe('the request', () => {
    it.each([
      '/../etc',
      '//evil.example/x',
      '/a/../b',
      'api/search',
      '/a?x=1',
      '/a#f',
      '/a\\b',
      '/a b',
      '/%2e%2e/admin',
      '/%2E/x',
      '/a%2fb',
      '/a%2Fb',
      '/a%5cb',
      '/a%5Cb',
      'https://evil.example/x',
      '',
      '/a'.repeat(101),
    ])('refuses the path %j', (path) => {
      expect(valid(withBlock('request', { path }))).toBe(false);
    });

    it.each([
      '__proto__',
      'constructor',
      'prototype',
      '1abc',
      'a b',
      'a&b',
      'a=b',
      '',
      'x'.repeat(65),
    ])('refuses the parameter name %j in every place a parameter is named', (name) => {
      for (const key of [
        'queryParam',
        'countParam',
        'countryParam',
        'languageParam',
        'freshnessParam',
      ]) {
        expect(valid(withBlock('request', { [key]: name }))).toBe(false);
      }
      expect(valid(withBlock('request', { fixed: { [name]: 'x' } }))).toBe(false);
      expect(valid(withBlock('paging', { style: 'PAGE', param: name }))).toBe(false);
    });

    it('fixed values are scalars of a size, and not too many', () => {
      expect(valid(withBlock('request', { fixed: { a: 'x', b: 1, c: true } }))).toBe(true);
      expect(valid(withBlock('request', { fixed: { a: { nested: 1 } } }))).toBe(false);
      expect(valid(withBlock('request', { fixed: { a: ['x'] } }))).toBe(false);
      expect(valid(withBlock('request', { fixed: { a: null } }))).toBe(false);
      expect(valid(withBlock('request', { fixed: { a: 'x'.repeat(201) } }))).toBe(false);
      const many = Object.fromEntries(
        Array.from({ length: 21 }, (_u, i) => [`p${String(i)}`, 'x']),
      );
      expect(valid(withBlock('request', { fixed: many }))).toBe(false);
    });

    it('a JSON body carrying an own __proto__ key is refused, not merged', () => {
      const hostile = JSON.parse(
        '{"version":1,"__proto__":{"admin":true},"request":{"method":"GET","path":"/s","queryParam":"q","fixed":{"__proto__":"x"}},"auth":{"in":"NONE"},"response":{"itemsPath":"","fields":{"title":"t","url":"u"}},"paging":{"style":"NONE","perPage":5,"maxPages":1}}',
      ) as unknown;

      expect(valid(hostile)).toBe(false);
      expect(({} as Record<string, unknown>)['admin']).toBeUndefined();
    });

    it('two parameters may not share one name (a fixed value cannot overwrite the query)', () => {
      expect(valid(withBlock('request', { fixed: { q: 'evil' } }))).toBe(false);
      expect(valid(withBlock('request', { countParam: 'q' }))).toBe(false);
      expect(valid(mappingOf({ auth: { in: 'QUERY', name: 'q' } }))).toBe(false);
      expect(valid(mappingOf({ auth: { in: 'QUERY', name: 'engine' } }))).toBe(false);
      expect(valid(withBlock('paging', { style: 'PAGE', param: 'num' }))).toBe(false);
    });
  });

  describe('auth', () => {
    it('a header or query key needs a valid name; NONE takes none', () => {
      expect(valid(mappingOf({ auth: { in: 'HEADER' } }))).toBe(false);
      expect(valid(mappingOf({ auth: { in: 'QUERY' } }))).toBe(false);
      expect(valid(mappingOf({ auth: { in: 'NONE', name: 'X' } }))).toBe(false);
      expect(valid(mappingOf({ auth: { in: 'NONE', scheme: 'Bearer' } }))).toBe(false);
      expect(valid(mappingOf({ auth: { in: 'COOKIE', name: 'sid' } }))).toBe(false);
      expect(
        valid(mappingOf({ auth: { in: 'HEADER', name: 'Authorization', scheme: 'Bearer' } })),
      ).toBe(true);
      expect(valid(mappingOf({ auth: { in: 'QUERY', name: 'api_key' } }))).toBe(true);
    });

    it.each([
      'Host',
      'host',
      'Content-Length',
      'Content-Type',
      'Transfer-Encoding',
      'Connection',
      'Cookie',
      'Set-Cookie',
      'Upgrade',
      'Proxy-Authorization',
      'X Key',
      'X-Key\r\nInjected: 1',
      'X:Key',
      '',
    ])('refuses the header name %j', (name) => {
      expect(valid(mappingOf({ auth: { in: 'HEADER', name } }))).toBe(false);
    });

    it('a scheme is one word of a header, never of a query key', () => {
      expect(
        valid(mappingOf({ auth: { in: 'HEADER', name: 'X-Key', scheme: 'Bearer token' } })),
      ).toBe(false);
      expect(
        valid(mappingOf({ auth: { in: 'HEADER', name: 'X-Key', scheme: 'Be\r\narer' } })),
      ).toBe(false);
      expect(valid(mappingOf({ auth: { in: 'QUERY', name: 'k', scheme: 'Bearer' } }))).toBe(false);
    });
  });

  describe('paging and the other numbers', () => {
    it('every style but NONE needs a param; firstPage is for PAGE only; NONE takes neither', () => {
      expect(valid(withBlock('paging', { style: 'PAGE' }))).toBe(false);
      expect(valid(withBlock('paging', { style: 'OFFSET' }))).toBe(false);
      expect(valid(withBlock('paging', { style: 'PAGES_IN_ONE_CALL' }))).toBe(false);
      expect(valid(withBlock('paging', { style: 'NONE', param: 'page' }))).toBe(false);
      expect(valid(withBlock('paging', { style: 'NONE', firstPage: 1 }))).toBe(false);
      expect(valid(withBlock('paging', { style: 'OFFSET', param: 'o', firstPage: 1 }))).toBe(false);
      expect(valid(withBlock('paging', { style: 'SCROLL', param: 'o' }))).toBe(false);
    });

    it('bounds the counts, the pages and the statuses', () => {
      expect(valid(withBlock('paging', { perPage: 0 }))).toBe(false);
      expect(valid(withBlock('paging', { perPage: 101 }))).toBe(false);
      expect(valid(withBlock('paging', { perPage: 1.5 }))).toBe(false);
      expect(valid(withBlock('paging', { maxPages: 0 }))).toBe(false);
      expect(valid(withBlock('paging', { maxPages: 11 }))).toBe(false);
      expect(valid(withBlock('paging', { perPage: '10' }))).toBe(false);
      expect(valid(withBlock('request', { countMax: 0 }))).toBe(false);
      expect(valid(withBlock('request', { countMax: 101 }))).toBe(false);
      expect(valid(mappingOf({ errors: { outOfCredit: [99] } }))).toBe(false);
      expect(valid(mappingOf({ errors: { outOfCredit: [600] } }))).toBe(false);
      expect(valid(mappingOf({ errors: { retryable: ['503'] } }))).toBe(false);
      expect(
        valid(mappingOf({ errors: { retryable: Array.from({ length: 21 }, (_u, i) => 500 + i) } })),
      ).toBe(false);
      expect(valid(mappingOf({ health: { query: '' } }))).toBe(false);
      expect(valid(mappingOf({ health: { path: '/../x', query: 'p' } }))).toBe(false);
    });
  });
});

describe('the body shape and the body code (DataForSEO)', () => {
  it('accepts an array body and a status number read from the reply', () => {
    expect(valid(withBlock('request', { method: 'POST', bodyShape: 'ARRAY' }))).toBe(true);
    expect(
      valid(
        mappingOf({
          errors: {
            bodyCode: { path: 'tasks.0.status_code', outOfCredit: [40200], rateLimited: [40202] },
          },
        }),
      ),
    ).toBe(true);
  });

  it('refuses another body shape, an unknown key, an expression path or a huge code', () => {
    expect(valid(withBlock('request', { bodyShape: 'XML' }))).toBe(false);
    expect(
      valid(mappingOf({ errors: { bodyCode: { path: 'a', outOfCredit: [1], extra: 1 } } })),
    ).toBe(false);
    expect(valid(mappingOf({ errors: { bodyCode: { path: 'a[0]', outOfCredit: [1] } } }))).toBe(
      false,
    );
    expect(
      valid(mappingOf({ errors: { bodyCode: { path: 'a', outOfCredit: [10_000_000] } } })),
    ).toBe(false);
    expect(valid(mappingOf({ errors: { bodyCode: { path: '__proto__.x' } } }))).toBe(false);
  });
});
