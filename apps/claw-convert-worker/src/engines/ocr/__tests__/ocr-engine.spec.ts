import { readFile } from 'node:fs/promises';

import {
  FileEngineId,
  FileErrorCode,
  FileFormat,
  type FileJobResult,
  FileLossNote,
  FileOpType,
} from '@claw/shared-types';
import JSZip from 'jszip';
import { readSheet } from 'read-excel-file/node';
import sharp from 'sharp';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';

import { ToolStatus } from '../../../core/enums/tool-status.enum';
import { testJob } from '../../../core/testing/job.fixture';
import { createOcrEngine } from '../index';
import { fakeTools, type FakeWord, result } from './fake-tools';

const disposals: (() => Promise<void>)[] = [];
let png: Buffer;

beforeAll(async () => {
  png = await sharp({ create: { width: 200, height: 100, channels: 3, background: '#fff' } })
    .png()
    .toBuffer();
});

afterEach(async () => {
  await Promise.all(disposals.splice(0).map((dispose) => dispose()));
});

async function job(
  outputFormat: FileFormat,
  options: Partial<Parameters<typeof testJob>[0]> = {},
): Promise<Awaited<ReturnType<typeof testJob>>['job']> {
  const made = await testJob({
    engine: FileEngineId.OCR,
    inputs: [{ format: FileFormat.PNG, content: png }],
    outputFormat,
    ...options,
  });
  disposals.push(made.dispose);
  return made.job;
}

const HELLO = { '*': [{ text: 'Hello' }, { text: 'world', left: 90 }] };

describe('ocr engine', () => {
  it('reads a photo to text and states the confidence', async () => {
    const tools = fakeTools({ words: HELLO });
    const done = await createOcrEngine({}, tools.run).run(await job(FileFormat.TXT));
    expect(done).toMatchObject({
      ok: true,
      outputs: [{ format: FileFormat.TXT, suggestedName: 'ocr-95pct.txt' }],
      lossNotes: [FileLossNote.LAYOUT, FileLossNote.FORMATTING],
      info: { ocr: { confidence: 95, recognisedPages: 1, lowConfidencePages: [] } },
    });
    if (done.ok) {
      expect(await readFile(done.outputs[0].path, 'utf8')).toBe('Hello world\n');
    }
  });

  it('writes a Word file with right-to-left Arabic', async () => {
    const tools = fakeTools({
      osd: 'Rotate: 0\nScript: Arabic\nScript confidence: 6.0\n',
      words: { '*': [{ text: 'مرحبا' }] },
    });
    const done = await createOcrEngine({}, tools.run).run(await job(FileFormat.DOCX));
    expect(done.ok).toBe(true);
    expect(tools.calls.find((call) => call.includes('-l'))).toContain('ara+fas+urd+eng');
    if (done.ok) {
      const zip = await JSZip.loadAsync(await readFile(done.outputs[0].path));
      const xml = await zip.file('word/document.xml')?.async('string');
      expect(xml).toContain('مرحبا');
      expect(xml).toContain('<w:bidi/>');
    }
  });

  it('turns a table photo into a sheet and lists doubtful cells', async () => {
    const tools = fakeTools({
      words: {
        '*': [
          { text: 'Item', left: 10, top: 10 },
          { text: 'Price', left: 300, top: 10 },
          { text: 'Tea', left: 10, top: 60 },
          { text: '12.5', left: 300, top: 60, confidence: 55 },
        ],
      },
    });
    const done = await createOcrEngine({}, tools.run).run(await job(FileFormat.XLSX));
    expect(done.ok).toBe(true);
    if (done.ok) {
      expect(await readSheet(done.outputs[0].path, 1)).toEqual([
        ['Item', 'Price'],
        ['Tea', 12.5],
      ]);
      expect(await readSheet(done.outputs[0].path, 'OCR')).toEqual([['B2', '55%']]);
    }
  });

  it.each([
    ['1,200.00', '12,480', 1200, 12_480],
    ['1.200,50', '9.015', 1200.5, 9015],
    ['١٢٫٥', '٣٤', 12.5, 34],
    ['007', '$5', '007', '$5'],
    ['1234567890123456', '1:25', '1234567890123456', '1:25'],
  ])('writes %s and %s to the sheet as what they are', async (first, second, one, two) => {
    const tools = fakeTools({
      words: {
        '*': [
          { text: 'Rent', left: 10, top: 10 },
          { text: first, left: 300, top: 10 },
          { text: 'Sales', left: 10, top: 60 },
          { text: second, left: 300, top: 60 },
        ],
      },
    });
    const done = await createOcrEngine({}, tools.run).run(await job(FileFormat.XLSX));
    expect(done.ok && (await readSheet(done.outputs[0].path, 1))).toEqual([
      ['Rent', one],
      ['Sales', two],
    ]);
  });

  // Recognition is sure of ١٣ where ١٢ is printed, and of £0 where it is ٤٥.
  it('lists every number of a table in Arabic digits to be checked, however sure the reading is', async () => {
    const tools = fakeTools({
      words: {
        '*': [
          { text: 'ورق', left: 300, top: 10 },
          { text: '١٢', left: 10, top: 10 },
          { text: 'دفتر', left: 300, top: 60 },
          { text: '£0', left: 10, top: 60 },
        ],
      },
    });
    const done = await createOcrEngine({}, tools.run).run(await job(FileFormat.XLSX));
    const listed = done.ok ? await readSheet(done.outputs[0].path, 'OCR') : [];
    expect(listed.map(([where]) => where)).toEqual(['B1', 'B2']);
  });

  it('never writes a CSV cell that a spreadsheet would run', async () => {
    const tools = fakeTools({
      words: {
        '*': [
          { text: '=HYPERLINK("x")', left: 10, top: 10 },
          { text: '+cmd|calc', left: 400, top: 10 },
          { text: '-5', left: 10, top: 60 },
          { text: '@SUM(1)', left: 400, top: 60 },
          { text: '\uFF1D1+1', left: 10, top: 110 },
          { text: '\u200B=1+1', left: 400, top: 110 },
        ],
      },
    });
    const done = await createOcrEngine({}, tools.run).run(await job(FileFormat.CSV));
    expect(done.ok).toBe(true);
    if (done.ok) {
      const csv = await readFile(done.outputs[0].path, 'utf8');
      expect(csv).toContain(`'=HYPERLINK`);
      expect(csv).toContain(`'+cmd|calc`);
      expect(csv).toContain(`\n-5,'@SUM(1)`);
      expect(csv).toContain(`\n'\uFF1D1+1,'\u200B=1+1`);
    }
  });

  it.each([
    ['no words', [], { check: 'ocr_no_text' }],
    ['noise', [{ text: 'x#q', confidence: 12 }], { check: 'ocr_confidence', got: 12, limit: 40 }],
  ])('delivers no file for %s', async (_name, words, errorParams) => {
    const tools = fakeTools({ words: { '*': words } });
    const done = await createOcrEngine({}, tools.run).run(await job(FileFormat.TXT));
    expect(done).toEqual({ ok: false, errorCode: FileErrorCode.VERIFY_FAILED, errorParams });
  });

  it('refuses a sheet when there is no table', async () => {
    const tools = fakeTools({ words: HELLO });
    const done = await createOcrEngine({}, tools.run).run(await job(FileFormat.XLSX));
    expect(done).toMatchObject({ ok: false, errorParams: { check: 'ocr_no_table' } });
  });

  it('tries the other scripts when the first reading is weak', async () => {
    const tools = fakeTools({
      osd: '',
      words: {
        'eng+fra+deu+spa+por+ita': [{ text: 'qz', confidence: 20 }],
        'rus+eng': [{ text: 'Привет', confidence: 93 }],
        '*': [{ text: 'q', confidence: 10 }],
      },
    });
    const done = await createOcrEngine({}, tools.run).run(await job(FileFormat.TXT));
    expect(done).toMatchObject({
      ok: true,
      info: { ocr: { confidence: 93, languages: ['rus', 'eng'] } },
    });
  });

  describe('a readable page that is not perfect', () => {
    const latin = 'eng+fra+deu+spa+por+ita';
    const words = { [latin]: [{ text: 'Invoice', confidence: 75 }] };
    const passes = (calls: string[][]): number =>
      calls.filter((call) => call[0] === 'tesseract' && call.includes('-l')).length;

    it('keeps the good reading when another script takes too long', async () => {
      const slow = ['ara+fas+urd+eng', 'rus+eng'];
      const tools = fakeTools({ osd: '', words, slow });
      const done = await createOcrEngine({}, tools.run).run(await job(FileFormat.TXT));
      expect(done).toMatchObject({ ok: true, info: { ocr: { confidence: 75 } } });
      expect(passes(tools.calls)).toBe(10);
    });

    it('does not try nine other scripts when the script was detected', async () => {
      const tools = fakeTools({ words });
      const done = await createOcrEngine({}, tools.run).run(await job(FileFormat.TXT));
      expect(done).toMatchObject({ ok: true, info: { ocr: { confidence: 75 } } });
      expect(passes(tools.calls)).toBe(1);
    });

    it('still tries the others when the detected script cannot be read at all', async () => {
      const tools = fakeTools({
        words: {
          [latin]: [{ text: 'qz', confidence: 20 }],
          'rus+eng': [{ text: 'Привет', confidence: 93 }],
        },
      });
      const done = await createOcrEngine({}, tools.run).run(await job(FileFormat.TXT));
      expect(done).toMatchObject({ ok: true, info: { ocr: { confidence: 93 } } });
    });

    it('leaves the pages after it their share of the time', async () => {
      const tools = fakeTools({ osd: '', words });
      const input = await job(FileFormat.TXT, {
        inputs: Array.from({ length: 4 }, () => ({ format: FileFormat.PNG, content: png })),
      });
      const slowRun: typeof tools.run = async (tool, args, options) => {
        if (args.includes('-l')) {
          await new Promise((resolve) => setTimeout(resolve, 120));
        }
        return tools.run(tool, args, options);
      };
      const limits = { ...input.limits, timeoutMs: 2500 };
      const done = await createOcrEngine({}, slowRun).run({ ...input, limits });
      expect(done).toMatchObject({ ok: true, info: { ocr: { recognisedPages: 4 } } });
    });

    it('still fails when the first reading times out or the job is cancelled', async () => {
      const first = fakeTools({ osd: '', words, slow: [latin] });
      expect(await createOcrEngine({}, first.run).run(await job(FileFormat.TXT))).toEqual({
        ok: false,
        errorCode: FileErrorCode.TIMEOUT,
      });
      const cancel = new AbortController();
      const tools = fakeTools({ osd: '', words });
      const input = await job(FileFormat.TXT);
      const cancelled = await createOcrEngine({}, async (tool, args, options) => {
        const answer = await tools.run(tool, args, options);
        if (args.includes(latin)) {
          cancel.abort();
        }
        return answer;
      }).run({ ...input, signal: cancel.signal });
      expect(cancelled).toEqual({ ok: false, errorCode: FileErrorCode.TIMEOUT });
    });
  });

  describe('the pages of a tiff scan', () => {
    const scan = async (): Promise<Parameters<typeof testJob>[0]['inputs']> => [
      {
        format: FileFormat.TIFF,
        content: await sharp([png, png, png, png], { join: { animated: true } })
          .tiff()
          .toBuffer(),
      },
    ];

    it.each([
      ['only the first', { ranges: [{ from: 1, to: 1 }] }, 1],
      ['all but the third', { ranges: [{ from: 3, to: 3 }], drop: true }, 3],
    ])('reads %s', async (_name, op, count) => {
      const tools = fakeTools({ words: HELLO });
      const done = await createOcrEngine({}, tools.run).run(
        await job(FileFormat.TXT, {
          inputs: await scan(),
          ops: [{ type: FileOpType.PAGES, ...op }],
        }),
      );
      expect(done).toMatchObject({ ok: true, info: { ocr: { recognisedPages: count } } });
    });

    it('refuses a page it does not have', async () => {
      const done = await createOcrEngine({}, fakeTools({ words: HELLO }).run).run(
        await job(FileFormat.TXT, {
          inputs: await scan(),
          ops: [{ type: FileOpType.PAGES, ranges: [{ from: 5, to: 5 }] }],
        }),
      );
      expect(done).toMatchObject({ errorParams: { limit: 'pageRange', max: 4, got: 5 } });
    });
  });

  it('renders only the visible part of a cropped PDF page', async () => {
    const tools = fakeTools({ words: HELLO });
    const inputs = [{ format: FileFormat.PDF, content: '%PDF-1.7' }];
    await createOcrEngine({}, tools.run).run(await job(FileFormat.TXT, { inputs }));
    expect(tools.calls.find((call) => call[0] === 'pdftoppm')).toContain('-cropbox');
  });

  describe('a short text whose script was not recognised', () => {
    const read = async (other: string): Promise<FileJobResult> => {
      const tools = fakeTools({
        osd: '',
        words: {
          'eng+fra+deu+spa+por+ita': [{ text: 'BRATS', confidence: 45 }],
          'ben+eng': [{ text: other, confidence: 71 }],
          '*': [{ text: 'q', confidence: 10 }],
        },
      });
      return createOcrEngine({}, tools.run).run(await job(FileFormat.TXT));
    };

    it('is refused when two scripts read it differently and neither is sure', async () => {
      expect(await read('সম্পূর্ণ')).toEqual({
        ok: false,
        errorCode: FileErrorCode.VERIFY_FAILED,
        errorParams: { check: 'ocr_confidence', got: 71, limit: 80 },
      });
    });

    it('is delivered with the usual warning when the others read Latin letters too', async () => {
      expect(await read('BRATS')).toMatchObject({ ok: true, info: { ocr: { confidence: 45 } } });
    });
  });

  it.each(['Greek', 'Tamil', 'Georgian'])('refuses %s by name', async (script) => {
    const tools = fakeTools({ osd: `Script: ${script}\nScript confidence: 8.0\n`, words: HELLO });
    const done = await createOcrEngine({}, tools.run).run(await job(FileFormat.TXT));
    expect(done).toMatchObject({
      ok: false,
      errorCode: FileErrorCode.UNSUPPORTED_SOURCE,
      errorParams: { script },
    });
  });

  it.each([
    ['Hebrew', 'heb+eng'],
    ['Bengali', 'ben+eng'],
    ['Hangul', 'kor+eng'],
    ['Korean', 'kor+eng'],
  ])('reads %s with its own language data', async (script, languages) => {
    const tools = fakeTools({ osd: `Script: ${script}\nScript confidence: 8.0\n`, words: HELLO });
    const done = await createOcrEngine({}, tools.run).run(await job(FileFormat.TXT));
    expect(done).toMatchObject({ ok: true, info: { ocr: { languages: languages.split('+') } } });
  });

  // Tesseract is sure of itself while it writes these two languages with the letters of another one.
  describe('a language read as its neighbour', () => {
    const latin = 'eng+fra+deu+spa+por+ita';
    const arabic = 'ara+fas+urd+eng';
    const say = (text: string, confidence: number): { text: string; confidence: number }[] =>
      text.split(' ').map((word) => ({ text: word, confidence }));
    const read = async (
      osd: string,
      words: Record<string, { text: string; confidence: number }[]>,
      sure = 40,
    ): Promise<unknown> => {
      const guess = `Script: ${osd}\nScript confidence: ${String(sure)}\n`;
      const tools = fakeTools({ osd: guess, words });
      const done = await createOcrEngine({}, tools.run).run(await job(FileFormat.TXT));
      return done.ok ? readFile(done.outputs[0].path, 'utf8') : done;
    };
    const MISREAD = say('Cóng hoa xá hôi chu nghia Viêt Nam', 92);

    it('reads Vietnamese again with its own data', async () => {
      const words = { [latin]: MISREAD, 'vie+eng': say('Cộng hòa xã hội', 96) };
      expect(await read('Latin', words)).toBe('Cộng hòa xã hội\n');
    });

    it('keeps the first reading when the second is less sure', async () => {
      const words = { [latin]: say('Où est né le bébé à Noël', 95), 'vie+eng': say('x', 90) };
      expect(await read('Latin', words)).toBe('Où est né le bébé à Noël\n');
    });

    it('does not ask twice for a page in English', async () => {
      const tools = fakeTools({ words: { '*': say('Invoice number 4821 has been paid', 96) } });
      await createOcrEngine({}, tools.run).run(await job(FileFormat.TXT));
      expect(tools.calls.some((call) => call.includes('vie+eng'))).toBe(false);
    });

    it('reads printed Urdu again with its own data', async () => {
      const words = {
        [arabic]: say('آپ کے تعاون كا بہت شکریم', 91),
        'urd+eng': say('آپ کے تعاون کا بہت شکریہ', 92),
      };
      expect(await read('Arabic', words)).toBe('آپ کے تعاون کا بہت شکریہ\n');
    });

    // The flowing Nastaliq hand: tesseract names the script without conviction and reads it badly.
    it.each([40, 0.67])('refuses unreadable Urdu by name (script seen at %d)', async (sure) => {
      const words = { [arabic]: say('دمل گرد یگئی ہے بڑے نك', 62), 'urd+eng': say('مل', 51) };
      expect(await read('Arabic', words, sure)).toMatchObject({
        errorCode: FileErrorCode.UNSUPPORTED_SOURCE,
        errorParams: { reason: 'ocr_language_missing', script: 'Urdu' },
      });
    });

    it('leaves a weak Arabic page to the usual warning', async () => {
      const words = { [arabic]: say('هذه فاتورة مدفوعة بالكامل', 62) };
      expect(await read('Arabic', words)).toBe('هذه فاتورة مدفوعة بالكامل\n');
    });
  });

  describe('a table in Arabic letters', () => {
    const all = 'ara+fas+urd+eng';
    const cells = (texts: string[], confidence = 93): FakeWord[] =>
      texts.map((text, index) => ({
        text,
        confidence,
        left: index % 2 === 0 ? 400 : 10,
        top: index < 2 ? 10 : 60,
      }));
    const read = async (
      words: Record<string, FakeWord[]>,
      osd = 'Script: Arabic\nScript confidence: 8.0\n',
    ): Promise<unknown> => {
      const tools = fakeTools({ osd, words });
      const done = await createOcrEngine({}, tools.run).run(await job(FileFormat.XLSX));
      return done.ok ? readSheet(done.outputs[0].path, 1) : done;
    };

    it.each([
      ['', undefined],
      [', also when its script was not recognised', ''],
    ])('is read again with the data of Arabic alone%s', async (_name, osd) => {
      const words = {
        'eng+fra+deu+spa+por+ita': cells(['jou', 'dual', 'po', '199'], 60),
        [all]: cells(['الصنف', 'السعر', 'حبر', 'و19']),
        'ara+eng': cells(['الصنف', 'السعر', 'حبر', '199'], 90),
      };
      expect(await read(words, osd)).toEqual([
        ['الصنف', 'السعر'],
        ['حبر', 199],
      ]);
    });

    it('stays as it was when it is in Persian', async () => {
      const words = {
        [all]: cells(['نام', 'مبلغ', 'چای', '250']),
        'ara+eng': cells(['نام', 'مبلغ', 'جاى', '250']),
      };
      expect(await read(words)).toEqual([
        ['نام', 'مبلغ'],
        ['چای', 250],
      ]);
    });
  });

  it('refuses a script whose language is switched off', async () => {
    const tools = fakeTools({ osd: 'Script: Arabic\nScript confidence: 8.0\n', words: HELLO });
    const engine = createOcrEngine({ languages: new Set(['eng']) }, tools.run);
    const done = await engine.run(await job(FileFormat.TXT));
    expect(done).toMatchObject({ ok: false, errorParams: { reason: 'ocr_language_missing' } });
  });

  it.each([
    ['garbage', Buffer.from('not an image at all')],
    ['a truncated picture', Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex')],
  ])('refuses %s without starting tesseract', async (_name, content) => {
    const tools = fakeTools({ words: HELLO });
    const input = await job(FileFormat.TXT, { inputs: [{ format: FileFormat.PNG, content }] });
    const done = await createOcrEngine({}, tools.run).run(input);
    expect(done).toMatchObject({ ok: false, errorCode: FileErrorCode.SOURCE_CORRUPT });
    expect(tools.calls).toEqual([]);
  });

  it('refuses a picture above the pixel limit before decoding it', async () => {
    const tools = fakeTools({ words: HELLO });
    const input = await job(FileFormat.TXT);
    const limits = { ...input.limits, maxPixels: 100 };
    const done = await createOcrEngine({}, tools.run).run({ ...input, limits });
    expect(done).toMatchObject({ errorParams: { limit: 'pixels', max: 100, got: 20_000 } });
    expect(tools.calls).toEqual([]);
  });

  it.each([FileFormat.PNG, FileFormat.JPG])(
    'never lets a drawing named %s reach the SVG reader inside sharp',
    async (format) => {
      const content =
        '<!DOCTYPE svg [<!ENTITY w "words">]><svg xmlns="http://www.w3.org/2000/svg" width="90" ' +
        'height="90"><rect width="90" height="90"/><text y="50">&w;</text></svg>';
      const tools = fakeTools({ words: HELLO });
      const refused = await job(FileFormat.TXT, { inputs: [{ format, content }] });
      expect(await createOcrEngine({}, tools.run).run(refused)).toMatchObject({
        ok: false,
        errorCode: FileErrorCode.SOURCE_CORRUPT,
      });
    },
  );

  it('refuses more PDF pages than the limit, never a shorter result', async () => {
    const tools = fakeTools({ pdfinfo: result('Pages: 300\n') });
    const inputs = [{ format: FileFormat.PDF, content: '%PDF-1.7' }];
    const done = await createOcrEngine({}, tools.run).run(await job(FileFormat.TXT, { inputs }));
    expect(done).toMatchObject({ errorParams: { limit: 'pages', max: 20, got: 300 } });
  });

  it.each([
    [result('', ToolStatus.FAILED, 'Incorrect password'), FileErrorCode.PASSWORD_REQUIRED],
    [result('Pages: 1\nEncrypted: yes (print:yes copy:no)\n'), FileErrorCode.PROTECTED_CONTENT],
    [result('', ToolStatus.FAILED, 'Syntax Error'), FileErrorCode.SOURCE_CORRUPT],
    [result('', ToolStatus.TIMED_OUT), FileErrorCode.TIMEOUT],
    [result('', ToolStatus.SPAWN_FAILED), FileErrorCode.ENGINE_UNAVAILABLE],
  ])('answers a bad PDF honestly', async (pdfinfo, errorCode) => {
    const tools = fakeTools({ pdfinfo });
    const inputs = [{ format: FileFormat.PDF, content: '%PDF-1.7' }];
    const done = await createOcrEngine({}, tools.run).run(await job(FileFormat.TXT, { inputs }));
    expect(done).toEqual({ ok: false, errorCode });
  });

  it('takes the text layer of digital pages and keeps only the asked pages', async () => {
    const tools = fakeTools({ pageText: 'Already typed' });
    const done = await createOcrEngine({}, tools.run).run(
      await job(FileFormat.TXT, {
        inputs: [{ format: FileFormat.PDF, content: '%PDF-1.7' }],
        ops: [{ type: FileOpType.PAGES, ranges: [{ from: 2, to: 2 }] }],
      }),
    );
    expect(done).toMatchObject({
      ok: true,
      outputs: [{ suggestedName: 'text.txt' }],
      info: { ocr: { confidence: null, recognisedPages: 0, textLayerPages: 1 } },
    });
    expect(tools.calls.some((call) => call[0] === 'tesseract')).toBe(false);
  });

  it('refuses a page range outside the file', async () => {
    const done = await createOcrEngine({}, fakeTools({}).run).run(
      await job(FileFormat.TXT, {
        inputs: [{ format: FileFormat.PDF, content: '%PDF-1.7' }],
        ops: [{ type: FileOpType.PAGES, ranges: [{ from: 3, to: 9 }] }],
      }),
    );
    expect(done).toMatchObject({ errorParams: { limit: 'pageRange', max: 2, got: 9 } });
  });

  it('does not remake a PDF that is already searchable', async () => {
    const tools = fakeTools({ pageText: 'Already typed' });
    const inputs = [{ format: FileFormat.PDF, content: '%PDF-1.7' }];
    const done = await createOcrEngine({}, tools.run).run(await job(FileFormat.PDF, { inputs }));
    expect(done).toMatchObject({ errorParams: { reason: 'already_searchable' } });
  });

  it.each([
    [{ enabled: false }, FileFormat.TXT],
    [{ searchablePdfEnabled: false }, FileFormat.PDF],
    [{ tableEnabled: false }, FileFormat.CSV],
  ])('honours the switch %j', async (settings, output) => {
    const tools = fakeTools({ words: HELLO });
    const done = await createOcrEngine(settings, tools.run).run(await job(output));
    expect(done).toEqual({ ok: false, errorCode: FileErrorCode.ENGINE_UNAVAILABLE });
    expect(tools.calls).toEqual([]);
  });

  it('refuses inputs and ops it does not do', async () => {
    const engine = createOcrEngine({}, fakeTools({}).run);
    expect(engine.supports(FileFormat.MP4, null, FileFormat.TXT)).toBe(false);
    expect(engine.supports(FileFormat.PNG, null, FileFormat.MP3)).toBe(false);
    const done = await engine.run(await job(FileFormat.TXT, { ops: [{ type: FileOpType.MUTE }] }));
    expect(done).toEqual({ ok: false, errorCode: FileErrorCode.UNSUPPORTED_FORMAT });
  });
});
