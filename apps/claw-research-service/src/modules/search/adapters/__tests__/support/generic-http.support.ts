import { vi } from 'vitest';

import type { SearchAdapterContext } from '../../../types/search.types';

/** Made-up, not shaped like any real key. */
export const FAKE_KEY = 'fake-credential-1';

type Mapping = Record<string, unknown>;

/** A valid mapping (a web-search API with a header key and no paging); `over` replaces whole top-level blocks. */
export function mappingOf(over: Mapping = {}): Mapping {
  return {
    version: 1,
    request: {
      method: 'GET',
      path: '/api/search',
      queryParam: 'q',
      countParam: 'num',
      countryParam: 'country',
      languageParam: 'lang',
      freshnessParam: 'fresh',
      fixed: { engine: 'web' },
    },
    auth: { in: 'HEADER', name: 'X-API-Key' },
    response: {
      itemsPath: 'results.organic',
      fields: { title: 'title', url: 'url', snippet: 'snippet', publishedAt: 'date' },
    },
    paging: { style: 'NONE', perPage: 20, maxPages: 3 },
    ...over,
  };
}

export function contextOf(
  mapping: Mapping = mappingOf(),
  extra: Partial<SearchAdapterContext> = {},
): SearchAdapterContext {
  return {
    baseUrl: 'https://search.vendor.example',
    credentials: { apiKey: FAKE_KEY },
    publicConfig: { mapping },
    timeoutMs: 1_000,
    onNetworkCall: vi.fn(async () => {}),
    ...extra,
  };
}

/** A JSON answer; a new Response every time so one mock can serve several calls. */
export function jsonResponse(
  value: unknown,
  init: { status?: number; contentType?: string } = {},
): Response {
  return new Response(JSON.stringify(value), {
    status: init.status ?? 200,
    headers: { 'content-type': init.contentType ?? 'application/json; charset=utf-8' },
  });
}

/** `n` made-up results with addresses `https://site.example/<from>..`. */
export function organic(n: number, from = 1): Array<Record<string, string>> {
  return Array.from({ length: n }, (_unused, index) => ({
    title: `Title ${String(from + index)}`,
    url: `https://site.example/${String(from + index)}`,
    snippet: `Snippet ${String(from + index)}`,
    date: '2026-12-01',
  }));
}

/** The error a call rejected with; the spec fails if the call answered instead. */
export async function rejectionOf(call: Promise<unknown>): Promise<Error> {
  try {
    await call;
  } catch (error) {
    return error as Error;
  }
  throw new Error('expected the call to be refused, but it answered');
}
