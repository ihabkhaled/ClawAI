import { FileErrorCode, FileFormat } from '@claw/shared-types';

import { EditOpKind, EditReason } from '../enums/office-edit.enum';
import type { OfficeEditError } from '../errors/office-edit.error';
import { withUsualMainPart } from '../utilities/main-part.utility';
import { assertEditable } from '../utilities/package.utility';
import { docx, edit, rels, run, xlsx, zipOf } from './office.fixture';

/** Files built to hide a macro, a link to another file or a command from the safety check. */
const W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
const CONTENT_TYPES = 'http://schemas.openxmlformats.org/package/2006/content-types';
const VBA = 'http://schemas.microsoft.com/office/2006/relationships/vbaProject';

const paragraph = `<w:p>${run('Price 5')}</w:p>`;
const row = '<row r="1"><c r="A1"><v>1</v></c></row>';
const typeList = (inside: string): string =>
  `<Types xmlns="${CONTENT_TYPES}"><Default Extension="xml" ContentType="application/xml"/>${inside}</Types>`;

function packOf(parts: Record<string, string | Buffer>): Map<string, Buffer> {
  return new Map(Object.entries(parts).map(([name, text]) => [name, Buffer.from(text)]));
}

function reasonFor(parts: Record<string, string | Buffer>, format: FileFormat): unknown {
  try {
    assertEditable(withUsualMainPart(packOf(parts), format), format);
    return 'accepted';
  } catch (error: unknown) {
    const { code, params } = error as OfficeEditError;
    return { code, ...params };
  }
}

const active = {
  code: FileErrorCode.REFUSED_UNSAFE,
  reason: EditReason.MACRO_OR_ACTIVE_CONTENT,
};

describe('macros under another name', () => {
  it.each([
    [
      'a type written with a character reference',
      '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.ms-excel.sheet.macro&#69;nabled.main+xml"/>',
    ],
    [
      'an Excel 4 macro sheet',
      '<Override PartName="/xl/m.xml" ContentType="application/vnd.ms-excel.macrosheet+xml"/>',
    ],
  ])('refuses %s', (_, override) => {
    const parts = xlsx(row, { '[Content_Types].xml': typeList(override) });
    expect(reasonFor(parts, FileFormat.XLSX)).toMatchObject(active);
  });

  it('refuses a list of types it cannot read', () => {
    const list = typeList('<Override PartName="/xl/w.xml" ContentType="macroEnabled"/>');
    const wide = Buffer.from(`\uFEFF${list}`, 'utf16le');
    const parts = xlsx(row, {}) as Record<string, string | Buffer>;
    expect(reasonFor({ ...parts, '[Content_Types].xml': wide }, FileFormat.XLSX)).toMatchObject({
      code: FileErrorCode.SOURCE_CORRUPT,
    });
  });

  it.each([
    ['vbaProject', 'code.dat'],
    ['externalLink', 'theme/theme9.xml'],
    ['externalLinkPath', 'theme/theme9.xml'],
    ['xlMacrosheet', 'sheets/one.xml'],
    ['connections', 'sources.xml'],
    ['queryTable', 'q.xml'],
    ['oleObject', 'media/picture.png'],
    ['control', 'media/one.xml'],
    ['aFChunk', 'media/rest.xml'],
  ])('refuses a %s whatever its part is called', (kind, target) => {
    const parts = xlsx(row, {
      'xl/_rels/workbook.xml.rels': rels(
        ['rId1', 'worksheet', 'worksheets/sheet1.xml'],
        ['rId9', kind, target],
      ).replace(/http[^"]*\/vbaProject/u, VBA),
      [`xl/${target}`]: '<x/>',
    });
    expect(reasonFor(parts, FileFormat.XLSX)).toMatchObject(active);
  });

  it('finds an outside link in a list named in capitals', () => {
    const parts = docx(paragraph, {
      'word/_rels/document.xml.RELS': rels([
        'rId5',
        'attachedTemplate',
        'https://example.com/t.dotm',
        'External',
      ]),
    });
    expect(reasonFor(parts, FileFormat.DOCX)).toMatchObject({
      code: FileErrorCode.REFUSED_UNSAFE,
      reason: EditReason.EXTERNAL_LINK,
    });
  });

  it('finds an outside link whose mode is written with a character reference', () => {
    const parts = docx(paragraph, {
      'word/_rels/document.xml.rels': rels([
        'rId5',
        'attachedTemplate',
        'https://example.com/t.dotm',
        'Ext&#101;rnal',
      ]),
    });
    expect(reasonFor(parts, FileFormat.DOCX)).toMatchObject({ reason: EditReason.EXTERNAL_LINK });
  });
});

describe('a command in a field', () => {
  const field = `<w:p><w:fldSimple w:instr="DDEAUTO c:\\\\x.exe"/></w:p>`;
  const header = `<w:hdr xmlns:w="${W}">${field}</w:hdr>`;

  it('is found in a part of another encoding', () => {
    const parts: Record<string, string | Buffer> = docx(paragraph);
    const wide = Buffer.from(`\uFEFF${header}`, 'utf16le');
    expect(reasonFor({ ...parts, 'word/header1.xml': wide }, FileFormat.DOCX)).toMatchObject({
      code: FileErrorCode.SOURCE_CORRUPT,
    });
  });

  it('is found in a part outside the usual folder, or with an ending in capitals', () => {
    for (const name of ['text/header1.xml', 'word/header1.XML', 'word/header1.part']) {
      expect(reasonFor(docx(paragraph, { [name]: header }), FileFormat.DOCX), name).toMatchObject(
        active,
      );
    }
  });

  it('is found in the text that is really opened, not in a decoy', () => {
    const parts = docx(paragraph, {
      '_rels/.rels': rels(['rId1', 'officeDocument', 'other/real.xml']),
      'other/real.xml': `<w:document xmlns:w="${W}"><w:body>${field}</w:body></w:document>`,
    });
    expect(reasonFor(parts, FileFormat.DOCX)).not.toBe('accepted');
  });
});

it('refuses a file whose main part is a decoy', () => {
  const parts = docx(paragraph, {
    '_rels/.rels': rels(['rId1', 'officeDocument', 'other/real.xml']),
    'other/real.xml': `<w:document xmlns:w="${W}"><w:body>${paragraph}</w:body></w:document>`,
  });
  expect(reasonFor(parts, FileFormat.DOCX)).toMatchObject({ code: FileErrorCode.SOURCE_CORRUPT });
});

it('still edits files with a chart workbook, a form control list and a web link', async () => {
  const { result, dispose } = await edit({
    format: FileFormat.DOCX,
    content: await zipOf(
      docx(paragraph, {
        'word/_rels/document.xml.rels': rels(
          ['rId5', 'hyperlink', 'https://example.com/', 'External'],
          ['rId6', 'package', 'embeddings/book.xlsx'],
          ['rId7', 'ctrlProp', 'ctrlProps/one.xml'],
        ),
        'word/embeddings/book.xlsx': 'PK',
        'word/ctrlProps/one.xml': '<x/>',
      }),
    ),
    operations: [{ kind: EditOpKind.REPLACE_TEXT, find: 'Price 5', replace: 'Price 6' }],
  });
  await dispose();
  expect(result).toMatchObject({ ok: true });
});
