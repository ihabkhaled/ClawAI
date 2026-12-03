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
