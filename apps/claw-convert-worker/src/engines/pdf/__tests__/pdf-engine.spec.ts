import { execFileSync } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { inflateSync } from 'node:zlib';

import {
  FileEngineId,
  FileErrorCode,
  FileFormat,
  type FileJob,
  type FileJobResult,
  FileLossNote,
  type FileOp,
  FileOpType,
  FilePasswordMode,
  FileQuality,
} from '@claw/shared-types';
import { degrees, PDFDocument } from 'pdf-lib';
import sharp from 'sharp';

import { testJob } from '../../../core/testing/job.fixture';
import { pdfEngine } from '../index';
import { forgetRemovedPages, pageList, pagesOf } from '../pdf-ops.utility';
import { PdfReason } from '../pdf-reason.enum';
import { PDF_REASON_TRANSLATIONS } from '../pdf-translations';
import { croppedPdf, formPdf, hostilePdf, photoPdf, secretPagePdf, textPdf } from './pdf-fixtures';

function hasPrograms(): boolean {
  try {
    execFileSync('qpdf', ['--version'], { stdio: 'ignore' });
    execFileSync('pdftoppm', ['-v'], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
}

const disposers: (() => Promise<void>)[] = [];

type Options = {
  output?: FileFormat;
  ops?: readonly FileOp[];
  data?: { format: FileFormat; content: string };
  password?: string;
  limits?: Partial<FileJob['limits']>;
};

async function runPdf(pdfs: readonly Buffer[], options: Options = {}): Promise<FileJobResult> {
  const inputs = pdfs.map((content) => ({
    format: FileFormat.PDF,
    content: content as Buffer | string,
  }));
  const { job, dispose } = await testJob({
    engine: FileEngineId.PDF,
    inputs: [...inputs, ...(options.data ? [options.data] : [])],
    outputFormat: options.output ?? FileFormat.PDF,
    ops: options.ops ?? [],
  });
  disposers.push(dispose);
  return pdfEngine.run({
    ...job,
    limits: { ...job.limits, ...options.limits },
    ...(options.password !== undefined && { secrets: new Map([['ref', options.password]]) }),
  });
}

async function files(result: FileJobResult): Promise<Buffer[]> {
  if (!result.ok) {
    throw new Error(`${result.errorCode} ${JSON.stringify(result.errorParams)}`);
  }
  return Promise.all(result.outputs.map((output) => readFile(output.path)));
}

/** Every byte of the file plus every inflated stream: a removed thing must be in neither. */
function everything(pdf: Buffer): string {
  const raw = pdf.toString('latin1');
  const streams = [...raw.matchAll(/stream\r?\n([\s\S]*?)endstream/gu)].map((match) => {
    try {
      return inflateSync(Buffer.from(match[1] ?? '', 'latin1')).toString('latin1');
    } catch {
      return '';
    }
  });
  return [raw, ...streams].join('\n');
}

/** An encrypted copy made by qpdf itself. */
async function locked(pdf: Buffer, user: string, restrict = false): Promise<Buffer> {
  const dir = await mkdtemp(path.join(tmpdir(), 'claw-pdf-lock-'));
  disposers.push(() => rm(dir, { recursive: true, force: true }));
  const [input, output, jobFile] = ['in.pdf', 'out.pdf', 'job.json'].map((n) => path.join(dir, n));
  await writeFile(input!, pdf);
  const bits = restrict ? { modify: 'none', extract: 'n' } : {};
  const encrypt = { userPassword: user, ownerPassword: 'owner-pass', '256bit': bits };
  await writeFile(jobFile!, JSON.stringify({ inputFile: input, outputFile: output, encrypt }));
  execFileSync('qpdf', [`--job-json-file=${jobFile!}`]);
  return readFile(output!);
}

const PAGE_SECRETS = ['BODY', 'BOOKMARK', 'ALT', 'ACTUAL', 'DEST', 'LABEL', 'FIELD', 'VALUE'];

function expectNoPageSecrets(pdf: Buffer): void {
  const bytes = everything(pdf).toUpperCase();
  const found = PAGE_SECRETS.map((name) => `SECRET${name}`).filter((secret) =>
    [
      secret,
      Buffer.from(secret).toString('hex').toUpperCase(),
      Buffer.from(secret, 'utf16le').swap16().toString('hex').toUpperCase(),
    ].some((form) => bytes.includes(form)),
  );
  expect(found).toEqual([]);
}

async function pageCount(pdf: Buffer): Promise<number> {
  return (await PDFDocument.load(pdf)).getPageCount();
}

async function textOf(pdf: Buffer): Promise<string> {
  const [text] = await files(await runPdf([pdf], { output: FileFormat.TXT }));
  return text!.toString('utf8');
}

const password = (mode: FilePasswordMode): FileOp => ({
  type: FileOpType.PASSWORD,
  mode,
  passwordRef: 'ref',
});
const pages = (from: number, to: number, drop?: boolean): FileOp => ({
  type: FileOpType.PAGES,
  ranges: [{ from, to }],
  ...(drop !== undefined && { drop }),
});

afterEach(async () => {
  await Promise.all(disposers.splice(0).map((dispose) => dispose()));
});

describe('pdf engine without programs', () => {
  it('supports only what it can do', () => {
    const merge: FileOp = { type: FileOpType.MERGE };
    const mail: FileOp = { type: FileOpType.MAIL_MERGE };
    expect(pdfEngine.supports(FileFormat.PDF, null, FileFormat.PDF)).toBe(true);
    expect(pdfEngine.supports(FileFormat.PDF, merge, FileFormat.PNG)).toBe(true);
    expect(pdfEngine.supports(FileFormat.PDF, null, FileFormat.DOCX)).toBe(false);
    expect(pdfEngine.supports(FileFormat.PNG, null, FileFormat.PDF)).toBe(false);
    expect(pdfEngine.supports(FileFormat.JSON, mail, FileFormat.PDF)).toBe(true);
    expect(pdfEngine.supports(FileFormat.JSON, null, FileFormat.PDF)).toBe(false);
    expect(pdfEngine.supports(FileFormat.PDF, { type: FileOpType.MUTE }, FileFormat.PDF)).toBe(
      false,
    );
  });

  it('bounds page ranges before expanding them', () => {
    expect(
      pageList(
        pagesOf(
          [
            { from: 1, to: 3 },
            { from: 5, to: 5 },
          ],
          6,
        ),
      ),
    ).toBe('1-3,5');
    expect(() => pagesOf([{ from: 1, to: 1e9 }], 6)).toThrow();
    expect(() => pagesOf([{ from: 3, to: 1 }], 6)).toThrow();
    expect(() => pagesOf([{ from: 0, to: 1 }], 6)).toThrow();
    expect(() => pagesOf([], 6)).toThrow();
  });

  it('forgets what the document said about a page that is gone', async () => {
    const cut = await PDFDocument.load(await secretPagePdf());
    cut.removePage(1);
    // pdf-lib only unlinks the page; the object itself is still in the saved file.
    const document = await PDFDocument.load(await cut.save({ useObjectStreams: false }));
    forgetRemovedPages(document);
    const { context, catalog } = document;
    for (const key of ['/Outlines', '/StructTreeRoot', '/MarkInfo', '/Names', '/PageLabels']) {
      expect(catalog.keys().map(String)).not.toContain(key);
    }
    const pageObjects = context
      .enumerateIndirectObjects()
      .filter(([, value]) => String(value).includes('/Type /Page\n'));
    expect(pageObjects).toHaveLength(1);
  });

  it('has every reason in all 13 locales', () => {
    const locales = Object.values(PDF_REASON_TRANSLATIONS);
    expect(locales).toHaveLength(13);
    for (const messages of locales) {
      expect(Object.keys(messages).sort()).toEqual(Object.values(PdfReason).sort());
    }
  });
});

describe.skipIf(!hasPrograms())('pdf engine with qpdf and poppler', () => {
  let three: Buffer;
  beforeAll(async () => {
    three = await textPdf(['ALPHA', 'BRAVO', 'CHARLIE']);
  });

  it('merges in the named order', async () => {
    const one = await textPdf(['DELTA']);
    const [merged] = await files(
      await runPdf([three, one], { ops: [{ type: FileOpType.MERGE, order: [2, 1] }] }),
    );
    expect(await pageCount(merged!)).toBe(4);
    expect((await textOf(merged!)).indexOf('DELTA')).toBeLessThan(
      (await textOf(merged!)).indexOf('ALPHA'),
    );
  });

  it('refuses two files without a merge op, and a partial order', async () => {
    expect(await runPdf([three, three])).toMatchObject({
      ok: false,
      errorParams: { reason: PdfReason.ONE_FILE_ONLY },
    });
    expect(
      await runPdf([three, three], { ops: [{ type: FileOpType.MERGE, order: [1] }] }),
    ).toMatchObject({ ok: false, errorParams: { reason: PdfReason.ORDER_INCOMPLETE } });
  });

  it('really removes a deleted page, content included', async () => {
    const [kept] = await files(await runPdf([three], { ops: [pages(2, 2, true)] }));
    expect(await pageCount(kept!)).toBe(2);
    const text = await textOf(kept!);
    expect(text).toContain('ALPHA');
    expect(text).not.toContain('BRAVO');
    // pdf-lib writes text as hex.
    expect(everything(kept!)).not.toContain(Buffer.from('BRAVO').toString('hex').toUpperCase());
  });

  it.each<[string, FileOp]>([
    ['dropping the page', pages(2, 2, true)],
    ['keeping the other page', pages(1, 1)],
  ])('leaves no word of a removed page anywhere after %s', async (_name, op) => {
    const [kept] = await files(await runPdf([await secretPagePdf()], { ops: [op] }));
    expect(await pageCount(kept!)).toBe(1);
    expectNoPageSecrets(kept!);
  });

  it('leaves no word of the other part in a split, and keeps bookmarks when no page goes', async () => {
    const source = await secretPagePdf();
    const [first] = await files(await runPdf([source], { ops: [{ type: FileOpType.SPLIT }] }));
    expectNoPageSecrets(first!);
    const [whole] = await files(
      await runPdf([source], { ops: [{ type: FileOpType.REORDER, order: [2, 1] }] }),
    );
    expect(everything(whole!)).toContain('SECRETBOOKMARK');
  });

  it('extracts, reorders and rotates', async () => {
    const [picked] = await files(await runPdf([three], { ops: [pages(3, 3)] }));
    expect(await textOf(picked!)).toContain('CHARLIE');
    const [reordered] = await files(
      await runPdf([three], { ops: [{ type: FileOpType.REORDER, order: [3, 1, 2] }] }),
    );
    expect((await textOf(reordered!)).trim().startsWith('CHARLIE')).toBe(true);
    const [rotated] = await files(
      await runPdf([three], {
        ops: [{ type: FileOpType.ROTATE, degrees: 90, ranges: [{ from: 2, to: 2 }] }],
      }),
    );
    const angles = (await PDFDocument.load(rotated!)).getPages().map((p) => p.getRotation().angle);
    expect(angles).toEqual([0, 90, 0]);
  });

  it('splits into one file per part and obeys the output limit', async () => {
    const split: FileOp = { type: FileOpType.SPLIT };
    const parts = await files(await runPdf([three], { ops: [split] }));
    expect(await Promise.all(parts.map(pageCount))).toEqual([1, 1, 1]);
    expect(await runPdf([three], { ops: [split], limits: { maxOutputFiles: 2 } })).toMatchObject({
      errorCode: FileErrorCode.LIMIT_EXCEEDED,
      errorParams: { limit: 2, got: 3 },
    });
    expect(await runPdf([await textPdf(['A'])], { ops: [split] })).toMatchObject({
      errorParams: { reason: PdfReason.NOTHING_TO_SPLIT },
    });
  });

  it.each([
    ['a page that is not there', [pages(4, 4)], PdfReason.PAGE_OUT_OF_RANGE],
    ['deleting everything', [pages(1, 3, true)], PdfReason.NO_PAGES_LEFT],
    [
      'a short order',
      [{ type: FileOpType.REORDER, order: [1, 2] } as FileOp],
      PdfReason.ORDER_INCOMPLETE,
    ],
  ])('refuses %s', async (_name, ops, reason) => {
    expect(await runPdf([three], { ops })).toMatchObject({ ok: false, errorParams: { reason } });
  });

  it('takes out every kind of active content and the author', async () => {
    const source = await hostilePdf();
    const secrets = [
      'OPENSECRET',
      'CLOSESECRET',
      'PAGESECRET',
      'NAMESECRET',
      'EMBEDSECRET',
      'LAUNCHSECRET',
      'SUBMITSECRET',
      'URISECRET',
      'AUTHORSECRET',
    ];
    const [clean] = await files(await runPdf([source]));
    const bytes = everything(clean!);
    for (const secret of secrets) {
      const hex = Buffer.from(secret).toString('hex');
      const utf16 = Buffer.from(secret, 'utf16le').swap16().toString('hex');
      expect(bytes.toUpperCase()).not.toContain(secret);
      expect(bytes.toLowerCase()).not.toContain(hex);
      expect(bytes.toLowerCase()).not.toContain(utf16);
    }
    expect(bytes).not.toMatch(
      /\/(?:JavaScript|OpenAction|Launch|SubmitForm|EmbeddedFile|FileAttachment)/u,
    );
    expect(bytes).toContain('https://claw-ai.co/kept');
  });

  it('adds a password that even qpdf-awkward text survives, then removes it', async () => {
    for (const secret of ['--', '-x', '@file', 'two words', 'كلمة السر']) {
      const [sealed] = await files(
        await runPdf([three], { ops: [password(FilePasswordMode.ADD)], password: secret }),
      );
      expect(everything(sealed!)).toContain('/Encrypt');
      const [open] = await files(
        await runPdf([sealed!], { ops: [password(FilePasswordMode.REMOVE)], password: secret }),
      );
      expect(await pageCount(open!)).toBe(3);
    }
  });

  it('never guesses a password', async () => {
    const sealed = await locked(three, 'right');
    expect(await runPdf([sealed])).toMatchObject({ errorCode: FileErrorCode.PASSWORD_REQUIRED });
    expect(
      await runPdf([sealed], { ops: [password(FilePasswordMode.REMOVE)], password: 'wrong' }),
    ).toMatchObject({ errorCode: FileErrorCode.WRONG_PASSWORD });
    expect(await runPdf([three], { ops: [password(FilePasswordMode.ADD)] })).toMatchObject({
      errorCode: FileErrorCode.PASSWORD_REQUIRED,
    });
    expect(
      await runPdf([three], { ops: [password(FilePasswordMode.ADD)], password: 'a\nb' }),
    ).toMatchObject({ errorParams: { reason: PdfReason.PASSWORD_UNUSABLE } });
  });

  it("keeps the owner's restrictions without the owner password", async () => {
    const restricted = await locked(three, '', true);
    const remove = [password(FilePasswordMode.REMOVE)];
    expect(await runPdf([restricted])).toMatchObject({
      errorCode: FileErrorCode.PROTECTED_CONTENT,
    });
    expect(await runPdf([restricted], { ops: remove, password: 'guess' })).toMatchObject({
      errorCode: FileErrorCode.PROTECTED_CONTENT,
    });
    expect(await runPdf([restricted], { ops: remove, password: 'owner-pass' })).toMatchObject({
      ok: true,
    });
  });

  it('keeps them when the file also needs a password to open', async () => {
    const restricted = await locked(three, 'user1', true);
    const ops = [password(FilePasswordMode.REMOVE)];
    for (const output of [FileFormat.PDF, FileFormat.TXT]) {
      expect(await runPdf([restricted], { ops, output, password: 'user1' })).toEqual({
        ok: false,
        errorCode: FileErrorCode.PROTECTED_CONTENT,
      });
    }
    expect(await runPdf([restricted], { ops, password: 'wrong' })).toMatchObject({
      errorCode: FileErrorCode.WRONG_PASSWORD,
    });
    expect(await runPdf([restricted], { ops, password: 'owner-pass' })).toMatchObject({ ok: true });
    const free = await locked(three, 'user1');
    expect(await runPdf([free], { ops, password: 'user1' })).toMatchObject({ ok: true });
  });

  it.each([
    ['cropped', [0, 0, 200, 200], 417],
    ['cropped with its corners swapped', [200, 200, 0, 0], 417],
    ['cropped past its edge', [500, 500, 700, 700], 209],
  ])('renders only the visible part of a page %s', async (_name, crop, edge) => {
    const source = await croppedPdf(crop);
    const [image] = await files(await runPdf([source], { output: FileFormat.PNG }));
    const meta = await sharp(image).metadata();
    expect(Math.abs(meta.width - edge)).toBeLessThan(2);
    expect(Math.abs(meta.height - edge)).toBeLessThan(2);
    const { channels } = await sharp(image).stats();
    expect(channels.every((channel) => channel.min === 255)).toBe(true);
  });

  it('measures a cropped page by what is rendered', async () => {
    const source = await croppedPdf();
    const limits = { maxPixels: 200_000 };
    expect(await runPdf([source], { output: FileFormat.PNG, limits })).toMatchObject({ ok: true });
    const whole = await croppedPdf([0, 0, 0, 0]);
    expect(await runPdf([whole], { output: FileFormat.PNG, limits })).toMatchObject({
      errorCode: FileErrorCode.LIMIT_EXCEEDED,
    });
  });

  it('renders page images and extracts text with its loss note', async () => {
    const images = await files(await runPdf([three], { output: FileFormat.PNG }));
    expect(images).toHaveLength(3);
    expect(images[0]!.subarray(1, 4).toString()).toBe('PNG');
    const jpg = await files(await runPdf([three], { output: FileFormat.JPG, ops: [pages(1, 1)] }));
    expect(jpg).toHaveLength(1);
    expect(await runPdf([three], { output: FileFormat.TXT })).toMatchObject({
      ok: true,
      lossNotes: [FileLossNote.LAYOUT],
    });
    expect(await runPdf([await textPdf([''])], { output: FileFormat.TXT })).toMatchObject({
      errorParams: { reason: PdfReason.NO_TEXT_LAYER },
    });
  });

  it('refuses a huge page before rendering it', async () => {
    const huge = await PDFDocument.create();
    huge.addPage([14_400, 14_400]);
    const bytes = Buffer.from(await huge.save());
    expect(await runPdf([bytes], { output: FileFormat.PNG })).toMatchObject({
      errorCode: FileErrorCode.LIMIT_EXCEEDED,
      errorParams: { what: 'pixels' },
    });
  });

  it('compresses, and delivers nothing when it cannot', async () => {
    const loose = Buffer.from(
      await (
        await PDFDocument.load(await textPdf(Array.from({ length: 40 }, () => 'X')))
      ).save({
        useObjectStreams: false,
      }),
    );
    const compress: FileOp = { type: FileOpType.COMPRESS };
    const [small] = await files(await runPdf([loose], { ops: [compress] }));
    expect(small!.length).toBeLessThan(loose.length);
    expect(
      await runPdf([loose], { ops: [{ type: FileOpType.COMPRESS, targetBytes: 100 }] }),
    ).toMatchObject({ errorCode: FileErrorCode.TARGET_SIZE_UNREACHABLE });
  });

  it('makes photos smaller and says that quality was lost', async () => {
    const album = await photoPdf();
    const compress = (op: Partial<Extract<FileOp, { type: FileOpType.COMPRESS }>>): FileOp[] => [
      { type: FileOpType.COMPRESS, ...op },
    ];
    const medium = await runPdf([album], { ops: compress({ quality: FileQuality.MEDIUM }) });
    expect(medium).toMatchObject({ ok: true, lossNotes: [FileLossNote.QUALITY] });
    const [smaller] = await files(medium);
    expect(smaller!.length).toBeLessThan(album.length / 2);
    expect(await pageCount(smaller!)).toBe(1);

    const [named] = await files(await runPdf([album], { ops: compress({ targetBytes: 90_000 }) }));
    expect(named!.length).toBeLessThanOrEqual(90_000);

    const unreachable = await runPdf([album], { ops: compress({ targetBytes: 900 }) });
    expect(unreachable).toMatchObject({ errorCode: FileErrorCode.TARGET_SIZE_UNREACHABLE });
    // It did lose quality on the way, so it must not say that only quality stood in the way.
    expect(unreachable).not.toMatchObject({
      errorParams: { reason: PdfReason.ALREADY_COMPACT },
    });
    const lossless = await runPdf([album], { ops: compress({ quality: FileQuality.HIGH }) });
    expect(lossless).toMatchObject({ errorParams: { reason: PdfReason.ALREADY_COMPACT } });
  });

  it('numbers the pages from the asked number, over a turned page too', async () => {
    const turned = await PDFDocument.load(await textPdf(['A', 'B']));
    turned.getPage(1).setRotation(degrees(90));
    const ops: FileOp[] = [{ type: FileOpType.PAGE_NUMBERS, start: 7 }];
    const result = await runPdf([Buffer.from(await turned.save())], { ops });
    const [numbered] = await files(result);
    const seen = (await textOf(numbered!)).split('\f').map((page) => page.split(/\s+/u).sort());
    expect(seen[0]).toEqual(['', '7', 'A']);
    expect(seen[1]).toEqual(['', '8', 'B']);
    const wrong: FileOp[] = [{ type: FileOpType.PAGE_NUMBERS, start: 1.5 }];
    expect(await runPdf([numbered!], { ops: wrong })).toMatchObject({
      errorCode: FileErrorCode.UNSUPPORTED_FORMAT,
    });
  });

  it.each(['DRAFT', 'مسودة', '草稿', '<b>&'])(
    'draws the watermark %s and keeps the text',
    async (text) => {
      const source = await textPdf(['BODY']);
      const plain = await files(await runPdf([source], { output: FileFormat.PNG }));
      const [marked] = await files(
        await runPdf([source], { ops: [{ type: FileOpType.WATERMARK, text }] }),
      );
      expect(await textOf(marked!)).toContain('BODY');
      const shown = await files(await runPdf([marked!], { output: FileFormat.PNG }));
      const ink = async (picture: Buffer): Promise<number> =>
        255 - ((await sharp(picture).grayscale().stats()).channels[0]?.mean ?? 0);
      expect(await ink(shown[0]!)).toBeGreaterThan((await ink(plain[0]!)) + 0.5);
    },
  );

  it('refuses a watermark nobody could read', async () => {
    const mark = async (text: string): Promise<FileJobResult> =>
      runPdf([await textPdf(['A'])], { ops: [{ type: FileOpType.WATERMARK, text }] });
    expect(await mark(' \n\t')).toMatchObject({
      errorParams: { reason: PdfReason.WATERMARK_UNUSABLE },
    });
    expect(await mark('x'.repeat(101))).toMatchObject({
      errorCode: FileErrorCode.LIMIT_EXCEEDED,
      errorParams: { limit: 100, got: 101, what: 'characters' },
    });
  });

  it.each(['محمد عبد الله', 'Nguyễn Văn', '山田太郎'])('writes %s into a form', async (name) => {
    const data = { format: FileFormat.JSON, content: JSON.stringify({ name }) };
    const [filled] = await files(
      await runPdf([await formPdf()], { ops: [{ type: FileOpType.MAIL_MERGE }], data }),
    );
    const document = await PDFDocument.load(filled!);
    expect(document.getForm().getTextField('name').getText()).toBe(name);
    const [page] = await files(await runPdf([filled!], { output: FileFormat.PNG }));
    const { width = 0 } = await sharp(page).metadata();
    const scale = width / 400;
    const box = { left: 22, top: 82, width: 196, height: 16 };
    const inside = await sharp(page)
      .extract({
        left: Math.round(box.left * scale),
        top: Math.round(box.top * scale),
        width: Math.round(box.width * scale),
        height: Math.round(box.height * scale),
      })
      .png()
      .toBuffer();
    expect((await sharp(inside).stats()).channels[0]?.min).toBeLessThan(100);
  });

  it('fills a form, one file per row', async () => {
    const data = {
      format: FileFormat.CSV,
      content: '\uFEFFname,agree,city\nNguyen Van An,yes,Cairo\nRené,no,Paris\n',
    };
    const filled = await files(
      await runPdf([await formPdf()], { ops: [{ type: FileOpType.MAIL_MERGE }], data }),
    );
    expect(filled).toHaveLength(2);
    const form = (await PDFDocument.load(filled[0]!)).getForm();
    expect(form.getTextField('name').getText()).toBe('Nguyen Van An');
    expect(form.getCheckBox('agree').isChecked()).toBe(true);
    expect(form.getDropdown('city').getSelected()).toEqual(['Cairo']);
  });

  it.each([
    ['an unknown field', '{"nom":"x"}', PdfReason.UNKNOWN_FIELD],
    ['a choice that is not offered', '{"city":"Rome"}', PdfReason.FIELD_VALUE_REJECTED],
    ['a tick that is not a yes or no', '{"agree":"maybe"}', PdfReason.FIELD_VALUE_REJECTED],
    ['broken data', '{"name":', PdfReason.FORM_DATA_INVALID],
    ['nested data', '{"name":{"a":1}}', PdfReason.FORM_DATA_INVALID],
  ])('refuses %s', async (_name, content, reason) => {
    const result = await runPdf([await formPdf()], {
      ops: [{ type: FileOpType.MAIL_MERGE }],
      data: { format: FileFormat.JSON, content },
    });
    expect(result).toMatchObject({ ok: false, errorParams: { reason } });
  });

  it('refuses XFA forms and documents with no form', async () => {
    const data = { format: FileFormat.JSON, content: '{"name":"x"}' };
    const ops: FileOp[] = [{ type: FileOpType.MAIL_MERGE }];
    expect(await runPdf([await formPdf(true)], { ops, data })).toMatchObject({
      errorCode: FileErrorCode.XFA_FORM,
    });
    expect(await runPdf([three], { ops, data })).toMatchObject({
      errorParams: { reason: PdfReason.NO_FORM_FIELDS },
    });
  });

  it.each([
    ['text renamed to pdf', Buffer.from('hello, not a pdf')],
    ['a bare header', Buffer.from('%PDF-1.7\n%%EOF')],
    ['random bytes', Buffer.alloc(4096, 0xa7)],
  ])('refuses %s', async (_name, bytes) => {
    expect(await runPdf([bytes])).toMatchObject({
      ok: false,
      errorCode: FileErrorCode.SOURCE_CORRUPT,
    });
  });

  it('stops at its limits', async () => {
    expect(await runPdf([three], { limits: { maxPages: 2 } })).toMatchObject({
      errorParams: { limit: 2, got: 3 },
    });
    expect(await runPdf([three], { limits: { maxInputBytes: 10 } })).toMatchObject({
      errorCode: FileErrorCode.LIMIT_EXCEEDED,
    });
    expect(await runPdf([three], { limits: { maxOutputBytes: 10 } })).toMatchObject({
      errorCode: FileErrorCode.LIMIT_EXCEEDED,
    });
    expect(await runPdf([three], { limits: { timeoutMs: 0 } })).toMatchObject({
      errorCode: FileErrorCode.TIMEOUT,
    });
  });
});
