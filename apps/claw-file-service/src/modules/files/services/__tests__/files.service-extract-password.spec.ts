// POST /files/extract-text answered 500 for a password-protected PDF: pdf.js throws its own
// PasswordException, which nothing mapped. The REAL parser runs here.

import { HttpStatus } from '@nestjs/common';
import { vi } from 'vitest';
import { BusinessException } from '../../../../common/errors';
import { FilesService } from '../files.service';

vi.mock('../../../../app/config/app.config', () => ({
  AppConfig: { get: () => ({ SCANNED_PDF_CHAR_THRESHOLD: 100 }) },
}));

/** A one-page PDF; with `encrypted` it declares a standard security handler no empty password opens. */
const pdf = (encrypted: boolean): Buffer => {
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 200 200] >>',
    `<< /Filter /Standard /V 1 /R 2 /P -4 /O <${'11'.repeat(32)}> /U <${'22'.repeat(32)}> >>`,
  ];
  let body = '%PDF-1.4\n';
  const offsets = objects.map((object, index) => {
    const offset = body.length;
    body += `${String(index + 1)} 0 obj\n${object}\nendobj\n`;
    return offset;
  });
  const xrefAt = body.length;
  body += `xref\n0 ${String(objects.length + 1)}\n0000000000 65535 f \n`;
  body += offsets.map((offset) => `${String(offset).padStart(10, '0')} 00000 n \n`).join('');
  const id = '33'.repeat(16);
  const security = encrypted ? ` /Encrypt 4 0 R /ID [<${id}> <${id}>]` : '';
  body += `trailer\n<< /Size ${String(objects.length + 1)} /Root 1 0 R${security} >>\n`;
  body += `startxref\n${String(xrefAt)}\n%%EOF\n`;
  return Buffer.from(body, 'latin1');
};

const service = (): FilesService =>
  new FilesService(
    {} as never,
    {} as never,
    {} as never,
    { runAllChecks: vi.fn().mockResolvedValue({ passed: true, checks: [] }) } as never,
    {} as never,
    {} as never,
    {} as never,
  );

const extract = (bytes: Buffer): Promise<unknown> =>
  service().extractText({ filename: 'locked.pdf', contentBase64: bytes.toString('base64') });

describe('extract-text and a password-protected PDF', () => {
  it('reads the same document when it has no password (control)', async () => {
    await expect(extract(pdf(false))).resolves.toMatchObject({ totalPages: 1 });
  });

  it('answers 422 PDF_PASSWORD_PROTECTED, not a server error', async () => {
    const error = await extract(pdf(true)).catch((thrown: unknown) => thrown);

    expect(error).toBeInstanceOf(BusinessException);
    expect((error as BusinessException).getStatus()).toBe(HttpStatus.UNPROCESSABLE_ENTITY);
    expect((error as BusinessException).code).toBe('PDF_PASSWORD_PROTECTED');
  });
});

// pdf.js throws its own exceptions for a damaged document too, and nothing mapped those either.
describe('extract-text and a damaged PDF', () => {
  it.each([
    ['no structure at all', ['%PDF-1.4', 'garbage']],
    [
      'a page tree that points at nothing',
      [
        '%PDF-1.4',
        '1 0 obj',
        '<< /Type /Catalog /Pages 2 0 R >>',
        'endobj',
        '2 0 obj',
        '<< /Type /Pages /Kids [7 0 R] /Count 1 >>',
        'endobj',
        'trailer',
        '<< /Root 1 0 R >>',
        '%%EOF',
      ],
    ],
  ])('answers 422 PDF_UNREADABLE for %s', async (_name, lines) => {
    const body = Buffer.from(lines.join(String.fromCharCode(10)), 'latin1');

    const error = await extract(body).catch((thrown: unknown) => thrown);

    expect(error).toBeInstanceOf(BusinessException);
    expect((error as BusinessException).getStatus()).toBe(HttpStatus.UNPROCESSABLE_ENTITY);
    expect((error as BusinessException).code).toBe('PDF_UNREADABLE');
  });
});
