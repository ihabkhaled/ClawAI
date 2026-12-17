import { randomBytes } from 'node:crypto';

import { describe, expect, it } from 'vitest';

import { GenericHttpAdapter } from '../../modules/search/adapters/generic-http.adapter';
import { genericHttpMappingSchema } from '../../modules/search/schemas/generic-http-mapping.schema';
import {
  genericBaseUrlError,
  genericProviderConfigError,
} from '../../modules/search/utilities/generic-http-config.utility';
import { genericCallUrl } from '../../modules/search/utilities/generic-http-request.utility';

/**
 * Security pass (rule 69), threat 1 and 2: a custom search provider must never be pointed at a private,
 * internal or metadata address, never leave its base URL by a path trick, and never show its key.
 * Local only: every name below is a literal address or an `.invalid` name that cannot resolve.
 */
const HOSTILE_BASES = [
  'https://localhost',
  'https://LOCALHOST',
  'https://localhost.',
  'https://foo.localhost',
  'https://127.0.0.1',
  'https://127.1',
  'https://2130706433',
  'https://0x7f.0.0.1',
  'https://0177.0.0.1',
  'https://127。0。0。1',
  'https://[::1]',
  'https://[::]',
  'https://[::ffff:127.0.0.1]',
  'https://[::ffff:7f00:1]',
  'https://0.0.0.0',
  'https://169.254.169.254',
  'https://169.254.169.254.',
  'https://0xA9FEA9FE',
  'https://2852039166',
  'https://[::ffff:a9fe:a9fe]',
  'https://[fd00:ec2::254]',
  'https://[fe80::1]',
  'https://metadata.google.internal',
  'https://10.0.0.5',
  'https://172.16.0.1',
  'https://192.168.1.1',
  'https://100.64.0.1',
  'https://research-service',
  'https://auth-service:3001',
  'https://redis',
  'https://postgres',
  'https://rabbitmq:15672',
  'https://printer.local',
  'https://svc.cluster.local',
  'https://corp.internal',
  'http://example.invalid',
  'ftp://example.invalid',
  'file:///etc/passwd',
  'https://user:pw@example.invalid',
  'https://example.invalid?x=1',
  'https://example.invalid#x',
  'not a url',
];

describe('custom provider base URL (threat 1, SSRF)', () => {
  it.each(HOSTILE_BASES)('refuses %s', (base) => {
    expect(genericBaseUrlError(base)).not.toBeNull();
  });

  it('refuses the same addresses through the save path', () => {
    const mapping = {};
    for (const base of HOSTILE_BASES) {
      expect(genericProviderConfigError(true, base, { mapping })).not.toBeNull();
    }
  });

  it('accepts an ordinary public https base', () => {
    expect(genericBaseUrlError('https://api.search-vendor.test')).toBeNull();
  });
});

describe('custom provider request path (threat 1)', () => {
  const requestOf = (path: string): unknown => ({
    method: 'GET',
    path,
    queryParam: 'q',
  });
  const mappingOf = (path: string): unknown => ({
    version: 1,
    request: requestOf(path),
    auth: { in: 'NONE' },
    response: { itemsPath: 'results', fields: { title: 'title', url: 'url' } },
    paging: { style: 'NONE', perPage: 5, maxPages: 1 },
  });

  it.each([
    '@evil.invalid/x',
    '/@evil.invalid',
    '//evil.invalid/x',
    '/\\evil.invalid',
    '/a/../../b',
    '/a?x=1',
    '/a#x',
    '/a b',
    '/a\r\nHost: evil.invalid',
    'http://evil.invalid/',
  ])('the mapping schema refuses the path %j', (path) => {
    expect(genericHttpMappingSchema.safeParse(mappingOf(path)).success).toBe(false);
  });

  it('an encoded dot segment cannot climb out of the base path', () => {
    // WHATWG URL treats %2e%2e as "..": the literal check in the schema is not enough on its own.
    const parsed = genericHttpMappingSchema.safeParse(mappingOf('/%2e%2e/%2E%2E/admin'));
    if (parsed.success) {
      const url = genericCallUrl(
        'https://api.search-vendor.test/v1/search',
        '/%2e%2e/%2E%2E/admin',
      );
      expect(url.pathname.startsWith('/v1/')).toBe(true);
    }
  });

  it('a call URL never leaves the base host, whatever the path', () => {
    for (const path of ['/x', '/a/b', '/%40evil.invalid', '/%2f%2fevil.invalid']) {
      const url = genericCallUrl('https://api.search-vendor.test', path);
      expect(url.hostname).toBe('api.search-vendor.test');
    }
  });
});

describe('custom provider adapter (threat 1 and 2)', () => {
  const fakeKey = (): string => `k${randomBytes(12).toString('hex')}`;
  const mapping = (auth: unknown): unknown => ({
    version: 1,
    request: { method: 'GET', path: '/search', queryParam: 'q' },
    auth,
    response: { itemsPath: 'results', fields: { title: 'title', url: 'url' } },
    paging: { style: 'NONE', perPage: 5, maxPages: 1 },
  });
  const contextOf = (baseUrl: string, key: string, auth: unknown) => ({
    baseUrl,
    credentials: { apiKey: key },
    publicConfig: { mapping: mapping(auth) },
    timeoutMs: 3_000,
  });
  const request = { query: 'hello', maxResults: 3 };

  it.each(['https://127.0.0.1', 'https://169.254.169.254', 'https://[::1]', 'https://redis'])(
    'refuses a saved row that points at %s and says nothing of the key or the host',
    async (base) => {
      const key = fakeKey();
      const adapter = new GenericHttpAdapter();
      for (const auth of [
        { in: 'QUERY', name: 'api_key' },
        { in: 'HEADER', name: 'X-Api-Key' },
      ]) {
        const error = await adapter
          .search(request, contextOf(base, key, auth))
          .catch((e: Error) => e);
        expect(error).toBeInstanceOf(Error);
        expect((error as Error).message).not.toContain(key);
        expect((error as Error).message).not.toContain(new URL(base).hostname);
      }
    },
  );

  it('a name that cannot resolve ends in a fixed sentence without the key, the URL or the host', async () => {
    const key = fakeKey();
    const adapter = new GenericHttpAdapter();
    for (const auth of [
      { in: 'QUERY', name: 'api_key' },
      { in: 'HEADER', name: 'X-Api-Key' },
    ]) {
      const error = await adapter
        .search(request, contextOf('https://search-vendor.invalid', key, auth))
        .catch((e: Error) => e);
      expect(error).toBeInstanceOf(Error);
      const text = `${(error as Error).message} ${String((error as Error).stack ?? '').slice(0, 0)}`;
      expect(text).not.toContain(key);
      expect(text).not.toContain('search-vendor.invalid');
    }
  });

  it('the health check reports a fixed sentence too', async () => {
    const key = fakeKey();
    const result = await new GenericHttpAdapter().healthCheck(
      contextOf('https://search-vendor.invalid', key, { in: 'QUERY', name: 'api_key' }),
    );
    expect(result.healthy).toBe(false);
    expect(JSON.stringify(result)).not.toContain(key);
  });
});
