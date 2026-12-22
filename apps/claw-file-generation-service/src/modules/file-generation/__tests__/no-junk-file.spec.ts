import { describe, expect, it } from 'vitest';

import { generateFileSchema } from '../dto/generate-file.dto';
import { FileExecutionManager } from '../managers/file-execution.manager';

const valid = { format: 'TXT', provider: 'OLLAMA', model: 'm', userId: 'u1' };

describe('generateFileSchema: never a file made of the request', () => {
  it.each([
    ['the reported prompt', 'https://a.com/x.png give me this image as png', undefined],
    ['the prompt as a heading', 'make a file', '# Make a file'],
    ['the prompt twice', 'make a file', 'make a file\n\nMake a file!'],
    ['blank content', 'make a file', '  \n  '],
    ['an Arabic echo', 'اعمل ملف عن القمر', 'اعمل ملف عن القمر.'],
  ])('refuses %s', (_label, prompt, content) => {
    const body = { ...valid, prompt, content: content ?? prompt };
    expect(generateFileSchema.safeParse(body).success).toBe(false);
  });

  it.each([
    ['real content', 'make a file about cats', 'Cats sleep a lot.'],
    ['content the request quotes', 'write exactly: hello world', 'hello world'],
    ['symbols only', 'draw a box', '+--+\n+--+'],
    ['a quote with much added', 'poem', 'Poem\n\nThe sea is wide and very blue.'],
  ])('accepts %s', (_label, prompt, content) => {
    expect(generateFileSchema.safeParse({ ...valid, prompt, content }).success).toBe(true);
  });
});

describe('FileExecutionManager.convert', () => {
  it.each(['PNG', 'MP3', 'EXE', ''])(
    'refuses "%s" and never writes .txt instead',
    async (format) => {
      await expect(new FileExecutionManager().convert('text', format)).rejects.toMatchObject({
        code: 'UNSUPPORTED_FILE_FORMAT',
      });
    },
  );
});
