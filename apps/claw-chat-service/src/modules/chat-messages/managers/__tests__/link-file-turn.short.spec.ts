import { describe, expect, it, vi } from 'vitest';
import {
  type DeliverFileResponse,
  LinkFileFormat as Format,
  LinkFileResultCode,
} from '@claw/shared-types';

import { type ChatMessage, MessageRole } from '../../../../generated/prisma';
import { LINK_FILE_REPLIES } from '../../constants/link-file-replies.constants';
import { parseLinkPlan } from '../../utilities/link-file-planner.utility';
import { LinkFileTurnManager } from '../link-file-turn.manager';

// People write one to four words. These cases prove that such a message REACHES the planner model
// with the right thing to act on, and that its answer becomes the right request. The planner is
// faked: what a live model answers for each phrase is not proven here.

type Context =
  | 'link-now'
  | 'file-now'
  | 'earlier-link'
  | 'earlier-upload'
  | 'earlier-delivery'
  | 'earlier-picture'
  | 'earlier-document'
  | 'nothing';

const LINK = 'https://example.com/photo.jpg';

const message = (
  role: MessageRole,
  content: string,
  metadata: Record<string, unknown> | null = null,
): ChatMessage => ({ id: content, role, content, metadata }) as unknown as ChatMessage;

const EARLIER: Readonly<Record<string, ChatMessage>> = {
  'earlier-link': message(MessageRole.USER, `${LINK} look at this`),
  'earlier-upload': message(MessageRole.USER, 'my holiday', { fileIds: ['up-1'] }),
  'earlier-delivery': message(MessageRole.ASSISTANT, 'Here is a.png', {
    deliveredFileIds: ['del-1'],
  }),
  'earlier-picture': message(MessageRole.ASSISTANT, 'A cat', {
    type: 'image_generation',
    generationId: 'img-1',
  }),
  'earlier-document': message(MessageRole.ASSISTANT, 'Your report', {
    type: 'file_generation',
    generationId: 'doc-1',
  }),
};

/** What file-service is told to read, per context. */
const SOURCE: Readonly<Record<string, Record<string, string>>> = {
  'link-now': { url: LINK },
  'file-now': { fileId: 'att-1' },
  'earlier-link': { url: LINK },
  'earlier-upload': { fileId: 'up-1' },
  'earlier-delivery': { fileId: 'del-1' },
  'earlier-picture': { fileId: 'gen-img-1' },
  'earlier-document': { fileId: 'gen-doc-1' },
};

const done: DeliverFileResponse = {
  code: LinkFileResultCode.DELIVERED,
  sourceName: 'a.jpg',
  output: { fileId: 'out', filename: 'a.png', mimeType: 'image/png', sizeBytes: 1 },
};

async function run(
  text: string,
  context: Context,
  plan: Record<string, unknown> | null,
  options: { generation?: boolean; result?: DeliverFileResponse; owned?: boolean } = {},
) {
  const deliver = vi.fn().mockResolvedValue(options.result ?? done);
  const prompts: string[] = [];
  const askPlanner = vi.fn(async (prompt: string) => {
    prompts.push(prompt);
    return plan === null ? null : parseLinkPlan(JSON.stringify(plan));
  });
  const fileIdOf = vi.fn(async (ref: { id: string }) =>
    options.owned === false ? null : `gen-${ref.id}`,
  );
  const manager = new LinkFileTurnManager(
    { deliver } as never,
    { generate: vi.fn() } as never,
    { askPlanner } as never,
    {} as never,
    { fileIdOf } as never,
  );
  const earlier = EARLIER[context];
  const content = context === 'link-now' ? `${LINK} ${text}` : text;
  const latest = message(
    MessageRole.USER,
    content,
    context === 'file-now' ? { fileIds: ['att-1'] } : null,
  );
  const reply = await manager.handle({
    userId: 'u1',
    threadId: 't1',
    messages: earlier === undefined ? [latest] : [earlier, latest],
    isGenerationTurn: options.generation ?? false,
  });
  return { reply, deliver, askPlanner, prompt: prompts.at(0) ?? '' };
}

const DELIVER = (format: string, extra: Record<string, unknown> = {}) => ({
  action: 'DELIVER',
  source: 'LINK',
  format,
  ...extra,
});

type ShortCase = [string, Context, Record<string, unknown>, Format, Record<string, unknown>?];

const SHORT_REQUESTS: ShortCase[] = [
  // English: bare, typo, slang
  ['png please', 'earlier-upload', DELIVER('png'), Format.PNG],
  ['png', 'earlier-picture', DELIVER('png'), Format.PNG],
  ['pdf', 'earlier-document', DELIVER('pdf'), Format.PDF],
  ['pgn plz', 'earlier-link', DELIVER('png'), Format.PNG],
  ['jpg pls', 'earlier-delivery', DELIVER('jpg'), Format.JPG],
  ['gimme', 'link-now', DELIVER('original'), Format.ORIGINAL],
  ['dl this', 'link-now', DELIVER('original'), Format.ORIGINAL],
  ['send it', 'earlier-picture', DELIVER('original'), Format.ORIGINAL],
  ['in word', 'earlier-upload', DELIVER('docx'), Format.DOCX],
  ['wrd pls', 'file-now', DELIVER('docx'), Format.DOCX],
  ['now webp', 'earlier-delivery', DELIVER('webp'), Format.WEBP],
  ['same but jpg', 'earlier-delivery', DELIVER('jpg'), Format.JPG],
  ['zip it', 'file-now', DELIVER('zip'), Format.ZIP],
  ['excel??', 'file-now', DELIVER('xlsx'), Format.XLSX],
  [
    'make it smaller',
    'earlier-picture',
    DELIVER('original', { smaller: true }),
    Format.ORIGINAL,
    { smaller: true },
  ],
  [
    'smaler',
    'earlier-upload',
    DELIVER('original', { smaller: true }),
    Format.ORIGINAL,
    { smaller: true },
  ],
  ['tiny jpg', 'link-now', DELIVER('jpg', { smaller: true }), Format.JPG, { smaller: true }],
  ['800px wide', 'file-now', DELIVER('original', { width: 800 }), Format.ORIGINAL, { width: 800 }],
  [
    '100x100 png',
    'earlier-picture',
    DELIVER('png', { width: 100, height: 100 }),
    Format.PNG,
    { width: 100, height: 100 },
  ],
  // Arabic, Egyptian
  [
    'صغرها',
    'earlier-picture',
    DELIVER('original', { smaller: true }),
    Format.ORIGINAL,
    { smaller: true },
  ],
  [
    'صغّرها شوية',
    'earlier-upload',
    DELIVER('original', { smaller: true }),
    Format.ORIGINAL,
    { smaller: true },
  ],
  ['هاتها png', 'earlier-picture', DELIVER('png'), Format.PNG],
  ['عايزها pdf', 'earlier-document', DELIVER('pdf'), Format.PDF],
  ['وورد', 'earlier-upload', DELIVER('docx'), Format.DOCX],
  ['ابعتها', 'earlier-delivery', DELIVER('original'), Format.ORIGINAL],
  ['نزلها', 'link-now', DELIVER('original'), Format.ORIGINAL],
  ['بي دي اف', 'file-now', DELIVER('pdf'), Format.PDF],
  ['حولها jpg', 'file-now', DELIVER('jpg'), Format.JPG],
  // Franco-Arabic
  [
    'sagharha',
    'earlier-picture',
    DELIVER('original', { smaller: true }),
    Format.ORIGINAL,
    { smaller: true },
  ],
  ['hatha png', 'earlier-upload', DELIVER('png'), Format.PNG],
  // French, German, Spanish, Italian, Portuguese
  ['en png stp', 'earlier-upload', DELIVER('png'), Format.PNG],
  [
    'plus petit',
    'earlier-picture',
    DELIVER('original', { smaller: true }),
    Format.ORIGINAL,
    { smaller: true },
  ],
  ['als pdf', 'earlier-document', DELIVER('pdf'), Format.PDF],
  [
    'kleiner bitte',
    'file-now',
    DELIVER('original', { smaller: true }),
    Format.ORIGINAL,
    { smaller: true },
  ],
  ['en jpg porfa', 'earlier-link', DELIVER('jpg'), Format.JPG],
  [
    'más chica',
    'earlier-delivery',
    DELIVER('original', { smaller: true }),
    Format.ORIGINAL,
    { smaller: true },
  ],
  ['in pdf dai', 'earlier-upload', DELIVER('pdf'), Format.PDF],
  ['manda em png', 'earlier-picture', DELIVER('png'), Format.PNG],
  // Russian, Chinese, Japanese, Hindi, Persian, Thai
  ['в пнг', 'earlier-upload', DELIVER('png'), Format.PNG],
  [
    'поменьше',
    'earlier-picture',
    DELIVER('original', { smaller: true }),
    Format.ORIGINAL,
    { smaller: true },
  ],
  ['要pdf', 'earlier-document', DELIVER('pdf'), Format.PDF],
  ['缩小', 'file-now', DELIVER('original', { smaller: true }), Format.ORIGINAL, { smaller: true }],
  ['pngで', 'earlier-delivery', DELIVER('png'), Format.PNG],
  [
    '小さくして',
    'earlier-picture',
    DELIVER('original', { smaller: true }),
    Format.ORIGINAL,
    { smaller: true },
  ],
  ['png do', 'earlier-upload', DELIVER('png'), Format.PNG],
  [
    'छोटा करो',
    'file-now',
    DELIVER('original', { smaller: true }),
    Format.ORIGINAL,
    { smaller: true },
  ],
  [
    'کوچیکش کن',
    'earlier-picture',
    DELIVER('original', { smaller: true }),
    Format.ORIGINAL,
    { smaller: true },
  ],
  ['ขอ png', 'earlier-link', DELIVER('png'), Format.PNG],
  [
    'ย่อหน่อย',
    'earlier-upload',
    DELIVER('original', { smaller: true }),
    Format.ORIGINAL,
    { smaller: true },
  ],
];

describe('a few words are enough: source, format and size are worked out', () => {
  it.each(SHORT_REQUESTS)('%s (%s)', async (text, context, plan, format, resize) => {
    const { reply, deliver, prompt } = await run(text, context, plan);

    expect(prompt).toContain(
      `MESSAGE: ${JSON.stringify(context === 'link-now' ? `${LINK} ${text}` : text)}`,
    );
    expect(deliver).toHaveBeenCalledOnce();
    expect(deliver.mock.calls.at(0)?.at(0)).toEqual({
      userId: 'u1',
      format,
      ...SOURCE[context],
      // The slot file-service counts the file under.
      reservation: expect.objectContaining({ operationIndex: 0, regenerateCounter: 0 }),
      ...(resize === undefined ? {} : { resize }),
    });
    expect(reply?.metadata['deliveredFileIds']).toEqual(['out']);
  });
});

const SHORT_NEGATIVES: [string, Context][] = [
  ['thanks', 'earlier-picture'],
  ['nice 👍', 'earlier-delivery'],
  ['make the cat smaller', 'earlier-picture'],
  ['what is it?', 'earlier-upload'],
  ['is it png?', 'earlier-link'],
  ['summarize', 'file-now'],
  ['tl;dr', 'link-now'],
  ['شكرا', 'earlier-picture'],
  ['ده ايه؟', 'earlier-upload'],
  ['لخصها', 'file-now'],
  ['merci', 'earlier-delivery'],
  ['was ist das', 'earlier-upload'],
  ['qué es png', 'earlier-link'],
  ['переведи', 'file-now'],
  ['谢谢', 'earlier-picture'],
  ['翻訳して', 'earlier-document'],
  ['hello', 'earlier-link'],
];

describe('a few words that ask for no file', () => {
  it.each(SHORT_NEGATIVES)('%s (%s)', async (text, context) => {
    const { reply, deliver, askPlanner } = await run(text, context, {
      action: 'NONE',
      format: 'original',
    });
    expect(askPlanner).toHaveBeenCalledOnce();
    expect(deliver).not.toHaveBeenCalled();
    expect(reply).toBeNull();
  });
});

describe('with nothing to act on, a few words go straight to the normal pipeline', () => {
  it.each(['png please', 'pdf', 'صغرها', 'make it smaller', 'هاتها mp3', 'send it'])(
    '%s',
    async (text) => {
      const { reply, askPlanner } = await run(text, 'nothing', DELIVER('png'));
      expect(reply).toBeNull();
      expect(askPlanner).not.toHaveBeenCalled();
    },
  );
});

describe('emoji or punctuation alone never costs a model call', () => {
  it.each(['👍', '🙏🙏', '!!!', '...', '❤️ ', '؟', '。'])('%s', async (text) => {
    const { reply, askPlanner } = await run(text, 'earlier-picture', DELIVER('png'));
    expect(reply).toBeNull();
    expect(askPlanner).not.toHaveBeenCalled();
  });

  it.each(['thanks', 'شكرا', 'merci 🙏', '2'])(
    '%s has letters or digits, so the model still reads it: no word list',
    async (text) => {
      const { askPlanner } = await run(text, 'earlier-picture', { action: 'NONE' });
      expect(askPlanner).toHaveBeenCalledOnce();
    },
  );
});

describe('what the deciding model is told', () => {
  it.each([
    ['earlier-picture', 'a picture you made (from earlier in the chat)'],
    ['earlier-document', 'a file you made (from earlier in the chat)'],
    ['earlier-upload', 'a file (from earlier in the chat)'],
    ['earlier-link', 'a web link (from earlier in the chat)'],
    ['file-now', 'a file (in this message)'],
    ['link-now', 'a web link (in this message)'],
  ] as [Context, string][])('%s', async (context, available) => {
    const { prompt } = await run('png', context, { action: 'NONE' });
    expect(prompt).toContain(`Available to act on: ${available}.`);
    expect(prompt).toContain('No particular word is required');
  });

  it('includes the earlier turns, marked when they carry a file', async () => {
    const { prompt } = await run('png', 'earlier-picture', { action: 'NONE' });
    expect(prompt).toContain('EARLIER TURNS: ["ASSISTANT [has a file]: A cat"]');
  });
});

describe('one short question when two readings differ', () => {
  it.each([
    ['en', 'smaller', 'Smaller picture, or a zipped file?'],
    ['ar', 'صغرها', 'تقصد مقاس أصغر ولا ملف مضغوط؟'],
    ['zh', '小一点', '缩小尺寸还是压缩？'],
  ])('%s: asks, makes no file', async (language, text, question) => {
    const { reply, deliver } = await run(text, 'earlier-upload', {
      action: 'ASK',
      question,
      language,
    });
    expect(reply?.response.content).toBe(question);
    expect(reply?.metadata).toEqual({ linkFile: { code: 'ASK', sourceName: '' } });
    expect(deliver).not.toHaveBeenCalled();
  });

  it.each([
    ['a statement posing as a question', 'Done, here is your PNG file.'],
    ['nothing', ''],
  ])('%s is never shown', async (_label, question) => {
    const { reply } = await run('smaller', 'earlier-upload', { action: 'ASK', question });
    expect(reply).toBeNull();
  });
});

describe('defaults are said out loud', () => {
  const en = LINK_FILE_REPLIES.en;

  it('names the file, and says it came from earlier', async () => {
    const { reply } = await run('png', 'earlier-upload', DELIVER('png', { language: 'en' }));
    expect(reply?.response.content).toBe(
      `${en.delivered.replace('{name}', 'a.png')} ${en.fromEarlier}`,
    );
  });

  it('gives the new size of a smaller copy', async () => {
    const { reply } = await run(
      'smaller',
      'file-now',
      DELIVER('original', { smaller: true, language: 'en' }),
      { result: { ...done, output: { ...done.output!, width: 320, height: 240 } } },
    );
    expect(reply?.response.content).toBe(
      `${en.delivered.replace('{name}', 'a.png')} ${en.resized.replace('{size}', '320x240')}`,
    );
  });

  it('says a PDF cannot be made smaller instead of making something else', async () => {
    const { reply } = await run(
      'smaller',
      'file-now',
      DELIVER('original', { smaller: true, language: 'en' }),
      { result: { code: LinkFileResultCode.CANNOT_RESIZE, sourceName: 'a.pdf' } },
    );
    expect(reply?.response.content).toBe(en.CANNOT_RESIZE);
    expect(reply?.metadata['deliveredFileIds']).toBeUndefined();
  });

  it('says a generated picture that is gone is not found', async () => {
    const { reply, deliver } = await run('png', 'earlier-picture', DELIVER('png'), {
      owned: false,
    });
    expect(deliver).not.toHaveBeenCalled();
    expect(reply?.response.content).toBe(en.FILE_NOT_FOUND);
  });
});

describe('هاتها mp3', () => {
  it('is the file itself when the link already is an mp3', async () => {
    const deliver = vi.fn().mockResolvedValue(done);
    const manager = new LinkFileTurnManager(
      { deliver } as never,
      {} as never,
      {
        askPlanner: async () =>
          parseLinkPlan('{"action":"DELIVER","format":"other","formatName":"mp3"}'),
      } as never,
      {} as never,
      {} as never,
    );
    await manager.handle({
      userId: 'u1',
      threadId: 't1',
      messages: [message(MessageRole.USER, 'https://example.com/song.mp3 هاتها mp3')],
      isGenerationTurn: false,
    });
    expect(deliver.mock.calls.at(0)?.at(0)).toMatchObject({ format: Format.ORIGINAL });
  });

  it('is refused plainly when the source is something else: no conversion to mp3 exists', async () => {
    const { reply, deliver } = await run('هاتها mp3', 'earlier-upload', {
      action: 'DELIVER',
      format: 'other',
      formatName: 'mp3',
      language: 'ar',
    });
    expect(deliver).not.toHaveBeenCalled();
    expect(reply?.response.content).toBe(
      LINK_FILE_REPLIES.ar.UNSUPPORTED_FORMAT.replace('{format}', 'mp3'),
    );
  });
});

describe('no planner answers: only a bare type is safe to act on', () => {
  it.each([
    ['png', 'earlier-upload', Format.PNG],
    ['.pdf', 'earlier-document', Format.PDF],
    ['JPG!', 'earlier-picture', Format.JPG],
    ['webp.', 'file-now', Format.WEBP],
  ] as [string, Context, Format][])('%s delivers', async (text, context, format) => {
    const { deliver } = await run(text, context, null);
    expect(deliver.mock.calls.at(0)?.at(0)).toMatchObject({ format, ...SOURCE[context] });
  });

  it.each([
    ['png?', 'earlier-upload'],
    ['png is nice', 'earlier-upload'],
    ['صغرها', 'earlier-picture'],
    ['make it smaller', 'earlier-picture'],
    ['thanks', 'earlier-delivery'],
    ['word', 'earlier-upload'],
  ] as [string, Context][])('%s makes no file', async (text, context) => {
    const { reply, deliver } = await run(text, context, null);
    expect(reply).toBeNull();
    expect(deliver).not.toHaveBeenCalled();
  });
});
