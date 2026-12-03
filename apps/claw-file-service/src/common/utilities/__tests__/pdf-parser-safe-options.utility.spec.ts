import { PDFParse } from 'pdf-parse';
import { vi } from 'vitest';

import { extractTextFromPdf, renderPdfPages } from '../pdf-parser.utility';

/**
 * Real PDFs through the real pdf.js (no mock): the safe open options must not
 * change what is read, and `isEvalSupported: false` must be seen to take effect.
 * The xref table is omitted on purpose; pdf.js rebuilds it.
 */
const buildPdf = (objects: string[], trailerExtra = ''): Buffer => {
  const body = objects.map((o, i) => `${String(i + 1)} 0 obj\n${o}\nendobj\n`).join('');
  return Buffer.from(
    `%PDF-1.7\n${body}trailer\n<< /Root 1 0 R /Size ${String(objects.length + 1)} ${trailerExtra}>>\n%%EOF\n`,
    'latin1',
  );
};

const stream = (content: string, dictionary = ''): string =>
  `<< ${dictionary}/Length ${String(content.length)} >>\nstream\n${content}\nendstream`;

const HELVETICA = '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>';

/** Object 1 is the catalog, 2 the page tree, 3 the font, then a page and its content each. */
const latinPdf = (lines: string[], trailerExtra = ''): Buffer => {
  const kids = lines.map((_line, index) => `${String(4 + index * 2)} 0 R`).join(' ');
  const pages = lines.flatMap((line, index) => [
    `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 200] /Contents ${String(5 + index * 2)} 0 R /Resources << /Font << /F1 3 0 R >> >> >>`,
    stream(`BT /F1 12 Tf 20 100 Td (${line}) Tj ET`),
  ]);
  return buildPdf(
    [
      '<< /Type /Catalog /Pages 2 0 R >>',
      `<< /Type /Pages /Kids [${kids}] /Count ${String(lines.length)} >>`,
      HELVETICA,
      ...pages,
    ],
    trailerExtra,
  );
};

/** A composite font with a ToUnicode map: how a non-Latin PDF names its characters. */
const unicodePdf = (text: string): Buffer => {
  const hex = (value: number): string => value.toString(16).padStart(4, '0');
  const characters = [...text];
  const map = characters
    .map((character, index) => `<${hex(index + 1)}> <${hex(character.codePointAt(0) ?? 0)}>`)
    .join('\n');
  const cmap = `/CIDInit /ProcSet findresource begin 12 dict begin begincmap
/CMapName /Test def /CMapType 2 def
1 begincodespacerange <0000> <FFFF> endcodespacerange
${String(characters.length)} beginbfchar
${map}
endbfchar
endcmap CMapName currentdict /CMap defineresource pop end end`;
  const codes = characters.map((_character, index) => hex(index + 1)).join('');
  return buildPdf([
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 200] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>',
    stream(`BT /F1 12 Tf 20 100 Td <${codes}> Tj ET`),
    '<< /Type /Font /Subtype /Type0 /BaseFont /Test /Encoding /Identity-H /DescendantFonts [6 0 R] /ToUnicode 8 0 R >>',
    '<< /Type /Font /Subtype /CIDFontType2 /BaseFont /Test /CIDSystemInfo << /Registry (Adobe) /Ordering (Identity) /Supplement 0 >> /FontDescriptor 7 0 R /DW 1000 >>',
    '<< /Type /FontDescriptor /FontName /Test /Flags 4 /FontBBox [0 0 1000 1000] /ItalicAngle 0 /Ascent 800 /Descent -200 /CapHeight 700 /StemV 80 >>',
    stream(cmap),
  ]);
};

/** The standard security handler with a password the empty string does not open. */
const encryptedPdf = (): Buffer => {
  const zeros = '00'.repeat(32);
  return latinPdf(
    ['sealed'],
    `/Encrypt << /Filter /Standard /V 1 /R 2 /O <${zeros}> /U <${zeros}> /P -4 >> /ID [<00> <00>] `,
  );
};

/** A fill whose colour goes through a PostScript (type 4) function: pdf.js compiles those with eval. */
const postScriptFunctionPdf = (): Buffer =>
  buildPdf([
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 100 100] /Contents 4 0 R /Resources << /ColorSpace << /CS1 [/Separation /Spot /DeviceRGB 5 0 R] >> >> >>',
    stream('/CS1 cs 0.5 scn 10 10 80 80 re f'),
    stream('{ dup dup }', '/FunctionType 4 /Domain [0 1] /Range [0 1 0 1 0 1] '),
  ]);

describe('real PDF extraction with the safe open options', () => {
  it('reads the text of a one-page document', async () => {
    const result = await extractTextFromPdf(latinPdf(['Quarterly report']), 1);

    expect(result.totalPages).toBe(1);
    expect(result.pages).toEqual([{ number: 1, text: 'Quarterly report' }]);
  });

  it('reads every page of a multi-page document, and a range of it', async () => {
    const pdf = (): Buffer => latinPdf(['first page', 'second page', 'third page']);

    const whole = await extractTextFromPdf(pdf(), 1);
    const part = await extractTextFromPdf(pdf(), 1, { from: 2, to: 3 });

    expect(whole.pages.map((page) => page.text)).toEqual([
      'first page',
      'second page',
      'third page',
    ]);
    expect(part.pages.map((page) => page.number)).toEqual([2, 3]);
    expect(part.totalPages).toBe(3);
  });

  it.each(['Привет мир', 'Καλημέρα', '中文报告', 'हिन्दी'])(
    'reads non-Latin text: %s',
    async (text) => {
      const result = await extractTextFromPdf(unicodePdf(text), 1);

      expect(result.pages[0]?.text).toBe(text);
    },
  );

  it('still refuses a password-protected document with the same error', async () => {
    await expect(extractTextFromPdf(encryptedPdf(), 1)).rejects.toMatchObject({
      name: 'PasswordException',
    });
    await expect(renderPdfPages(encryptedPdf(), 1, 1)).rejects.toMatchObject({
      name: 'PasswordException',
    });
  });

  it('never builds a function from document content, and draws the same picture', async () => {
    let compiled = 0;
    const NativeFunction = globalThis.Function;
    vi.stubGlobal(
      'Function',
      new Proxy(NativeFunction, {
        construct(target, args: string[]): object {
          if (args[0] === 'src') compiled += 1;
          return Reflect.construct(target, args) as object;
        },
      }),
    );
    try {
      // Control: pdf.js on its own defaults does compile this document's function.
      const unsafe = new PDFParse({ data: postScriptFunctionPdf() });
      const before = await unsafe.getScreenshot({ imageBuffer: true, imageDataUrl: false });
      await unsafe.destroy();
      expect(compiled).toBeGreaterThan(0);

      compiled = 0;
      const after = await renderPdfPages(postScriptFunctionPdf(), 1, 1);

      expect(compiled).toBe(0);
      expect(after[0]?.equals(Buffer.from(before.pages[0]?.data ?? []))).toBe(true);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
