import { SCAN_ONLY_MAX_BASE64_LENGTH } from '../../constants/byte-scan.constants';
import { scanFileSchema } from '../scan-file.dto';
import { storeImageSchema } from '../store-image.dto';

describe('scanFileSchema (POST /internal/files/scan, ADR-262)', () => {
  const ok = { filename: 'a.txt', mimeType: 'text/plain', contentBase64: 'aGk=' };

  it('takes the contract and nothing else', () => {
    expect(scanFileSchema.safeParse(ok).success).toBe(true);
    expect(scanFileSchema.safeParse({ ...ok, extra: true }).success).toBe(false);
    expect(scanFileSchema.safeParse({ filename: 'a.txt', mimeType: 'text/plain' }).success).toBe(
      false,
    );
  });

  it('bounds the name and the type; the 15 MB size is judged by the service (413), not here', () => {
    expect(scanFileSchema.safeParse({ ...ok, filename: '' }).success).toBe(false);
    expect(scanFileSchema.safeParse({ ...ok, filename: 'x'.repeat(256) }).success).toBe(false);
    expect(scanFileSchema.safeParse({ ...ok, mimeType: 'm'.repeat(128) }).success).toBe(false);
    expect(scanFileSchema.safeParse({ ...ok, contentBase64: '' }).success).toBe(false);
    // 15 MB decoded, as documented.
    expect((SCAN_ONLY_MAX_BASE64_LENGTH / 4) * 3).toBe(15_000_000);
  });
});

describe('storeImageSchema (POST /internal/files/store-image)', () => {
  const ok = { userId: 'u1', filename: 'a.png', mimeType: 'image/png', base64Data: 'aGk=' };

  it('accepts what image-service and file-generation send', () => {
    expect(storeImageSchema.safeParse(ok).success).toBe(true);
  });

  it('refuses a missing or empty field and an oversized body', () => {
    for (const field of Object.keys(ok)) {
      expect(storeImageSchema.safeParse({ ...ok, [field]: undefined }).success).toBe(false);
      expect(storeImageSchema.safeParse({ ...ok, [field]: '' }).success).toBe(false);
    }
    expect(storeImageSchema.safeParse({ ...ok, filename: 'x'.repeat(256) }).success).toBe(false);
    expect(storeImageSchema.safeParse({ ...ok, userId: 7 }).success).toBe(false);
    expect(storeImageSchema.safeParse({ ...ok, base64Data: 'A'.repeat(69_905_069) }).success).toBe(
      false,
    );
  });
});
