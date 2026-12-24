import { describe, expect, it } from 'vitest';

import { readFileReplyText } from '@/utilities/file-reply-text.utility';

const GENERATED = { type: 'file_generation', generationId: 'g1' };

describe('readFileReplyText', () => {
  it.each([
    ['a file turn', { fileTurn: {} }],
    ['a delivered link', { linkFile: { code: 'DELIVERED' } }],
    ['a conversion', { fileTransform: { results: [{ ok: true }] } }],
    ['a file being written', GENERATED],
  ])('is the text of %s', (_name, metadata) => {
    expect(readFileReplyText(metadata, ' Here is a.pdf. ')).toBe('Here is a.pdf.');
  });

  it('leaves every other answer to its own renderer', () => {
    expect(readFileReplyText(null, 'Hello')).toBeNull();
    expect(readFileReplyText({ type: 'image_generation' }, 'a cat')).toBeNull();
    expect(readFileReplyText({ fileIds: ['f1'] }, 'About your file')).toBeNull();
  });

  it('keeps a list of names in reading order in a right-to-left sentence only', () => {
    expect(readFileReplyText({ fileTurn: {} }, 'تفضل ملفين: a.pdf, b.pdf.')).toBe(
      'تفضل ملفين: a.pdf, \u200Fb.pdf.',
    );
    expect(readFileReplyText({ fileTurn: {} }, 'Here are 2 files: a.pdf, b.pdf.')).toBe(
      'Here are 2 files: a.pdf, b.pdf.',
    );
  });

  it('drops the English placeholder older messages stored, and keeps a note after it', () => {
    expect(readFileReplyText(GENERATED, 'Generating pdf file...')).toBeNull();
    expect(readFileReplyText(GENERATED, 'Generating txt file... Saved as text.')).toBe(
      'Saved as text.',
    );
  });
});
