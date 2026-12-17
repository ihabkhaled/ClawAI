import { mappingOf } from '../../adapters/__tests__/support/generic-http.support';
import {
  genericBaseUrlError,
  genericProviderConfigError,
  parseGenericMapping,
} from '../generic-http-config.utility';
import { readGenericPath } from '../generic-http-path.utility';
import { findSecretShapedEntry } from '../generic-http-secret-shape.utility';

// Shapes of real credentials, put together here so no complete one sits in the source.
const SK = ['sk', '-', 'abcdefghijklmnop1234'].join('');
const GH = ['ghp', '_', 'abcdefghijklmnopqrst1234'].join('');
const AWS = ['AKIA', 'ABCDEFGHIJKLMNOP'].join('');
const APIFY = ['apify_api', '_', 'abcdefghij1234'].join('');
const JWT = ['eyJhbGciOiJIUzI1', 'eyJzdWIiOiIxMjM0NTY3', 'abc', 'sig'].join('.');
const LONG = 'a1b2c3d4e5f6a7b8c9d0a1b2c3d4e5f6a7b8';

describe('findSecretShapedEntry', () => {
  it.each([
    ['an sk- key', SK],
    ['a GitHub token', GH],
    ['an AWS key id', AWS],
    ['an Apify token', APIFY],
    ['a JWT', JWT],
    ['a bearer header', 'Bearer abcdefghijklmnop12'],
    ['a long random token', LONG],
    ['a private key block', '-----BEGIN RSA PRIVATE KEY-----'],
  ])('finds %s anywhere in a mapping and names the path, not the value', (_label, value) => {
    const found = findSecretShapedEntry({ mapping: { request: { fixed: { engine: value } } } });

    expect(found).toBe('mapping.request.fixed.engine');
    expect(found).not.toContain(value);
  });

  it.each([
    'api_key',
    'apiKey',
    'API-KEY',
    'token',
    'access_token',
    'secret',
    'client_secret',
    'password',
    'Authorization',
    'x-api-key',
  ])('a non-empty value under a property named %s is a key in the wrong place', (name) => {
    expect(findSecretShapedEntry({ mapping: { request: { fixed: { [name]: 'abc' } } } })).toBe(
      `mapping.request.fixed.${name}`,
    );
    expect(findSecretShapedEntry({ [name]: 'abc' })).toBe(name);
    expect(findSecretShapedEntry({ [name]: '' })).toBeNull();
  });

  it('finds one inside an array and refuses a tree too deep to scan', () => {
    expect(findSecretShapedEntry({ list: [{ a: 1 }, { b: SK }] })).toBe('list.1.b');
    let deep: Record<string, unknown> = { leaf: 'x' };
    for (let level = 0; level < 15; level += 1) {
      deep = { next: deep };
    }
    expect(findSecretShapedEntry(deep)).not.toBeNull();
  });

  it('lets a real mapping, the names of auth fields and the existing options through', () => {
    expect(findSecretShapedEntry({ mapping: mappingOf() })).toBeNull();
    expect(
      findSecretShapedEntry({
        mapping: mappingOf({ auth: { in: 'HEADER', name: 'Authorization', scheme: 'Bearer' } }),
      }),
    ).toBeNull();
    expect(
      findSecretShapedEntry({
        expansion: true,
        googleMaxQueries: 3,
        engine: 'google',
        queryParam: 'q',
        label: 'Search through https://api.vendor.example/v1/search',
      }),
    ).toBeNull();
    expect(findSecretShapedEntry(undefined)).toBeNull();
    expect(findSecretShapedEntry(null)).toBeNull();
  });
});

describe('genericBaseUrlError', () => {
  it('accepts a public https address, with a path', () => {
    expect(genericBaseUrlError('https://api.vendor.example')).toBeNull();
    expect(genericBaseUrlError('https://api.vendor.example/v2/')).toBeNull();
  });

  it.each([
    'http://api.vendor.example',
    'ftp://api.vendor.example',
    'file:///etc/passwd',
    'api.vendor.example',
    'https://user:pass@api.vendor.example',
    'https://api.vendor.example/?k=1',
    'https://api.vendor.example/#f',
    'https://localhost',
    'https://127.0.0.1',
    'https://[::1]',
    'https://10.1.2.3',
    'https://192.168.0.9',
    'https://172.16.0.1',
    'https://169.254.169.254',
    'https://2130706433',
    'https://0x7f.1',
    'https://search',
    'https://research-service.internal',
  ])('refuses %s', (url) => {
    expect(genericBaseUrlError(url)).not.toBeNull();
  });
});

describe('genericProviderConfigError', () => {
  const generic = (baseUrl: string | undefined, publicConfig: unknown): string | null =>
    genericProviderConfigError(true, baseUrl, publicConfig);

  it('a valid custom provider passes', () => {
    expect(generic('https://api.vendor.example', { mapping: mappingOf() })).toBeNull();
  });

  it('a secret-shaped value is refused for every kind, with a message that sends the admin to the key field', () => {
    const config = {
      mapping: mappingOf({
        request: { method: 'GET', path: '/s', queryParam: 'q', fixed: { api_key: SK } },
      }),
    };

    for (const isGeneric of [true, false]) {
      const message = genericProviderConfigError(isGeneric, 'https://api.vendor.example', config);
      expect(message).toContain('mapping.request.fixed.api_key');
      expect(message).toContain('API key field');
      expect(message).not.toContain(SK);
    }
    expect(genericProviderConfigError(false, undefined, { note: GH })).toContain('note');
  });

  it('a custom provider needs a mapping (create passes {} when none is sent) and a valid one', () => {
    expect(generic('https://api.vendor.example', {})).toMatch(/mapping is not valid/u);
    expect(generic('https://api.vendor.example', { mapping: { version: 1 } })).toMatch(
      /mapping is not valid/u,
    );
    expect(
      generic('https://api.vendor.example', { mapping: { ...mappingOf(), extra: true } }),
    ).toMatch(/mapping is not valid/u);
  });

  it('a custom provider needs a public https base URL', () => {
    expect(generic('http://api.vendor.example', { mapping: mappingOf() })).toMatch(/https/u);
    expect(generic('https://10.0.0.1', { mapping: mappingOf() })).toMatch(/public host/u);
  });

  it('an update that sends neither skips what it did not send', () => {
    expect(generic(undefined, undefined)).toBeNull();
    expect(generic('https://api.vendor.example', undefined)).toBeNull();
    expect(generic(undefined, { mapping: mappingOf() })).toBeNull();
  });

  it('an existing kind keeps its free-form config, and is only checked for secrets', () => {
    expect(
      genericProviderConfigError(false, 'http://searxng:8080', { expansion: true }),
    ).toBeNull();
    expect(
      genericProviderConfigError(false, 'http://10.0.0.5', { googleMaxQueries: 3 }),
    ).toBeNull();
  });
});

describe('parseGenericMapping', () => {
  it('reads the mapping of a public config and nothing inherited', () => {
    expect(parseGenericMapping({ mapping: mappingOf() })).not.toBeNull();
    expect(parseGenericMapping({})).toBeNull();
    expect(parseGenericMapping(null)).toBeNull();
    expect(parseGenericMapping('mapping')).toBeNull();
    expect(parseGenericMapping(Object.create({ mapping: mappingOf() }))).toBeNull();
  });
});

describe('readGenericPath', () => {
  it('walks own properties only', () => {
    const body = { a: { b: [{ c: 1 }] } };

    expect(readGenericPath(body, 'a.b.0.c')).toBe(1);
    expect(readGenericPath(body, '')).toBe(body);
    expect(readGenericPath(body, 'a.x')).toBeUndefined();
    expect(readGenericPath(body, 'toString')).toBeUndefined();
    expect(readGenericPath(body, 'a.b.length')).toBeUndefined();
    expect(readGenericPath('text', 'length')).toBeUndefined();
    expect(readGenericPath(null, 'a')).toBeUndefined();
  });

  it('refuses the three names even if a path reached it unchecked', () => {
    const body = JSON.parse(
      '{"__proto__":{"x":1},"constructor":{"y":2},"prototype":{"z":3}}',
    ) as unknown;

    expect(readGenericPath(body, '__proto__')).toBeUndefined();
    expect(readGenericPath(body, '__proto__.x')).toBeUndefined();
    expect(readGenericPath(body, 'constructor.y')).toBeUndefined();
    expect(readGenericPath(body, 'prototype.z')).toBeUndefined();
  });
});
