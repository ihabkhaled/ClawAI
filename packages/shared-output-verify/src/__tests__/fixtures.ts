import { Document, Packer, Paragraph } from 'docx';
import JSZip from 'jszip';
import { PDFDocument, StandardFonts } from 'pdf-lib';
import PptxGenJS from 'pptxgenjs';

export async function docxOf(...lines: string[]): Promise<Buffer> {
  const children = lines.map((line) => new Paragraph(line));
  return Buffer.from(await Packer.toBuffer(new Document({ sections: [{ children }] })));
}

export async function pptxOf(...slides: string[]): Promise<Buffer> {
  const deck = new PptxGenJS();
  for (const text of slides) {
    deck.addSlide().addText(text, { x: 1, y: 1, w: 8, h: 1 });
  }
  return Buffer.from((await deck.write({ outputType: 'nodebuffer' })) as Uint8Array);
}

export async function pdfOf(...pages: string[]): Promise<Buffer> {
  const document = await PDFDocument.create();
  const font = await document.embedFont(StandardFonts.Helvetica);
  for (const text of pages) {
    document.addPage().drawText(text, { font, x: 50, y: 500 });
  }
  return Buffer.from(await document.save());
}

export async function zipOf(
  files: Record<string, string>,
  compression: 'STORE' | 'DEFLATE' = 'DEFLATE',
): Promise<Buffer> {
  const zip = new JSZip();
  for (const [name, content] of Object.entries(files)) {
    zip.file(name, content, { createFolders: false });
  }
  return zip.generateAsync({ type: 'nodebuffer', compression });
}

const HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';

export function xlsxParts(sheetRows: string): Record<string, string> {
  return {
    '[Content_Types].xml': `${HEAD}<Types><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/></Types>`,
    '_rels/.rels': `${HEAD}<Relationships/>`,
    'xl/workbook.xml': `${HEAD}<workbook><sheets/></workbook>`,
    'xl/worksheets/sheet1.xml': `${HEAD}<worksheet><sheetData>${sheetRows}</sheetData></worksheet>`,
  };
}

export function xlsxRows(...rows: string[][]): string {
  return rows
    .map(
      (row) =>
        `<row>${row.map((value) => `<c t="inlineStr"><is><t xml:space="preserve">${value}</t></is></c>`).join('')}</row>`,
    )
    .join('');
}

/** One page that shows `hex` in a CJK font that is named but not embedded. */
export function cjkPdf(hex: string, encoding = 'UniGB-UCS2-H'): Buffer {
  const content = `BT /F1 24 Tf 50 500 Td <${hex}> Tj ET`;
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>',
    `<< /Length ${String(content.length)} >>\nstream\n${content}\nendstream`,
    `<< /Type /Font /Subtype /Type0 /BaseFont /STSong-Light /Encoding /${encoding} /DescendantFonts [6 0 R] >>`,
    '<< /Type /Font /Subtype /CIDFontType0 /BaseFont /STSong-Light /DW 1000 /FontDescriptor 7 0 R /CIDSystemInfo << /Registry (Adobe) /Ordering (GB1) /Supplement 2 >> >>',
    '<< /Type /FontDescriptor /FontName /STSong-Light /Flags 4 /FontBBox [0 -200 1000 900] /ItalicAngle 0 /Ascent 800 /Descent -200 /CapHeight 700 /StemV 80 >>',
  ];
  let body = '%PDF-1.4\n';
  const offsets = objects.map((object, index) => {
    const offset = body.length;
    body += `${String(index + 1)} 0 obj\n${object}\nendobj\n`;
    return `${String(offset).padStart(10, '0')} 00000 n \n`;
  });
  const size = String(objects.length + 1);
  return Buffer.from(
    `${body}xref\n0 ${size}\n0000000000 65535 f \n${offsets.join('')}trailer\n<< /Size ${size} /Root 1 0 R >>\nstartxref\n${String(body.length)}\n%%EOF\n`,
    'latin1',
  );
}
