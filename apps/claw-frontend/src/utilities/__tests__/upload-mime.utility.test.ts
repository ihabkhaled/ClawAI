import { readFileSync } from 'node:fs';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { resolveUploadMimeType } from '@/utilities/upload-mime.utility';

/** The server's own list of accepted types: a label that is not in it is refused. */
const FILE_SERVICE_TYPES = readFileSync(
  path.resolve(__dirname, '../../../../claw-file-service/src/modules/files/types/files.types.ts'),
  'utf8',
);

const named = (name: string, type = ''): Pick<File, 'name' | 'type'> => ({ name, type });

describe('resolveUploadMimeType', () => {
  it.each([
    ['IMG_0001.HEIC', 'image/heic'],
    ['IMG_0001.heif', 'image/heif'],
    ['burst.heics', 'image/heic-sequence'],
    ['burst.heifs', 'image/heif-sequence'],
    ['pic.avif', 'image/avif'],
    ['scan.TIFF', 'image/tiff'],
    ['scan.tif', 'image/tiff'],
    ['paint.bmp', 'image/bmp'],
    ['movie.mkv', 'video/x-matroska'],
    ['clip.3gp', 'video/3gpp'],
    ['clip.3g2', 'video/3gpp2'],
    ['clip.m4v', 'video/x-m4v'],
    ['raw.hevc', 'video/hevc'],
    ['raw.h265', 'video/h265'],
    ['raw.265', 'video/h265'],
  ])('labels an unlabelled %s as %s', (name, expected) => {
    expect(resolveUploadMimeType(named(name))).toBe(expected);
    expect(resolveUploadMimeType(named(name, 'application/octet-stream'))).toBe(expected);
  });

  // An unlabelled one is stored as octet-stream, and chat never hands its text to the model.
  it.each([
    ['report.odt', 'application/vnd.oasis.opendocument.text'],
    ['budget.ODS', 'application/vnd.oasis.opendocument.spreadsheet'],
    ['deck.odp', 'application/vnd.oasis.opendocument.presentation'],
    ['book.epub', 'application/epub+zip'],
    ['table.parquet', 'application/vnd.apache.parquet'],
    ['trip.ics', 'text/calendar'],
    ['ali.vcf', 'text/vcard'],
    ['movie.vtt', 'text/vtt'],
    ['movie.srt', 'application/x-subrip'],
    ['work.ipynb', 'application/x-ipynb+json'],
    ['voice.opus', 'audio/opus'],
    ['part.stl', 'model/stl'],
  ])('labels an unlabelled %s as a type file-service takes', (name, expected) => {
    expect(resolveUploadMimeType(named(name))).toBe(expected);
    expect(resolveUploadMimeType(named(name, 'application/octet-stream'))).toBe(expected);
    expect(FILE_SERVICE_TYPES).toContain(`'${expected}'`);
  });

  it.each([
    ['ali.vcf', 'text/x-vcard', 'text/vcard'],
    ['ali.vcf', 'text/directory', 'text/vcard'],
    ['movie.srt', 'text/srt', 'application/x-subrip'],
    ['movie.srt', 'application/x-srt', 'application/x-subrip'],
    ['table.parquet', 'application/x-parquet', 'application/vnd.apache.parquet'],
    ['part.stl', 'application/vnd.ms-pki.stl', 'model/stl'],
    ['movie.mkv', 'video/matroska', 'video/x-matroska'],
  ])('renames the label some systems give %s (%s), which would be refused', (name, sent, label) => {
    expect(FILE_SERVICE_TYPES).not.toContain(`'${sent}'`);
    expect(resolveUploadMimeType(named(name, sent))).toBe(label);
  });

  it('keeps the label the browser gave', () => {
    expect(resolveUploadMimeType(named('IMG_0001.heic', 'image/heic'))).toBe('image/heic');
    expect(resolveUploadMimeType(named('weird.heic', 'image/jpeg'))).toBe('image/jpeg');
    expect(resolveUploadMimeType(named('notes.txt', 'text/plain'))).toBe('text/plain');
  });

  it('falls back to the generic type for an extension it does not know, or none', () => {
    expect(resolveUploadMimeType(named('data.xyz'))).toBe('application/octet-stream');
    expect(resolveUploadMimeType(named('Makefile'))).toBe('application/octet-stream');
    expect(resolveUploadMimeType(named('.heic'))).toBe('image/heic');
    expect(resolveUploadMimeType(named('trailing.'))).toBe('application/octet-stream');
  });
});
