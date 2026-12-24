import type { AxiosRequestConfig } from 'axios';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { ApiClientError, apiClient } from '@/services/shared/api-client';

type RequestRecord = {
  url: string;
  config: AxiosRequestConfig;
  data?: unknown;
};

const requests: RequestRecord[] = [];

vi.mock('@/lib/http-client', () => {
  function makeMethod(method: string) {
    return (url: string, dataOrConfig?: unknown, config?: unknown) => {
      const hasBody = ['post', 'put', 'patch'].includes(method);
      const record: RequestRecord = {
        url,
        config: ((hasBody ? config : dataOrConfig) ?? {}) as AxiosRequestConfig,
        data: hasBody ? dataOrConfig : undefined,
      };
      requests.push(record);

      const handler = mockHandlers.shift();
      if (handler) {
        if ('error' in handler) {
          return Promise.reject(handler.error);
        }
        return Promise.resolve(handler.response);
      }
      return Promise.reject(new Error('No mock handler configured'));
    };
  }

  return {
    httpClient: {
      get: makeMethod('get'),
      post: makeMethod('post'),
      put: makeMethod('put'),
      patch: makeMethod('patch'),
      delete: makeMethod('delete'),
    },
  };
});

type MockHandler =
  | { response: { data: unknown; status: number } }
  | {
      error: {
        response?: {
          status: number;
          headers?: Record<string, unknown>;
          data?: { message?: string; code?: string; errors?: Record<string, string[]> };
        };
      };
    };

const mockHandlers: MockHandler[] = [];

function mockResponse(data: unknown, status = 200): void {
  mockHandlers.push({ response: { data, status } });
}

function mockError(
  status: number,
  data?: {
    message?: string;
    code?: string;
    errorCode?: string;
    errors?: Record<string, string[]>;
    reasonCodes?: unknown;
    limit?: unknown;
    used?: unknown;
    window?: unknown;
  },
): void {
  mockHandlers.push({ error: { response: { status, data } } });
}

describe('apiClient', () => {
  beforeEach(() => {
    requests.length = 0;
    mockHandlers.length = 0;
    localStorage.clear();
  });

  afterEach(() => {
    localStorage.clear();
  });

  it('makes a GET request to the correct URL', async () => {
    mockResponse({ id: 1, name: 'Test' });

    await apiClient.get('/users');

    expect(requests).toHaveLength(1);
    expect(requests[0]?.url).toBe('/users');
  });

  it('passes query params for GET requests', async () => {
    mockResponse({ ok: true });

    await apiClient.get('/users', { page: '1', limit: '10' });

    expect(requests[0]?.config).toEqual(
      expect.objectContaining({ params: { page: '1', limit: '10' } }),
    );
  });

  it('requests binary downloads as blobs instead of query parameters', async () => {
    mockResponse(new Blob(['pdf'], { type: 'application/pdf' }));

    await apiClient.getBlob('/billing/invoices/invoice-1/pdf');

    expect(requests[0]?.config).toEqual(expect.objectContaining({ responseType: 'blob' }));
    expect(requests[0]?.config.params).toBeUndefined();
  });

  it('sends JSON body for POST requests', async () => {
    mockResponse({ id: 1 });
    const body = { name: 'Test', email: 'test@example.com' };

    await apiClient.post('/users', body);

    expect(requests[0]?.data).toEqual(body);
  });

  it('throws ApiClientError on error response', async () => {
    mockError(404, { message: 'Not Found' });

    await expect(apiClient.get('/missing')).rejects.toThrow(ApiClientError);
  });

  it('returns data and status on success', async () => {
    mockResponse({ id: 1, name: 'Test' });

    const result = await apiClient.get<{ id: number; name: string }>('/users');
    expect(result.data).toEqual({ id: 1, name: 'Test' });
    expect(result.status).toBe(200);
  });

  it('handles 204 No Content responses', async () => {
    mockResponse(undefined, 204);

    const result = await apiClient.delete('/users/1');
    expect(result.status).toBe(204);
  });

  it('returns correct error message and status', async () => {
    mockError(422, {
      message: 'Validation failed',
      errorCode: 'PLAN_TRIAL_EXPIRED',
      errors: { email: ['Email is required'] },
    });

    try {
      await apiClient.post('/users', { name: 'Test' });
      expect.unreachable('Should have thrown');
    } catch (error) {
      expect(error).toBeInstanceOf(ApiClientError);
      const apiError = error as ApiClientError;
      expect(apiError.status).toBe(422);
      expect(apiError.message).toBe('Validation failed');
      expect(apiError.code).toBe('PLAN_TRIAL_EXPIRED');
      expect(apiError.errors).toEqual({ email: ['Email is required'] });
    }
  });

  it('keeps a 503 code (a dependency is restarting) but still masks the message', async () => {
    mockError(503, {
      message: 'connect ECONNREFUSED 172.18.0.6:3310',
      code: 'ANTIVIRUS_UNAVAILABLE',
    });

    const error: unknown = await apiClient
      .post('/files/upload', {})
      .catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(ApiClientError);
    const apiError = error as ApiClientError;
    expect(apiError.status).toBe(503);
    expect(apiError.code).toBe('ANTIVIRUS_UNAVAILABLE');
    expect(apiError.message).not.toContain('172.18');
  });

  it('keeps the stable reasonCodes of a refused upload (422)', async () => {
    mockError(422, {
      message: 'File rejected by security checks: antivirus_scan: Win.Test.EICAR_HDB-1',
      code: 'FILE_SECURITY_CHECK_FAILED',
      reasonCodes: ['filename_validation', 'dangerous_extension'],
    });

    const error: unknown = await apiClient
      .post('/files/upload', {})
      .catch((caught: unknown) => caught);
    expect((error as ApiClientError).code).toBe('FILE_SECURITY_CHECK_FAILED');
    expect((error as ApiClientError).reasonCodes).toEqual([
      'filename_validation',
      'dangerous_extension',
    ]);
  });

  it.each([
    [413, 20, 20],
    [413, 'twenty', undefined],
    [500, 20, undefined],
  ])('reads the limit behind a refusal (%s, %s)', async (status, limit, expected) => {
    mockError(status, { message: 'x', code: 'LIMIT_EXCEEDED', limit });

    const error: unknown = await apiClient
      .post('/workspace/deliveries', {})
      .catch((caught: unknown) => caught);
    expect((error as ApiClientError).limit).toBe(expected);
  });

  it.each([
    [429, { used: 15, limit: 15, window: 'DAY' }, { used: 15, limit: 15, window: 'DAY' }],
    [429, { used: 0, window: 'HOUR' }, { used: 0, limit: undefined, window: 'HOUR' }],
    [429, { used: '15', window: 5 }, { used: undefined, limit: undefined, window: undefined }],
    [500, { used: 15, window: 'DAY' }, { used: undefined, limit: undefined, window: undefined }],
  ])('reads how much of an allowance is used (%s, %j)', async (status, sent, expected) => {
    mockError(status, { message: 'x', code: 'FILE_ALLOWANCE_EXHAUSTED', ...sent });

    const error = await apiClient
      .post('/file-generations/g1/retry')
      .catch((caught: unknown) => caught as ApiClientError);
    expect(error).toMatchObject(expected);
  });

  it('keeps reasonCodes on a 503 together with its code', async () => {
    mockError(503, {
      message: 'x',
      code: 'ANTIVIRUS_UNAVAILABLE',
      reasonCodes: ['antivirus_unavailable'],
    });

    const error: unknown = await apiClient.post('/files/upload', {}).catch((c: unknown) => c);
    expect((error as ApiClientError).reasonCodes).toEqual(['antivirus_unavailable']);
  });

  it('drops reasonCodes on any other 5xx, and anything that is not a list of strings', async () => {
    mockError(500, { message: 'boom', code: 'INTERNAL_THING', reasonCodes: ['x'] });
    const serverError: unknown = await apiClient.get('/x').catch((caught: unknown) => caught);
    expect((serverError as ApiClientError).reasonCodes).toBeUndefined();

    mockError(422, { message: 'x', code: 'C', reasonCodes: 'antivirus_scan' });
    const notAList: unknown = await apiClient.get('/x').catch((caught: unknown) => caught);
    expect((notAList as ApiClientError).reasonCodes).toBeUndefined();

    mockError(422, { message: 'x', code: 'C', reasonCodes: ['a', 3, null, 'b'] });
    const mixed: unknown = await apiClient.get('/x').catch((caught: unknown) => caught);
    expect((mixed as ApiClientError).reasonCodes).toEqual(['a', 'b']);

    mockError(422, { message: 'x', code: 'C' });
    const absent: unknown = await apiClient.get('/x').catch((caught: unknown) => caught);
    expect((absent as ApiClientError).reasonCodes).toBeUndefined();
  });

  it('still suppresses the code of any other 5xx', async () => {
    mockError(500, { message: 'boom', code: 'INTERNAL_THING' });

    const error: unknown = await apiClient.get('/x').catch((caught: unknown) => caught);
    expect((error as ApiClientError).code).toBeUndefined();
  });

  it('returns network error when no response object', async () => {
    mockHandlers.push({ error: {} });

    try {
      await apiClient.get('/test');
      expect.unreachable('Should have thrown');
    } catch (error) {
      expect(error).toBeInstanceOf(ApiClientError);
      const apiError = error as ApiClientError;
      expect(apiError.status).toBe(0);
      expect(apiError.message).toBe('Network error');
    }
  });

  // The reference a support ticket needs. Kept even on a 5xx, where the body
  // and code are scrubbed: an opaque correlation id leaks nothing.
  it('carries the x-request-id header onto the error, including on a 5xx', async () => {
    mockHandlers.push({
      error: {
        response: {
          status: 500,
          headers: { 'x-request-id': 'req-123' },
          data: { message: 'boom' },
        },
      },
    });

    const error: unknown = await apiClient.post('/auth/register', {}).catch((c: unknown) => c);
    expect((error as ApiClientError).requestId).toBe('req-123');
    expect((error as ApiClientError).message).not.toContain('boom');
  });

  it('leaves requestId undefined when the header is absent or blank', async () => {
    mockHandlers.push({ error: { response: { status: 409, headers: { 'x-request-id': '' } } } });

    const error: unknown = await apiClient.post('/auth/register', {}).catch((c: unknown) => c);
    expect((error as ApiClientError).requestId).toBeUndefined();
  });
});

describe('apiClient Retry-After', () => {
  beforeEach(() => {
    requests.length = 0;
    mockHandlers.length = 0;
  });

  it('carries a 429 Retry-After onto the error as seconds', async () => {
    mockHandlers.push({
      error: {
        response: {
          status: 429,
          headers: { 'retry-after': '412' },
          data: { message: 'Too many attempts', code: 'RATE_LIMITED' },
        },
      },
    });

    const error: unknown = await apiClient.post('/auth/login', {}).catch((c: unknown) => c);
    expect((error as ApiClientError).retryAfterSeconds).toBe(412);
    expect((error as ApiClientError).code).toBe('RATE_LIMITED');
  });

  it('leaves retryAfterSeconds undefined without the header', async () => {
    mockHandlers.push({ error: { response: { status: 401, headers: {} } } });

    const error: unknown = await apiClient.post('/auth/login', {}).catch((c: unknown) => c);
    expect((error as ApiClientError).retryAfterSeconds).toBeUndefined();
  });
});
