import { describe, expect, it } from 'vitest';
import { SCAN_STREAM_MAX_BYTES } from '../../constants/scan-stream.constants';
import { parseScanStreamHeaders } from '../scan-stream-request.utility';

const good = (size: number): Record<string, string> => ({
  'content-type': 'application/octet-stream',
  'content-length': String(size),
  'x-scan-size': String(size),
  'x-scan-media-class': 'audio',
});
const codeOf = (headers: Record<string, string>): unknown => {
  try {
    parseScanStreamHeaders(headers);
    return 'accepted';
  } catch (error: unknown) {
    return (error as { code: string }).code;
  }
};

describe('parseScanStreamHeaders', () => {
  it('reads the declared size and the class', () => {
    expect(parseScanStreamHeaders(good(1_234))).toEqual({
      declaredBytes: 1_234,
      mediaClass: 'audio',
    });
  });

  it('takes exactly the cap and refuses one byte more with 413, whatever the digits', () => {
    expect(codeOf(good(SCAN_STREAM_MAX_BYTES))).toBe('accepted');
    expect(codeOf(good(SCAN_STREAM_MAX_BYTES + 1))).toBe('SCAN_PAYLOAD_TOO_LARGE');
    expect(codeOf(good(999_999_999_999_999))).toBe('SCAN_PAYLOAD_TOO_LARGE');
  });

  it('refuses a number with more digits than a size can have (no float surprises)', () => {
    expect(
      codeOf({
        ...good(5),
        'content-length': '9999999999999999999',
        'x-scan-size': '9999999999999999999',
      }),
    ).toBe('SCAN_STREAM_INVALID_REQUEST');
  });

  it('refuses a body sent in pieces even when it also names a length', () => {
    expect(codeOf({ ...good(5), 'transfer-encoding': 'chunked' })).toBe(
      'SCAN_STREAM_INVALID_REQUEST',
    );
  });

  it('refuses a size that differs from Content-Length', () => {
    expect(codeOf({ ...good(5), 'x-scan-size': '6' })).toBe('SCAN_STREAM_SIZE_MISMATCH');
  });

  it('refuses no content type, a wrong one and an empty body', () => {
    const { 'content-type': _type, ...without } = good(5);
    expect(codeOf(without)).toBe('SCAN_STREAM_INVALID_REQUEST');
    expect(codeOf({ ...good(5), 'content-type': 'application/json' })).toBe(
      'SCAN_STREAM_INVALID_REQUEST',
    );
    expect(codeOf(good(0))).toBe('SCAN_STREAM_INVALID_REQUEST');
  });
});
