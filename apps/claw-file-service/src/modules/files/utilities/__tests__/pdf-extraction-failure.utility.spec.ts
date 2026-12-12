import { describe, expect, it } from 'vitest';

import { PdfExtractionFailureCode } from '../../../../common/enums/pdf-extraction-failure-code.enum';
import {
  describePdfExtractionFailure,
  describeProcessingFailure,
  pdfFailure,
  stripNulCharacters,
} from '../pdf-extraction-failure.utility';

const NUL = String.fromCharCode(0);

describe('stripNulCharacters', () => {
  it('removes every NUL and keeps everything else', () => {
    expect(stripNulCharacters(`a${NUL}b${NUL}${NUL}\nc ${NUL}`)).toBe('ab\nc ');
  });

  it('returns text without a NUL as it was', () => {
    expect(stripNulCharacters('plain text, أحرف عربية, 日本語')).toBe(
      'plain text, أحرف عربية, 日本語',
    );
  });
});

describe('describePdfExtractionFailure', () => {
  it('writes our own refusal as CODE: sentence', () => {
    expect(describePdfExtractionFailure(pdfFailure(PdfExtractionFailureCode.EMPTY))).toBe(
      'PDF_EMPTY: The PDF file is empty (0 bytes).',
    );
  });

  it('never passes a database error through', () => {
    const database = new Error('Database error. Code: `22021`. invalid byte sequence');
    database.name = 'PrismaClientUnknownRequestError';

    expect(describePdfExtractionFailure(database)).toBe(
      'PDF_TEXT_NOT_STORED: The text of this PDF could not be saved.',
    );
  });

  it('writes a password refusal as the code and a fixed sentence, never the library text', () => {
    const locked = new Error('No password given');
    locked.name = 'PasswordException';

    expect(describePdfExtractionFailure(locked)).toBe(
      'PDF_PASSWORD_PROTECTED: The PDF is password protected, so its text cannot be read.',
    );
    expect(describeProcessingFailure(locked, true)).toMatch(/^PDF_PASSWORD_PROTECTED: /u);
    expect(describeProcessingFailure(locked, false)).toBe('No password given');
  });

  it('keeps any other sentence, without a NUL, and survives a value that is not an Error', () => {
    expect(describePdfExtractionFailure(new Error(`Invalid${NUL} PDF structure.`))).toBe(
      'Invalid PDF structure.',
    );
    expect(describePdfExtractionFailure('boom')).toBe('Unknown processing error');
  });
});

describe('describeProcessingFailure', () => {
  it('leaves every file type but a PDF with its own message, database words included', () => {
    const database = new Error('Invalid `prisma.fileChunk.createMany()` invocation');
    database.name = 'PrismaClientKnownRequestError';

    expect(describeProcessingFailure(database, false)).toBe(database.message);
    expect(describeProcessingFailure('boom', false)).toBe('Unknown processing error');
    expect(describeProcessingFailure(database, true)).toMatch(/^PDF_TEXT_NOT_STORED: /u);
  });
});
