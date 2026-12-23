import { describe, expect, it, vi } from 'vitest';
import { type DeliverFileResponse, LinkFileFormat, LinkFileResultCode } from '@claw/shared-types';

import { type ChatMessage, MessageRole } from '../../../../generated/prisma';
import { LINK_FILE_REPLIES } from '../../constants/link-file-replies.constants';
import type { ConfirmationLocale } from '../../types/save-to-context.types';
import { LinkFileTurnManager } from '../link-file-turn.manager';

// The planner MODEL is faked here: these cases prove what the platform does with its answer, and
// what it does when no model answers. Whether a live model reads a given sentence in a given
// language correctly is not something a unit test can show.

const LINK = 'https://claw-ai.co/_next/image?url=%2Fclaw-hero.png&w=640&q=75';
const PAGE = 'https://example.com/articles/solar';

type Options = {
  plan?: Record<string, unknown> | null;
  result?: DeliverFileResponse;
  generation?: boolean;
  fileIds?: string[];
  earlier?: ChatMessage[];
  allowed?: boolean;
  renderFails?: boolean;
};

function message(
  role: MessageRole,
  content: string,
  metadata: Record<string, unknown> | null = null,
): ChatMessage {
  return {
    id: `${role}-${content.slice(0, 8)}`,
    role,
    content,
    metadata,
  } as unknown as ChatMessage;
}

function delivered(filename: string, mimeType: string): DeliverFileResponse {
  return {
    code: LinkFileResultCode.DELIVERED,
    sourceName: 'claw-hero.png',
    sourceMimeType: 'image/png',
    output: { fileId: 'out-1', filename, mimeType, sizeBytes: 10 },
  };
}

async function run(content: string, options: Options = {}) {
  const deliver = vi.fn().mockResolvedValue(options.result ?? delivered('x.png', 'image/png'));
  const generate = options.renderFails
    ? vi.fn().mockRejectedValue(new Error('down'))
    : vi.fn().mockResolvedValue('gen-1');
  const askPlanner = vi.fn(
    async (_prompt: string, _tokens: number, parse: (raw: string) => unknown) =>
      options.plan === undefined || options.plan === null
        ? null
        : parse(`\`\`\`json\n${JSON.stringify(options.plan)}\n\`\`\``),
  );
  const access = {
    reserveFeature: vi.fn().mockResolvedValue({
      allowed: options.allowed ?? true,
      reservationId: 'r1',
      used: 3,
      limit: 3,
      window: 'DAY',
    }),
    settleFeature: vi.fn(),
  };
  const manager = new LinkFileTurnManager(
    { deliver } as never,
    { generate } as never,
    { askPlanner } as never,
    access as never,
    { fileIdOf: vi.fn().mockResolvedValue('gen-file') } as never,
  );
  const reply = await manager.handle({
    userId: 'u1',
    threadId: 't1',
    messages: [
      ...(options.earlier ?? []),
      message(
        MessageRole.USER,
        content,
        options.fileIds === undefined ? null : { fileIds: options.fileIds },
      ),
    ],
    isGenerationTurn: options.generation ?? true,
  });
  return { reply, deliver, generate, askPlanner, access };
}

const deliverPlan = (format: string, language = 'en', source = 'LINK') => ({
  action: 'DELIVER',
  source,
  format,
  language,
});

describe('a link and a type, in many languages: the planner says DELIVER', () => {
  it.each([
    ['English', `${LINK} give me this image as png`, 'png', 'en', LinkFileFormat.PNG],
    ['Arabic', `${LINK} أعطني هذه الصورة بصيغة png`, 'png', 'ar', LinkFileFormat.PNG],
    ['Egyptian Arabic', `${LINK} هاتلي الصورة دي jpg`, 'jpg', 'ar', LinkFileFormat.JPG],
    ['French', `${LINK} donne-moi cette image en webp`, 'webp', 'fr', LinkFileFormat.WEBP],
    ['German', `${LINK} gib mir das Bild als JPEG`, 'jpeg', 'de', LinkFileFormat.JPG],
    ['Spanish', `${PAGE} guárdame esta página en PDF`, 'pdf', 'es', LinkFileFormat.PDF],
    ['Italian', `${PAGE} salvami questa pagina in Word`, 'docx', 'it', LinkFileFormat.DOCX],
    ['Portuguese', `${PAGE} baixa essa página em markdown`, 'md', 'pt', LinkFileFormat.MD],
    ['Russian', `${PAGE} сохрани эту страницу в txt`, 'txt', 'ru', LinkFileFormat.TXT],
    ['Chinese', `${PAGE} 把这个网页保存成PDF`, 'pdf', 'zh', LinkFileFormat.PDF],
    ['Japanese', `${LINK} この画像をpngでください`, 'png', 'ja', LinkFileFormat.PNG],
    ['Hindi', `${LINK} यह तस्वीर png में दो`, 'png', 'hi', LinkFileFormat.PNG],
    ['Persian', `${LINK} این عکس را به صورت jpg بده`, 'jpg', 'fa', LinkFileFormat.JPG],
    ['Thai', `${LINK} ขอรูปนี้เป็นไฟล์ png`, 'png', 'th', LinkFileFormat.PNG],
    ['mixed', `${LINK} عايز download للصورة دي please`, 'original', 'ar', LinkFileFormat.ORIGINAL],
    ['link last', `download this for me ${PAGE}`, 'original', 'en', LinkFileFormat.ORIGINAL],
    ['zip', `${LINK} send it zipped`, 'zip', 'en', LinkFileFormat.ZIP],
    ['original html', `${PAGE} save the html of this`, 'html', 'en', LinkFileFormat.HTML],
  ])('%s: fetches the link as %#', async (_label, content, format, language, expected) => {
    const { reply, deliver } = await run(content, { plan: deliverPlan(format, language) });

    expect(deliver).toHaveBeenCalledOnce();
    const request = deliver.mock.calls.at(0)?.at(0) as Record<string, string>;
    expect(request['format']).toBe(expected);
    expect(request['url']).toContain('https://');
    expect(request['fileId']).toBeUndefined();
    expect(reply?.metadata['deliveredFileIds']).toEqual(['out-1']);
    expect(reply?.response.content).toBe(
      LINK_FILE_REPLIES[language as ConfirmationLocale].delivered.replace('{name}', 'x.png'),
    );
  });

  it('sends the exact link of the report that started this, query string and all', async () => {
    const { deliver } = await run(`${LINK} give me this image as png`, {
      plan: deliverPlan('png'),
    });
    expect((deliver.mock.calls.at(0)?.at(0) as { url: string }).url).toBe(LINK);
  });

  it('does not need routing to have called it a generation', async () => {
    const { deliver } = await run(`${LINK} give me this image as png`, {
      plan: deliverPlan('png'),
      generation: false,
    });
    expect(deliver).toHaveBeenCalledOnce();
  });
});

describe('questions and other work about a link make no file', () => {
  it.each([
    ['English question', `${PAGE} is this a PDF?`],
    ['summary', `${PAGE} summarize this`],
    ['Arabic question', `${PAGE} ما هو محتوى ملف PDF هذا؟`],
    ['French translation', `${PAGE} traduis cette page`],
    ['German analysis', `${PAGE} analysiere diese Seite`],
    ['picture edit', `${LINK} make this image black and white`],
    ['report about it', `${PAGE} write a PDF report comparing this with wind power`],
    ['Chinese question', `${PAGE} 这个页面讲了什么？`],
  ])('%s: NONE from the planner goes on to the normal pipeline', async (_label, content) => {
    const { reply, deliver } = await run(content, {
      plan: { action: 'NONE', source: 'LINK', format: 'pdf' },
    });
    expect(reply).toBeNull();
    expect(deliver).not.toHaveBeenCalled();
  });
});

describe('a message that is not about a link or a file never reaches the planner', () => {
  it.each([
    ['pure generation', 'make me a PDF about solar panels'],
    ['Arabic generation', 'اعمل لي ملف PDF عن الطاقة الشمسية'],
    ['Japanese generation', '太陽光パネルについてのPDFを作って'],
    ['Russian generation', 'сделай csv со списком стран'],
    ['format question', 'what is the difference between PNG and JPG?'],
    ['pasted text', 'turn this into a docx:\nLine one of my notes\nLine two of my notes'],
    ['pasted JSON', '{"a":1} save this as json'],
    ['bare link', PAGE],
    ['link and spaces', `   ${LINK}   `],
    ['YouTube link', 'https://www.youtube.com/watch?v=dQw4w9WgXcQ download as mp4'],
    ['TikTok link', 'https://m.tiktok.com/@a/video/1 give me the file'],
  ])('%s', async (_label, content) => {
    const { reply, deliver, askPlanner } = await run(content, { plan: deliverPlan('pdf') });
    expect(reply).toBeNull();
    expect(askPlanner).not.toHaveBeenCalled();
    expect(deliver).not.toHaveBeenCalled();
  });
});

describe('attached and earlier files', () => {
  it.each([
    ['English', 'give me this as png', 'png', LinkFileFormat.PNG],
    ['Egyptian', 'حوّل الصورة دي webp', 'webp', LinkFileFormat.WEBP],
    ['French', 'convertis ce document en pdf', 'pdf', LinkFileFormat.PDF],
    ['Chinese', '把附件转成txt', 'txt', LinkFileFormat.TXT],
  ])('%s: converts the attached file, not a link', async (_label, content, format, expected) => {
    const { deliver } = await run(content, {
      plan: deliverPlan(format, 'en', 'FILE'),
      fileIds: ['att-1'],
    });
    expect(deliver.mock.calls.at(0)?.at(0)).toMatchObject({ fileId: 'att-1', format: expected });
    expect((deliver.mock.calls.at(0)?.at(0) as { url?: string }).url).toBeUndefined();
  });

  it('a long message about an attachment on a text turn never asks the planner', async () => {
    const long =
      'Please read the whole thing carefully and tell me what the main argument is. '.repeat(3);
    const { askPlanner } = await run(long, { fileIds: ['att-1'], generation: false });
    expect(askPlanner).not.toHaveBeenCalled();
  });

  it('picks the attached file over the link when the planner says FILE', async () => {
    const { deliver } = await run(`convert my upload, not ${PAGE}, to pdf`, {
      plan: deliverPlan('pdf', 'en', 'FILE'),
      fileIds: ['att-1'],
    });
    expect(deliver.mock.calls.at(0)?.at(0)).toMatchObject({ fileId: 'att-1' });
  });

  it.each([
    ['an earlier link', message(MessageRole.USER, `${LINK} what is this`), { url: LINK }],
    [
      'an earlier upload',
      message(MessageRole.USER, 'here', { fileIds: ['up-1'] }),
      { fileId: 'up-1' },
    ],
    [
      'the file just delivered',
      message(MessageRole.ASSISTANT, 'Here is x.png', { deliveredFileIds: ['del-1'] }),
      { fileId: 'del-1' },
    ],
  ])('"now as jpg" uses %s', async (_label, earlier, source) => {
    const { deliver } = await run('now as jpg', {
      plan: deliverPlan('jpg'),
      earlier: [earlier],
    });
    expect(deliver.mock.calls.at(0)?.at(0)).toMatchObject({ ...source, format: 'jpg' });
  });

  it('a long new request that names no type leaves earlier files alone', async () => {
    const long =
      'write me a long poem about the sea and the people who sail on it every year. '.repeat(3);
    const { askPlanner } = await run(long, {
      earlier: [message(MessageRole.USER, `${LINK} what is this`)],
      generation: false,
    });
    expect(askPlanner).not.toHaveBeenCalled();
  });
});

describe('no planner model answers: the deterministic fallback', () => {
  it.each([
    ['English', `${LINK} give me this image as png`, LinkFileFormat.PNG],
    ['Arabic', `${LINK} هات الصورة png`, LinkFileFormat.PNG],
    ['Chinese without spaces', `${LINK} 转成png`, LinkFileFormat.PNG],
    ['Thai', `${LINK} ขอเป็น jpg`, LinkFileFormat.JPG],
    ['Russian', `${PAGE} в pdf`, LinkFileFormat.PDF],
    ['no type named', `${LINK} download`, LinkFileFormat.ORIGINAL],
  ])('%s: a short generation request with a link is delivered', async (_label, content, format) => {
    const { deliver } = await run(content, { plan: null });
    expect(deliver.mock.calls.at(0)?.at(0)).toMatchObject({ format });
  });

  it.each([
    ['a question mark', `${PAGE} is this a pdf?`, true],
    ['an Arabic question mark', `${PAGE} هل هذا pdf؟`, true],
    ['a full-width question mark', `${PAGE} これはpdfですか？`, true],
    [
      'a long brief',
      `${PAGE} write a long report for my manager about the history of solar power and compare it to wind, as pdf`,
      true,
    ],
    ['a turn routing did not call a generation', `${PAGE} pdf please`, false],
  ])('%s makes no file', async (_label, content, generation) => {
    const { reply, deliver } = await run(content, { plan: null, generation });
    expect(reply).toBeNull();
    expect(deliver).not.toHaveBeenCalled();
  });

  it('refuses a type nothing here produces instead of writing a .txt', async () => {
    const { reply, deliver } = await run(`${PAGE} as mp3`, { plan: null });
    expect(deliver).not.toHaveBeenCalled();
    expect(reply?.response.content).toBe(
      LINK_FILE_REPLIES.en.UNSUPPORTED_FORMAT.replace('{format}', 'mp3'),
    );
    expect(reply?.metadata['deliveredFileIds']).toBeUndefined();
  });
});

describe('every failure is said plainly, in the user language, and claims no file', () => {
  const codes = Object.values(LinkFileResultCode).filter(
    (code) => code !== LinkFileResultCode.DELIVERED && code !== LinkFileResultCode.RENDER_NEEDED,
  );
  const locales = Object.keys(LINK_FILE_REPLIES) as ConfirmationLocale[];

  it.each(
    codes.map((code, index) => [code, locales[index % locales.length] as ConfirmationLocale]),
  )('%s answered in %s', async (code, locale) => {
    const { reply } = await run(`${LINK} png`, {
      plan: deliverPlan('png', locale),
      result: { code, sourceName: 'a.bin', sourceMimeType: 'audio/mpeg', httpStatus: 404 },
    });
    expect(reply?.response.content).toBe(
      LINK_FILE_REPLIES[locale][code]
        .replace('{name}', 'a.bin')
        .replace('{source}', 'audio/mpeg')
        .replace('{format}', 'PNG')
        .replace('{status}', '404'),
    );
    expect(reply?.metadata['linkFile']).toMatchObject({ code });
    expect(reply?.metadata['deliveredFileIds']).toBeUndefined();
    expect(reply?.response.fileGenerationId).toBeUndefined();
  });

  it('names an Office file by its name, not by its media type', async () => {
    const { reply } = await run(`${LINK} json`, {
      plan: deliverPlan('png'),
      result: {
        code: LinkFileResultCode.UNSUPPORTED_CONVERSION,
        sourceName: 'people.xlsx',
        sourceMimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      },
    });
    expect(reply?.response.content).toContain('people.xlsx');
    expect(reply?.response.content).not.toContain('application/');
  });

  it('a DELIVERED answer with no file is a failure, not a success', async () => {
    const { reply } = await run(`${LINK} png`, {
      plan: deliverPlan('png'),
      result: { code: LinkFileResultCode.DELIVERED, sourceName: 'a' },
    });
    expect(reply?.response.content).toBe(LINK_FILE_REPLIES.en.FAILED);
  });

  it('every locale has every sentence, with the same placeholders as English', () => {
    const placeholders = (text: string): string => [...text.matchAll(/\{\w+\}/g)].sort().join();
    for (const locale of locales) {
      for (const [key, english] of Object.entries(LINK_FILE_REPLIES.en)) {
        const text = LINK_FILE_REPLIES[locale][key as keyof typeof LINK_FILE_REPLIES.en];
        expect(text.length).toBeGreaterThan(0);
        expect(placeholders(text)).toBe(placeholders(english));
      }
    }
    expect(locales).toHaveLength(13);
  });
});

describe('a format only the renderer writes', () => {
  const rendered: DeliverFileResponse = {
    code: LinkFileResultCode.RENDER_NEEDED,
    sourceName: 'solar.html',
    render: { title: 'Solar', markdown: '# Solar\n\nThe page text.', truncated: false },
  };
  const request = `${PAGE} save this page as pdf`;

  it('hands file-generation the page text, never the prompt, with no writer model', async () => {
    const { reply, generate, access } = await run(request, {
      plan: deliverPlan('pdf'),
      result: rendered,
    });
    expect(generate).toHaveBeenCalledWith(
      expect.objectContaining({
        content: '# Solar\n\nThe page text.',
        format: 'PDF',
        reservationId: 'r1',
      }),
    );
    expect(reply?.response.fileGenerationId).toBe('gen-1');
    // No model wrote it, and the renderer consumes the slot once the file is verified.
    expect(access.reserveFeature).toHaveBeenCalledWith(
      'u1',
      'FILE_TRANSFORM',
      expect.any(String),
      expect.any(String),
    );
    expect(access.settleFeature).not.toHaveBeenCalled();
  });

  it('refuses before rendering when the file allowance is used up', async () => {
    const { reply, generate } = await run(request, {
      plan: deliverPlan('pdf'),
      result: rendered,
      allowed: false,
    });
    expect(generate).not.toHaveBeenCalled();
    expect(reply?.response.fileLimit).toMatchObject({ used: 3, limit: 3 });
  });

  it('gives the allowance back and says it failed when the renderer is down', async () => {
    const { reply, access } = await run(request, {
      plan: deliverPlan('pdf'),
      result: rendered,
      renderFails: true,
    });
    expect(access.settleFeature).toHaveBeenCalledWith('r1', 'RELEASE');
    expect(reply?.response.content).toBe(LINK_FILE_REPLIES.en.FAILED);
    expect(reply?.response.fileGenerationId).toBeUndefined();
  });
});
