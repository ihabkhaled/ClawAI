import { completeChunkedUploadSchema } from '../chunked-upload.dto';

describe('completeChunkedUploadSchema', () => {
  it('accepts a request with no body', () => {
    expect(completeChunkedUploadSchema.parse(undefined)).toEqual({});
  });

  it('keeps well-formed hints', () => {
    const body = { sttLanguageHint: 'es-MX', sttContext: 'precio del oro' };
    expect(completeChunkedUploadSchema.parse(body)).toEqual(body);
  });

  it('refuses an oversized language tag or context', () => {
    expect(completeChunkedUploadSchema.safeParse({ sttLanguageHint: 'a'.repeat(36) }).success).toBe(
      false,
    );
    expect(completeChunkedUploadSchema.safeParse({ sttContext: 'a'.repeat(2401) }).success).toBe(
      false,
    );
  });
});
