import { copyFile, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { PDFDocument, PDFRawStream } from 'pdf-lib';
import sharp from 'sharp';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import type { PdfSession } from '../pdf.types';
import { shrinkPictures } from '../pdf-images.utility';
import { qpdf } from '../pdf-tool.utility';

vi.mock('../pdf-tool.utility', async (original) => ({
  ...(await original<object>()),
  qpdf: vi.fn(),
}));
vi.mock('sharp', async (original) => ({
  default: vi.fn((await original<{ default: typeof sharp }>()).default),
}));

let folder = '';

beforeEach(async () => {
  folder = await mkdtemp(path.join(tmpdir(), 'pdf-images-'));
  vi.mocked(qpdf).mockImplementation(async (_session, args) => {
    await copyFile(args.at(-2) ?? '', args.at(-1) ?? '');
    return '';
  });
});

afterEach(() => rm(folder, { recursive: true, force: true }));

it('hands sharp only what starts as a JPEG, whatever the PDF calls it', async () => {
  const document = await PDFDocument.create();
  document.addPage([90, 90]);
  const { context } = document;
  const photo = (bytes: string): void => {
    const dict = context.obj({ Subtype: 'Image', Filter: 'DCTDecode', Width: 90, Height: 90 });
    context.register(PDFRawStream.of(dict, Buffer.from(bytes, 'latin1')));
  };
  photo('<svg xmlns="http://www.w3.org/2000/svg" width="90" height="90"/>');
  photo('\u00FF\u00D8\u00FFnot much of a photo');
  const file = path.join(folder, 'in.pdf');
  await writeFile(file, await document.save({ useObjectStreams: false }));
  const session = {
    job: { limits: { maxPixels: 10_000 }, signal: new AbortController().signal },
    tmpDir: folder,
    deadline: Date.now() + 60_000,
    next: 0,
  } as unknown as PdfSession;
  const { changed } = await shrinkPictures(
    session,
    { path: file, pages: 1 },
    {
      edge: 10,
      quality: 50,
    },
  );
  expect(changed).toBe(0);
  expect(vi.mocked(sharp)).toHaveBeenCalledTimes(1);
});
