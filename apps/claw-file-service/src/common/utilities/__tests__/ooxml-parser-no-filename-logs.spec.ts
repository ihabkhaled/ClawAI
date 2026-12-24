// A stored path carries the name the user gave the file, and a file name is personal data (rule 73).

import { Logger } from '@nestjs/common';
import { vi } from 'vitest';

import {
  extractTextFromDocxBounded,
  extractTextFromOpenDocument,
  extractTextFromPptx,
  extractTextFromXlsx,
} from '../ooxml-parser.utility';

describe('the Office text readers', () => {
  afterEach(() => vi.restoreAllMocks());

  it.each([
    ['xlsx', extractTextFromXlsx],
    ['docx', extractTextFromDocxBounded],
    ['pptx', extractTextFromPptx],
    ['odt', extractTextFromOpenDocument],
  ])('%s: never logs the path of the file', async (extension, read) => {
    const lines: string[] = [];
    for (const level of ['log', 'warn', 'error', 'debug'] as const) {
      vi.spyOn(Logger.prototype, level).mockImplementation((message) => void lines.push(message));
    }

    await read(`/data/uploads/1-jane-doe-salary.${extension}`).catch(() => null);

    expect(lines.join('\n')).not.toContain('jane-doe');
  });
});
