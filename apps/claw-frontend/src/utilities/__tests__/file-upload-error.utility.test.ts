import { describe, expect, it } from 'vitest';

import {
  FILE_UPLOAD_CHUNKED_KEYS,
  FILE_UPLOAD_REFUSAL_KEYS,
  FILE_UPLOAD_REJECTED_KEY,
  FILE_UPLOAD_SCANNER_UNAVAILABLE_KEY,
} from '@/constants/file-upload-error.constants';
import { MEDIA_UI_TRANSLATIONS } from '@/lib/i18n/locales/media-ui-translations';
import { ApiClientError } from '@/services/shared/api-client';
import { resolveApiErrorMessage } from '@/utilities/api-error-message.utility';
import {
  fileUploadErrorKey,
  fileUploadErrorKeyFromText,
  localizeUploadErrorText,
} from '@/utilities/file-upload-error.utility';

const SECURITY_PREFIX = 'File rejected by security checks: ';

function refusal(code: string, message: string, status = 422): ApiClientError {
  return new ApiClientError({ message, status, code });
}

/** A 422 the way the file-service now sends it: stable `reasonCodes` next to the unchanged English message. */
function coded(reasonCodes: unknown, message = 'File rejected by security checks'): ApiClientError {
  return new ApiClientError({
    message,
    status: 422,
    code: 'FILE_SECURITY_CHECK_FAILED',
    reasonCodes: reasonCodes as string[],
  });
}

function security(reasons: string): ApiClientError {
  return refusal('FILE_SECURITY_CHECK_FAILED', `${SECURITY_PREFIX}${reasons}`);
}

describe('fileUploadErrorKey', () => {
  it('names a virus verdict as infected, whatever the signature is', () => {
    expect(fileUploadErrorKey(security('antivirus_scan: Win.Test.EICAR_HDB-1'))).toBe(
      'mediaUi.uploadRefusal.infected',
    );
  });

  it('puts the virus verdict ahead of any other failed check', () => {
    expect(
      fileUploadErrorKey(
        security(
          'magic_bytes: mime_magic_mismatch: declared application/pdf; antivirus_scan: Eicar-Signature',
        ),
      ),
    ).toBe('mediaUi.uploadRefusal.infected');
  });

  it('reads an unreachable scanner (also inside a multi-check refusal) as "try again", not as a verdict', () => {
    expect(fileUploadErrorKey(security('antivirus_scan: antivirus_unavailable'))).toBe(
      FILE_UPLOAD_SCANNER_UNAVAILABLE_KEY,
    );
    expect(
      fileUploadErrorKey(
        security(
          'magic_bytes: mime_magic_mismatch: declared image/png; antivirus_scan: antivirus_unavailable',
        ),
      ),
    ).toBe(FILE_UPLOAD_SCANNER_UNAVAILABLE_KEY);
    expect(fileUploadErrorKey(security('antivirus_scan: unexpected_response: ERROR'))).toBe(
      FILE_UPLOAD_SCANNER_UNAVAILABLE_KEY,
    );
  });

  it('maps ANTIVIRUS_UNAVAILABLE (503) to the scanner key', () => {
    expect(fileUploadErrorKey(refusal('ANTIVIRUS_UNAVAILABLE', 'x', 503))).toBe(
      FILE_UPLOAD_SCANNER_UNAVAILABLE_KEY,
    );
  });

  it.each([
    'magic_bytes: mime_magic_mismatch: declared application/pdf',
    'filename_validation: dangerous_extension: exe',
    'filename_validation: double_extension_attack',
  ])('reads "%s" as an unsupported type', (reasons) => {
    expect(fileUploadErrorKey(security(reasons))).toBe('mediaUi.uploadRefusal.unsupportedType');
  });

  it('maps INVALID_MIME_TYPE (400) to the unsupported type key without the allowed-types list', () => {
    const error = refusal(
      'INVALID_MIME_TYPE',
      "MIME type 'x/y' is not allowed. Allowed types: a, b",
      400,
    );
    expect(fileUploadErrorKey(error)).toBe('mediaUi.uploadRefusal.unsupportedType');
  });

  it.each([
    'filename_validation: path_traversal_attempt',
    'zip_bomb_detection: suspicious_archive_pattern',
    'something_new: whatever',
  ])('gives any other refused check ("%s") the generic rejected key', (reasons) => {
    expect(fileUploadErrorKey(security(reasons))).toBe(FILE_UPLOAD_REJECTED_KEY);
  });

  it('never needs the message: a security refusal with no message still reads as rejected', () => {
    expect(fileUploadErrorKey(refusal('FILE_SECURITY_CHECK_FAILED', ''))).toBe(
      FILE_UPLOAD_REJECTED_KEY,
    );
  });

  it('returns null for every other error, so callers keep their own message', () => {
    expect(fileUploadErrorKey(refusal('SOMETHING_ELSE', 'x'))).toBeNull();
    expect(fileUploadErrorKey(new Error('boom'))).toBeNull();
    expect(fileUploadErrorKey(null)).toBeNull();
    expect(fileUploadErrorKey(new ApiClientError({ message: 'x', status: 0 }))).toBeNull();
  });
});

describe('resolveApiErrorMessage for a refused upload', () => {
  const t = (key: string): string => `t:${key}`;

  it('shows the localized infected sentence and none of the backend English or the signature', () => {
    const error = security('antivirus_scan: Win.Test.EICAR_HDB-1');
    const message = resolveApiErrorMessage(error, t, 'fallback');
    expect(message).toBe('t:mediaUi.uploadRefusal.infected');
    expect(message).not.toContain('EICAR');
  });

  it('shows the localized unsupported sentence for a refused MIME type', () => {
    const error = refusal('INVALID_MIME_TYPE', "MIME type 'x/y' is not allowed", 400);
    expect(resolveApiErrorMessage(error, t, 'fallback')).toBe(
      't:mediaUi.uploadRefusal.unsupportedType',
    );
  });

  it('still shows the scanner-restarting sentence for ANTIVIRUS_UNAVAILABLE', () => {
    const error = refusal('ANTIVIRUS_UNAVAILABLE', 'x', 503);
    expect(resolveApiErrorMessage(error, t, 'fallback')).toBe('t:files.antivirusUnavailable');
  });
});

describe('fileUploadErrorKey from reasonCodes (ADR-262)', () => {
  it('reads an antivirus verdict from the code, with no signature in the text', () => {
    expect(fileUploadErrorKey(coded(['antivirus_scan']))).toBe('mediaUi.uploadRefusal.infected');
    expect(fileUploadErrorKey(coded(['antivirus_scan'], ''))).toBe(
      'mediaUi.uploadRefusal.infected',
    );
  });

  it.each([
    [['filename_validation', 'dangerous_extension']],
    [['filename_validation', 'double_extension_attack']],
    [['magic_bytes', 'mime_magic_mismatch']],
  ])('reads %j as an unsupported type', (codes) => {
    expect(fileUploadErrorKey(coded(codes))).toBe('mediaUi.uploadRefusal.unsupportedType');
  });

  it.each([
    [['filename_validation', 'invalid_characters']],
    [['filename_validation', 'path_traversal_attempt']],
    [['zip_bomb_detection', 'suspicious_archive_pattern']],
    [['something_new']],
  ])('gives %j the generic rejected key', (codes) => {
    expect(fileUploadErrorKey(coded(codes))).toBe(FILE_UPLOAD_REJECTED_KEY);
  });

  it('puts the virus verdict ahead of an unsupported type', () => {
    expect(
      fileUploadErrorKey(coded(['magic_bytes', 'mime_magic_mismatch', 'antivirus_scan'])),
    ).toBe('mediaUi.uploadRefusal.infected');
  });

  it('reads the scanner-down code as "try again"', () => {
    expect(fileUploadErrorKey(coded(['antivirus_unavailable']))).toBe(
      FILE_UPLOAD_SCANNER_UNAVAILABLE_KEY,
    );
    expect(
      fileUploadErrorKey(
        new ApiClientError({
          message: 'x',
          status: 503,
          code: 'ANTIVIRUS_UNAVAILABLE',
          reasonCodes: ['antivirus_unavailable'],
        }),
      ),
    ).toBe(FILE_UPLOAD_SCANNER_UNAVAILABLE_KEY);
  });

  it('reads the unexpected-reply code as "try again", alone and in a mixed list (scanner outcome wins)', () => {
    expect(fileUploadErrorKey(coded(['antivirus_unexpected_response']))).toBe(
      FILE_UPLOAD_SCANNER_UNAVAILABLE_KEY,
    );
    expect(
      fileUploadErrorKey(
        coded(['magic_bytes', 'mime_magic_mismatch', 'antivirus_unexpected_response']),
      ),
    ).toBe(FILE_UPLOAD_SCANNER_UNAVAILABLE_KEY);
    expect(
      fileUploadErrorKey(coded(['filename_validation', 'antivirus_unexpected_response'])),
    ).toBe(FILE_UPLOAD_SCANNER_UNAVAILABLE_KEY);
  });

  it('keeps "try again" when the antivirus code rides with another failed check and the scanner did not answer', () => {
    // The code carries the check name only, so the scanner's own non-verdict is read from the message.
    expect(
      fileUploadErrorKey(
        coded(
          ['magic_bytes', 'mime_magic_mismatch', 'antivirus_scan'],
          `${SECURITY_PREFIX}magic_bytes: mime_magic_mismatch: declared image/png; antivirus_scan: antivirus_unavailable`,
        ),
      ),
    ).toBe(FILE_UPLOAD_SCANNER_UNAVAILABLE_KEY);
    expect(
      fileUploadErrorKey(
        coded(['antivirus_scan'], `${SECURITY_PREFIX}antivirus_scan: unexpected_response: ERROR`),
      ),
    ).toBe(FILE_UPLOAD_SCANNER_UNAVAILABLE_KEY);
  });

  it('trusts the codes over the text: a misleading message does not change the answer', () => {
    expect(
      fileUploadErrorKey(
        coded(['filename_validation', 'invalid_characters'], `${SECURITY_PREFIX}magic_bytes: x`),
      ),
    ).toBe(FILE_UPLOAD_REJECTED_KEY);
  });

  it.each([[undefined], [[]], ['antivirus_scan'], [[1, null]], [{ 0: 'antivirus_scan' }]])(
    'falls back to the message text when reasonCodes is %j (an older backend)',
    (codes) => {
      expect(
        fileUploadErrorKey(coded(codes, `${SECURITY_PREFIX}antivirus_scan: Win.Test.EICAR_HDB-1`)),
      ).toBe('mediaUi.uploadRefusal.infected');
      expect(
        fileUploadErrorKey(coded(codes, `${SECURITY_PREFIX}magic_bytes: mime_magic_mismatch`)),
      ).toBe('mediaUi.uploadRefusal.unsupportedType');
      expect(fileUploadErrorKey(coded(codes, `${SECURITY_PREFIX}whatever_new: x`))).toBe(
        FILE_UPLOAD_REJECTED_KEY,
      );
    },
  );

  it('ignores a non-string entry among real codes', () => {
    expect(fileUploadErrorKey(coded([7, 'dangerous_extension']))).toBe(
      'mediaUi.uploadRefusal.unsupportedType',
    );
  });

  it('never lets the signature or the backend text reach the screen', () => {
    const t = (key: string): string => `t:${key}`;
    const error = coded(
      ['antivirus_scan'],
      `${SECURITY_PREFIX}antivirus_scan: Win.Test.EICAR_HDB-1`,
    );
    expect(resolveApiErrorMessage(error, t, 'fallback')).toBe('t:mediaUi.uploadRefusal.infected');
  });
});

describe('the chunked upload codes', () => {
  const t = (key: string): string => `t:${key}`;

  it.each([
    ['CHUNKED_UPLOAD_EXCEEDS_DECLARED_SIZE', 413, FILE_UPLOAD_CHUNKED_KEYS.exceedsDeclaredSize],
    ['CHUNKED_UPLOAD_TOO_MANY_SESSIONS', 429, FILE_UPLOAD_CHUNKED_KEYS.tooManySessions],
  ])('maps %s (%i) to its own translated sentence, never the server text', (code, status, key) => {
    const error = refusal(code, 'The chunks are larger than the size this upload declared', status);
    expect(fileUploadErrorKey(error)).toBe(key);
    expect(resolveApiErrorMessage(error, t, 'fallback')).toBe(`t:${key}`);
  });

  it('keeps the rate-limit text for a 429 that is not this code', () => {
    expect(fileUploadErrorKey(refusal('RATE_LIMITED', 'x', 429))).toBeNull();
  });

  it('does not map the internal-only SCAN_PAYLOAD_TOO_LARGE', () => {
    expect(fileUploadErrorKey(refusal('SCAN_PAYLOAD_TOO_LARGE', 'x', 413))).toBeNull();
  });
});

describe('chunked upload copy', () => {
  it('has a real sentence in all 13 locales, English only in en, naming no host', () => {
    const english = MEDIA_UI_TRANSLATIONS.en.uploadRefusal as Record<string, string>;
    for (const [locale, dictionary] of Object.entries(MEDIA_UI_TRANSLATIONS)) {
      const copy = dictionary.uploadRefusal as Record<string, string>;
      for (const key of Object.values(FILE_UPLOAD_CHUNKED_KEYS)) {
        const leaf = key.split('.').at(-1) ?? '';
        expect(copy[leaf], `${locale}.${leaf}`).toBeTruthy();
        expect(copy[leaf], `${locale}.${leaf} names a host`).not.toMatch(
          /clamd|clamav|\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3}|localhost|:\d{4}/iu,
        );
        if (locale !== 'en') {
          expect(copy[leaf], `${locale}.${leaf} is English`).not.toBe(english[leaf]);
        }
      }
    }
  });
});

describe('upload refusal copy', () => {
  const keys = Object.values(FILE_UPLOAD_REFUSAL_KEYS);

  it('has a real, host-free sentence in all 13 locales (not the English one outside en)', () => {
    const english = MEDIA_UI_TRANSLATIONS.en.uploadRefusal as Record<string, string>;
    for (const [locale, dictionary] of Object.entries(MEDIA_UI_TRANSLATIONS)) {
      const copy = dictionary.uploadRefusal as Record<string, string>;
      for (const key of keys) {
        const leaf = key.split('.').at(-1) ?? '';
        expect(copy[leaf], `${locale}.${leaf}`).toBeTruthy();
        expect(copy[leaf], `${locale}.${leaf} names a host`).not.toMatch(
          /clamd|clamav|\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3}|localhost|:\d{4}/iu,
        );
        if (locale !== 'en') {
          expect(copy[leaf], `${locale}.${leaf} is English`).not.toBe(english[leaf]);
        }
      }
    }
  });
});

describe('fileUploadErrorKeyFromText', () => {
  it('reads the code a failed workspace upload action starts its message with', () => {
    expect(
      fileUploadErrorKeyFromText(
        'FILE_SECURITY_CHECK_FAILED: the file was refused by the security scan and nothing was sent',
      ),
    ).toBe(FILE_UPLOAD_REJECTED_KEY);
    expect(
      fileUploadErrorKeyFromText('ANTIVIRUS_UNAVAILABLE (503): the security scan could not run'),
    ).toBe(FILE_UPLOAD_SCANNER_UNAVAILABLE_KEY);
  });

  it('returns null for text that does not start with an upload code', () => {
    expect(fileUploadErrorKeyFromText('Drive quota exceeded')).toBeNull();
    expect(fileUploadErrorKeyFromText('the ANTIVIRUS_UNAVAILABLE word later on')).toBeNull();
    expect(fileUploadErrorKeyFromText('')).toBeNull();
    expect(fileUploadErrorKeyFromText(null)).toBeNull();
  });
});

describe('localizeUploadErrorText', () => {
  const t = (key: string): string => `t:${key}`;

  it('translates an upload code and leaves every other text alone', () => {
    expect(localizeUploadErrorText('ANTIVIRUS_UNAVAILABLE (503): x', t)).toBe(
      't:files.antivirusUnavailable',
    );
    expect(localizeUploadErrorText('Drive quota exceeded', t)).toBe('Drive quota exceeded');
  });
});
