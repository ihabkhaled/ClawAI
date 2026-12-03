import { describe, expect, it } from 'vitest';

import { toSafePreviewBlob } from '@/utilities/safe-preview-blob.utility';

// G4 (2026-12-03): "View" opens a blob: URL in a new tab, and a blob: URL belongs to OUR origin. A blob typed
// image/svg+xml or text/html therefore runs its script as the app. The type is rewritten before the URL is made.
describe('toSafePreviewBlob', () => {
  it.each([
    ['image/png', 'image/png'],
    ['image/jpeg', 'image/jpeg'],
    ['image/gif', 'image/gif'],
    ['image/webp', 'image/webp'],
    ['application/pdf', 'application/pdf'],
    ['image/avif', 'image/avif'],
    ['image/bmp', 'image/bmp'],
    ['audio/mpeg', 'audio/mpeg'],
    ['audio/webm;codecs=opus', 'audio/webm'],
    ['video/mp4', 'video/mp4'],
    ['video/quicktime', 'video/quicktime'],
    ['IMAGE/PNG; charset=binary', 'image/png'],
  ])('keeps %s as the previewable type %s', (type, expected) => {
    expect(toSafePreviewBlob(new Blob(['x'], { type })).type).toBe(expected);
  });

  it.each([
    'image/svg+xml',
    'IMAGE/SVG+XML',
    'text/html',
    'text/html; charset=utf-8',
    'application/xhtml+xml',
    'application/xml',
    'text/xml',
    'application/javascript',
    'application/svg+xml',
    'multipart/related',
    'image/x-icon',
    'audio/anything+xml',
    'video/anything+xml',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    '',
  ])('never lets %s render on our origin', (type) => {
    const safe = toSafePreviewBlob(new Blob(['<svg onload=alert(1)>'], { type }));
    expect(['text/plain;charset=utf-8', 'application/octet-stream']).toContain(safe.type);
  });

  it('shows text-like files as plain text and everything else as an opaque download', () => {
    const plain = 'text/plain;charset=utf-8';
    expect(toSafePreviewBlob(new Blob(['a'], { type: 'text/html' })).type).toBe(plain);
    expect(toSafePreviewBlob(new Blob(['a'], { type: 'text/markdown' })).type).toBe(plain);
    expect(toSafePreviewBlob(new Blob(['{}'], { type: 'application/json' })).type).toBe(plain);
    expect(toSafePreviewBlob(new Blob(['a'], { type: 'image/svg+xml' })).type).toBe(
      'application/octet-stream',
    );
  });

  // Without a charset the "open in new tab" view of a UTF-8 CSV guesses windows-1252 and garbles Arabic or Hindi.
  it.each(['text/csv;charset=utf-8', 'text/plain', 'application/json'])(
    'says that the text it makes of %s is UTF-8',
    (type) => {
      expect(toSafePreviewBlob(new Blob(['a'], { type })).type).toBe('text/plain;charset=utf-8');
    },
  );

  it('keeps the bytes, whatever the type', async () => {
    const safe = toSafePreviewBlob(new Blob(['<svg onload=alert(1)>'], { type: 'image/svg+xml' }));
    expect(await safe.text()).toBe('<svg onload=alert(1)>');
  });

  it('hands back the very same blob when its type is already safe', () => {
    const blob = new Blob(['x'], { type: 'image/png' });
    expect(toSafePreviewBlob(blob)).toBe(blob);
  });
});
