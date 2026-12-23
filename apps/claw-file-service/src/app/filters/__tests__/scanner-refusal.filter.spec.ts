import { ExecutionContextHost } from '@nestjs/core/helpers/execution-context-host';
import { describe, expect, it, vi } from 'vitest';

import { throwIfSecurityRefused } from '../../../common/utilities/security-verdict.utility';
import { GlobalExceptionFilter } from '../global-exception.filter';

const INTERNAL_URL = '/api/v1/internal/files/store-image';
const PUBLIC_URL = '/api/v1/files/upload';

function refusalBody(neverReached: boolean, url = INTERNAL_URL): Record<string, unknown> {
  const response = { status: vi.fn(), json: vi.fn() };
  response.status.mockReturnValue(response);
  try {
    throwIfSecurityRefused({
      passed: false,
      antivirusUnavailable: true,
      ...(neverReached ? { scannerNeverReached: true } : {}),
      checks: [{ name: 'antivirus_scan', passed: false, reason: 'antivirus_unavailable' }],
    });
  } catch (error: unknown) {
    new GlobalExceptionFilter().catch(
      error,
      new ExecutionContextHost([{ originalUrl: url }, response, vi.fn()]),
    );
  }
  return response.json.mock.calls[0]?.[0] as Record<string, unknown>;
}

describe('GlobalExceptionFilter: a file the scanner could not check', () => {
  it('says when the scanner was away and never got the file, with the same reason codes', () => {
    expect(refusalBody(true)).toMatchObject({
      statusCode: 503,
      reasonCodes: ['antivirus_unavailable'],
      scannerNeverReached: true,
    });
  });

  it('never says so on a route a user reaches: it would tell them whether their file got to the scanner', () => {
    const body = refusalBody(true, PUBLIC_URL);
    expect(body).toMatchObject({ statusCode: 503, reasonCodes: ['antivirus_unavailable'] });
    expect(body).not.toHaveProperty('scannerNeverReached');
  });

  it('does not say so of a scanner that failed on the file', () => {
    const body = refusalBody(false);
    expect(body['reasonCodes']).toEqual(['antivirus_unavailable']);
    expect(body).not.toHaveProperty('scannerNeverReached');
  });
});
