import { describe, expect, it, vi } from 'vitest';

import { FILE_TURN_REPLIES } from '../../../file-turn/constants/file-turn-replies.constants';
import { LINK_FILE_REPLIES } from '../../constants/link-file-replies.constants';
import { FileGenerationDispatchManager } from '../file-generation-dispatch.manager';

// The bug seen live: the writer answered with the request itself and a 168-byte .txt of it was made.
const REPORTED =
  'https://claw-ai.co/_next/image?url=%2Fclaw-hero.png&w=640&q=75 give me this image as png';

function setup(writerContent: string) {
  const access = {
    reserveFeature: vi.fn().mockResolvedValue({ allowed: true, reservationId: 'r1' }),
    settleFeature: vi.fn(),
    allowedAutomaticModels: async (_userId: string, models: unknown[]) => models,
  };
  const callProvider = vi.fn().mockResolvedValue({
    content: writerContent,
    provider: 'OLLAMA',
    model: 'm',
    latencyMs: 1,
    usedFallback: false,
  });
  const generate = vi.fn().mockResolvedValue('gen-1');
  const manager = new FileGenerationDispatchManager(
    { log: vi.fn(), warn: vi.fn(), debug: vi.fn(), error: vi.fn() } as never,
    access as never,
    { resolve: vi.fn().mockResolvedValue([{ provider: 'OLLAMA', model: 'm' }]) } as never,
    undefined,
    callProvider,
    { generate } as never,
  );
  const run = (prompt: string, intentFormat?: string) =>
    manager.callFileGenerationService(
      {
        userId: 'u1',
        threadMessages: [{ role: 'USER', content: prompt }],
        memories: [],
        ...(intentFormat === undefined
          ? {}
          : {
              turnIntent: {
                kind: 'FILE',
                source: 'MODEL',
                confidence: 1,
                fileFormat: intentFormat,
              },
            }),
      } as never,
      Date.now(),
      false,
    );
  return { run, access, callProvider, generate };
}

describe('FileGenerationDispatchManager: no junk file', () => {
  it('the reported turn: a png intent is refused before any model or file', async () => {
    const { run, callProvider, generate, access } = setup('x');

    const response = await run(REPORTED, 'png');

    expect(response.content).toBe(
      LINK_FILE_REPLIES.en.UNSUPPORTED_FORMAT.replace('{format}', 'png'),
    );
    expect(response.fileGenerationId).toBeUndefined();
    expect(access.reserveFeature).not.toHaveBeenCalled();
    expect(callProvider).not.toHaveBeenCalled();
    expect(generate).not.toHaveBeenCalled();
  });

  it.each([
    ['the request itself', 'make me a file about cats', 'make me a file about cats'],
    ['the request as a heading', 'make me a file about cats', '# Make me a file about cats'],
    ['the request twice', 'make me a file', 'Make me a file\n\nmake me a file.'],
    ['nothing', 'make me a file', '   '],
    ['only reasoning', 'make me a file', '<think>what should I write</think>'],
    ['an Arabic echo', 'اعمل ملف عن القمر', 'اعمل ملف عن القمر'],
    ['a Chinese echo', '做一个关于月亮的文件', '做一个关于月亮的文件。'],
  ])('%s as content makes no file and returns the allowance', async (_label, prompt, content) => {
    const { run, generate, access } = setup(content);

    const response = await run(prompt);

    expect(generate).not.toHaveBeenCalled();
    expect(response.fileGenerationId).toBeUndefined();
    expect(access.settleFeature).toHaveBeenCalledWith('r1', 'RELEASE', {
      reason: 'HANDED_OVER',
      code: 'NO_CONTENT',
    });
    expect(access.settleFeature).not.toHaveBeenCalledWith('r1', 'CONSUME');
  });

  it('passes on the reason when the writer says it cannot, in the user language', async () => {
    const { run, generate } = setup('NO_FILE_CONTENT: لم أستلم الصفحة.');

    const response = await run('اعمل ملف pdf من هذه الصفحة');

    expect(generate).not.toHaveBeenCalled();
    expect(response.content).toBe(
      LINK_FILE_REPLIES.ar.CANNOT_WRITE.replace('{reason}', 'لم أستلم الصفحة.'),
    );
  });

  it.each([
    ['real text', 'make a txt about cats', 'Cats sleep for most of the day.'],
    ['text the request quotes', 'a txt containing exactly: hello world', 'hello world'],
    ['a drawing in symbols', 'make a txt with a box', '+--+\n|  |\n+--+'],
    ['content that quotes the request and adds to it', 'poem', 'Poem\n\nThe sea is wide and blue.'],
  ])('still makes the file for %s', async (_label, prompt, content) => {
    const { run, generate } = setup(content);

    const response = await run(prompt);

    expect(generate).toHaveBeenCalledOnce();
    expect(response.fileGenerationId).toBe('gen-1');
  });

  it.each([
    ['make a txt about cats', 'en'],
    ['اعمل ملف txt عن القطط', 'ar'],
  ] as const)(
    'says in the user language that the service is away, and calls it no failure of the user: %s',
    async (prompt, locale) => {
      const { run, generate, access } = setup('Cats sleep for most of the day.');
      generate.mockRejectedValue(new Error('ECONNREFUSED'));

      const response = await run(prompt);

      expect(response.content).toBe(FILE_TURN_REPLIES[locale].unavailable);
      expect(response.fileGenerationId).toBeUndefined();
      expect(access.settleFeature).toHaveBeenCalledExactlyOnceWith('r1', 'RELEASE', {
        reason: 'BUSY',
      });
    },
  );

  it('says when the .txt was its own choice', async () => {
    const { run } = setup('A short list.');
    const response = await run('make me a file listing fruits');
    expect(response.content).toBe(`Generating txt file... ${LINK_FILE_REPLIES.en.DEFAULT_AS_TEXT}`);
  });

  it('writes py into .txt and says so', async () => {
    const { run, generate } = setup('print(1)');
    const response = await run('write the script', 'py');
    expect(generate).toHaveBeenCalledWith(expect.objectContaining({ format: 'TXT' }));
    expect(response.content).toContain(
      LINK_FILE_REPLIES.en.NAMED_AS_TEXT.replace('{format}', 'py'),
    );
  });
});
