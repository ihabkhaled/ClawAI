import { uploadFileSchema } from '../upload-file.dto';
import { AUDIO_MIME_TYPES } from '../../types/files.types';

describe('uploadFileSchema audio MIME types', () => {
  it.each([...AUDIO_MIME_TYPES])('accepts the audio MIME type %s', (mimeType) => {
    expect(uploadFileSchema.parse({ filename: 'note.bin', mimeType, sizeBytes: 3 })).toEqual({
      filename: 'note.bin',
      mimeType,
      sizeBytes: 3,
    });
  });

  // Which types are accepted is FilesService's rule (INVALID_MIME_TYPE, proved on the real routes in
  // __tests__/disallowed-type-routes.spec.ts), so the schema only bounds the text.
  it.each(['', 'a'.repeat(101)])('rejects the MIME type text "%s"', (mimeType) => {
    expect(() =>
      uploadFileSchema.parse({ filename: 'note.bin', mimeType, sizeBytes: 3 }),
    ).toThrow();
  });
});

describe('uploadFileSchema purpose', () => {
  const mask = { filename: 'mask-photo.png', mimeType: 'image/png', sizeBytes: 3 };

  it('accepts a PNG mask and keeps the purpose', () => {
    expect(uploadFileSchema.parse({ ...mask, purpose: 'IMAGE_MASK' }).purpose).toBe('IMAGE_MASK');
  });

  it('leaves the purpose out for an ordinary upload', () => {
    expect(uploadFileSchema.parse(mask).purpose).toBeUndefined();
  });

  it.each([
    ['a mask that is not a PNG', { purpose: 'IMAGE_MASK', mimeType: 'application/pdf' }],
    ['a mask over 4 MB', { purpose: 'IMAGE_MASK', sizeBytes: 4 * 1024 * 1024 + 1 }],
    ['an unknown purpose', { purpose: 'HIDDEN' }],
  ])('refuses %s', (_label, extra) => {
    expect(() => uploadFileSchema.parse({ ...mask, ...extra })).toThrow();
  });
});
