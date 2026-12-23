// Uploads are read by pdf-parse (pdf.js 5), a finished PDF is checked by pdf.js 6, in one process.
// Both keep their engine under one global name and take whatever is there: before `readyPdfReaders`,
// the first check of a finished PDF made every later PDF upload unreadable until a restart.

import { verifyLimitsFrom } from '@claw/shared-output-verify';
import { FileFormat } from '@claw/shared-types';

import { extractTextFromPdf } from '../../../../common/utilities/pdf-parser.utility';
import { assertOutput } from '../output-check.utility';

/** A whole PDF, cross-reference table included: the check of an output repairs nothing. */
function pdf(line: string): Buffer {
  const content = `BT /F1 12 Tf 20 100 Td (${line}) Tj ET`;
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 200] /Contents 5 0 R /Resources << /Font << /F1 4 0 R >> >> >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    `<< /Length ${String(content.length)} >>\nstream\n${content}\nendstream`,
  ];
  let body = '%PDF-1.7\n';
  const table = objects.map((object, index) => {
    const offset = String(body.length).padStart(10, '0');
    body += `${String(index + 1)} 0 obj\n${object}\nendobj\n`;
    return `${offset} 00000 n \n`;
  });
  const size = String(objects.length + 1);
  return Buffer.from(
    `${body}xref\n0 ${size}\n0000000000 65535 f \n${table.join('')}trailer\n<< /Root 1 0 R /Size ${size} >>\nstartxref\n${String(body.length)}\n%%EOF\n`,
    'latin1',
  );
}

describe('two PDF readers in one process', () => {
  const limits = verifyLimitsFrom((definition) => definition.default as never);
  const check = (line: string): Promise<void> =>
    assertOutput(pdf(line), FileFormat.PDF, false, limits);

  it('an upload is still read after a finished PDF was checked, and the other way round', async () => {
    await Promise.all([check('first output'), check('second output')]);

    const read = await extractTextFromPdf(pdf('words of an upload'));

    expect(read.text).toContain('words of an upload');
    await expect(check('third output')).resolves.toBeUndefined();
  });
});
