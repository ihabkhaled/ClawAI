import type { IncomingMessage } from 'node:http';
import { describe, expect, it } from 'vitest';
import { isJsonBodyToParse } from '../body-parsing.utility';
import { isScanStreamRequest } from '../scan-stream-route.utility';

const post = (path: string, method = 'POST'): { method: string; path: string } => ({
  method,
  path,
});

describe('isScanStreamRequest', () => {
  it('is true for the route, however Express would route it', () => {
    for (const path of [
      '/api/v1/internal/files/scan-stream',
      '/api/v1/internal/files/scan-stream/',
      '/api/v1/internal/files/scan-stream//',
      '/API/v1/Internal/Files/Scan-Stream',
    ]) {
      expect(isScanStreamRequest(post(path) as never)).toBe(true);
    }
  });

  it('is true for the generated-video stream store, which streams its body to the scanner too', () => {
    expect(
      isScanStreamRequest(post('/api/v1/internal/files/store-generated-video-stream') as never),
    ).toBe(true);
    expect(isScanStreamRequest(post('/api/v1/internal/files/store-generated-video') as never)).toBe(
      false,
    );
  });

  it('is false for every other route, including look-alikes and other methods', () => {
    for (const path of [
      '/api/v1/internal/files/scan',
      '/api/v1/internal/files/scan-stream-not',
      '/api/v1/internal/files/scan-streams',
      '/api/v1/internal/files/x/scan-stream',
      '/api/v1/files/upload',
      '/internal/files/scan-stream',
    ]) {
      expect(isScanStreamRequest(post(path) as never)).toBe(false);
    }
    expect(isScanStreamRequest(post('/api/v1/internal/files/scan-stream', 'GET') as never)).toBe(
      false,
    );
  });
});

describe('isJsonBodyToParse', () => {
  const request = (path: string, contentType: string | false): IncomingMessage =>
    ({ method: 'POST', path, is: () => contentType }) as unknown as IncomingMessage;

  it('parses a JSON body on every route but the stream scan route', () => {
    expect(isJsonBodyToParse(request('/api/v1/internal/files/scan', 'application/json'))).toBe(
      true,
    );
    expect(isJsonBodyToParse(request('/api/v1/files/upload', 'application/json'))).toBe(true);
  });

  it('never parses the stream scan route, whatever the content type says', () => {
    expect(
      isJsonBodyToParse(request('/api/v1/internal/files/scan-stream', 'application/json')),
    ).toBe(false);
  });

  it('leaves a body that is not JSON alone', () => {
    expect(isJsonBodyToParse(request('/api/v1/files/upload', false))).toBe(false);
  });
});
