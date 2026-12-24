import { type FileSecurityRefusalException } from '../../errors';
import { throwIfSecurityRefused } from '../security-verdict.utility';

const refusal = (
  result: Parameters<typeof throwIfSecurityRefused>[0],
): FileSecurityRefusalException => {
  try {
    throwIfSecurityRefused(result);
  } catch (error: unknown) {
    return error as FileSecurityRefusalException;
  }
  throw new Error('nothing was thrown');
};

describe('throwIfSecurityRefused (the one verdict-to-HTTP mapping, ADR-262)', () => {
  it('lets a file that passed through', () => {
    expect(() =>
      throwIfSecurityRefused({ passed: true, checks: [], antivirusUnavailable: false }),
    ).not.toThrow();
  });

  it('is a retryable 503 when the scanner is the sole failing check, never the socket error', () => {
    const error = refusal({
      passed: false,
      antivirusUnavailable: true,
      checks: [{ name: 'antivirus_scan', passed: false, reason: 'antivirus_unavailable' }],
    });
    expect(error.getStatus()).toBe(503);
    expect(error.code).toBe('ANTIVIRUS_UNAVAILABLE');
    expect(error.message).not.toMatch(/ECONN|\d+\.\d+\.\d+\.\d+/);
    expect(error.reasonCodes).toEqual(['antivirus_unavailable']);
    expect(error.scannerNeverReached).toBe(false);
  });

  it('says so when the scanner never got the file, still as a refusal', () => {
    const error = refusal({
      passed: false,
      antivirusUnavailable: true,
      scannerNeverReached: true,
      checks: [{ name: 'antivirus_scan', passed: false, reason: 'antivirus_unavailable' }],
    });
    expect(error.getStatus()).toBe(503);
    expect(error.reasonCodes).toEqual(['antivirus_unavailable']);
    expect(error.scannerNeverReached).toBe(true);
  });

  it('is a 422 with the reason codes for a file a check refused', () => {
    const error = refusal({
      passed: false,
      antivirusUnavailable: false,
      checks: [
        { name: 'filename_validation', passed: true, reason: 'ok' },
        { name: 'antivirus_scan', passed: false, reason: 'Eicar-Test-Signature' },
      ],
    });
    expect(error.getStatus()).toBe(422);
    expect(error.code).toBe('FILE_SECURITY_CHECK_FAILED');
    // The signature name is the scanner's own word: it stays in the log, out of the answer to the caller.
    expect(error.message).toContain('antivirus_scan: infected');
    expect(error.message).not.toMatch(/eicar|signature/iu);
    expect(error.message).not.toContain('filename_validation');
    // The signature name stays out of the machine field.
    expect(error.reasonCodes).toEqual(['antivirus_scan']);
  });

  it('names every failed check and its reason without detail, in order, once', () => {
    const error = refusal({
      passed: false,
      antivirusUnavailable: false,
      checks: [
        { name: 'filename_validation', passed: false, reason: 'dangerous_extension: .exe' },
        { name: 'magic_bytes', passed: false, reason: 'mime_magic_mismatch: declared image/png' },
        { name: 'zip_bomb_detection', passed: true, reason: 'archive_ok' },
        { name: 'antivirus_scan', passed: false, reason: 'unexpected_response: stream: boom' },
      ],
    });
    expect(error.reasonCodes).toEqual([
      'filename_validation',
      'dangerous_extension',
      'magic_bytes',
      'mime_magic_mismatch',
      'antivirus_unexpected_response',
    ]);
  });

  it('gives an unreadable scanner reply its own code, not antivirus_scan, and keeps the reply out of it', () => {
    const error = refusal({
      passed: false,
      antivirusUnavailable: false,
      checks: [
        { name: 'antivirus_scan', passed: false, reason: 'unexpected_response: stream: boom' },
      ],
    });
    expect(error.reasonCodes).toEqual(['antivirus_unexpected_response']);
    expect(error.message).toContain('antivirus_scan: unexpected_response');
    expect(error.message).not.toContain('boom');
    expect(JSON.stringify(error.reasonCodes)).not.toContain('boom');
  });
});
