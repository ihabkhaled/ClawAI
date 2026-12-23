import { FileErrorCode, FileFormat, FileOpType } from '@claw/shared-types';
import { afterEach, describe, expect, it } from 'vitest';

import { EditOpKind, EditReason } from '../enums/office-edit.enum';
import { docx, edit, pptx, rels, run, xlsx, zipOf } from './office.fixture';

/** What an edit must leave behind it: the look, the direction, the locks and no stale result. */

const disposers: (() => Promise<void>)[] = [];
afterEach(async () => {
  await Promise.all(disposers.splice(0).map((dispose) => dispose()));
});

type Outcome = { result: unknown; part: (name: string) => string; names: string[] };

async function change(
  format: FileFormat,
  source: Record<string, string>,
  operations: readonly object[],
  ops: NonNullable<Parameters<typeof edit>[0]['ops']> = [],
): Promise<Outcome> {
  const content = await zipOf(source);
  const { result, parts, dispose } = await edit({
    format,
    content,
    ops,
    ...(operations.length > 0 && { operations }),
  });
  disposers.push(dispose);
  return {
    result,
    part: (name) => parts.get(name)?.toString('utf8') ?? '',
    names: [...parts.keys()],
  };
}

const failure = (errorCode: FileErrorCode, reason?: EditReason): object => ({
  ok: false,
  errorCode,
  ...(reason && { errorParams: expect.objectContaining({ reason }) }),
});
const refusedStructure = failure(
  FileErrorCode.UNSUPPORTED_SOURCE,
  EditReason.UNSUPPORTED_STRUCTURE,
);

const paragraph = (text: string): string => `<w:p>${run(text)}</w:p>`;

/** The body of a Word file after the operations. */
async function wordBody(body: string, ...operations: object[]): Promise<string> {
  const { result, part } = await change(FileFormat.DOCX, docx(body), operations);
  expect(result).toMatchObject({ ok: true });
  return /<w:body>(.*)<\/w:body>/su.exec(part('word/document.xml'))?.[1] ?? '';
}

describe('Word: what an edit leaves', () => {
  it('writes typed lines and tabs as breaks and tabs, in the look of the run', async () => {
    const body = await wordBody(`<w:p>${run('To: ADDRESS now', true)}</w:p>${paragraph('Phone')}`, {
      kind: EditOpKind.REPLACE_TEXT,
      find: 'ADDRESS',
      replace: 'Nile St\r\nCairo',
    });
    expect(body).toMatch(
      /<w:b\/><\/w:rPr><w:t[^>]*>To: Nile St<\/w:t><w:br\/><w:t[^>]*>Cairo now<\/w:t>/u,
    );
    const set = { kind: EditOpKind.SET_PARAGRAPH, anchor: 'Phone', text: 'Tel\t1\nFax\t2' };
    expect(await wordBody(paragraph('Phone'), set)).toMatch(
      /Tel<\/w:t><w:tab\/><w:t>1<\/w:t><w:br\/><w:t>Fax<\/w:t><w:tab\/><w:t>2/u,
    );
  });

  it('finds typographic spaces and quotes from plain ones', async () => {
    const body = await wordBody(paragraph('Ali\u2019s fee: 1\u00A0000 for \u201CWork\u201D'), {
      kind: EditOpKind.REPLACE_TEXT,
      find: 'Ali\'s fee: 1 000 for "Work"',
      replace: 'Free',
    });
    expect(body).toContain('>Free<');
  });

  describe('an anchor', () => {
    const set = { kind: EditOpKind.SET_PARAGRAPH, anchor: 'Results', text: 'Outcome' };
    const texts = (xml: string): string[] =>
      [...xml.matchAll(/<w:p>.*?<\/w:p>/gsu)].map(([item]) => item.replaceAll(/<[^>]*>/gu, ''));

    it.each([
      ['is the paragraph', ['See Results', 'Results', 'Results of May'], 1],
      ['starts the paragraph', ['See Results', 'Results of May'], 1],
      ['is inside the only paragraph', ['Intro', 'See Results'], 1],
    ])('that %s picks that one', async (_name, items, at) => {
      const wanted = items.map((item, index) => (index === at ? 'Outcome' : item));
      expect(texts(await wordBody(items.map(paragraph).join(''), set))).toEqual(wanted);
    });

    it('that fits two paragraphs equally well changes neither', async () => {
      const body = ['Results', 'Results'].map(paragraph).join('');
      const { result } = await change(FileFormat.DOCX, docx(body), [set]);
      expect(result).toMatchObject(
        failure(FileErrorCode.CONVERSION_FAILED, EditReason.TARGET_AMBIGUOUS),
      );
    });
  });

  it('changes a text box in the shape and in the copy for older programs', async () => {
    const inside = `<w:txbxContent>${paragraph('Side note')}</w:txbxContent>`;
    const box = `<w:p><w:r><mc:AlternateContent xmlns:mc="urn:mc"><mc:Choice>${inside}</mc:Choice><mc:Fallback>${inside}</mc:Fallback></mc:AlternateContent></w:r></w:p>`;
    const set = { kind: EditOpKind.SET_PARAGRAPH, anchor: 'Side note', text: 'Call us' };
    const body = await wordBody(box, set);
    expect(body.match(/Call us/gu)).toHaveLength(2);
    expect(body).not.toContain('Side note');
  });

  it('repeats no paragraph id and no heading mark in what it adds', async () => {
    const ids = 'xmlns:w14="urn:w14" w14:paraId="1A2B" w14:textId="7777"';
    const table = `<w:tbl><w:tr ${ids}><w:trPr><w:tblHeader/></w:trPr><w:tc><w:p ${ids}>${run('Name')}</w:p></w:tc></w:tr></w:tbl>`;
    const body = await wordBody(
      `<w:p ${ids}>${run('Intro')}</w:p>${table}`,
      { kind: EditOpKind.INSERT_AFTER, anchor: 'Intro', text: 'Next' },
      { kind: EditOpKind.APPEND_TABLE_ROW, table: 1, cells: ['Mona'] },
    );
    expect(body.match(/w14:paraId/gu)).toHaveLength(3);
    expect(body.match(/<w:tblHeader/gu)).toHaveLength(1);
    expect(body).toContain('Mona');
  });

  it('gives text in an empty cell the look the cell was given', async () => {
    const mark = '<w:pPr><w:rPr><w:ins w:id="1"/><w:b/></w:rPr></w:pPr>';
    const body = await wordBody(`<w:tbl><w:tr><w:tc><w:p>${mark}</w:p></w:tc></w:tr></w:tbl>`, {
      kind: EditOpKind.APPEND_TABLE_ROW,
      table: 1,
      cells: ['Mona'],
    });
    expect(body).toContain('<w:r><w:rPr><w:b/></w:rPr><w:t>Mona</w:t></w:r>');
  });

  it('edits a file whose text is in document2.xml', async () => {
    const usual = docx(paragraph('monthly'));
    const moved = {
      '[Content_Types].xml': (usual['[Content_Types].xml'] ?? '').replace('document', 'document2'),
      '_rels/.rels': rels(['rId1', 'officeDocument', '/word/document2.xml']),
      'word/document2.xml': usual['word/document.xml'] ?? '',
      'word/_rels/document2.xml.rels': rels(['rId1', 'styles', 'styles.xml']),
      'word/styles.xml': '<styles/>',
    };
    const { result, part, names } = await change(FileFormat.DOCX, moved, [
      { kind: EditOpKind.REPLACE_TEXT, find: 'monthly', replace: 'yearly' },
    ]);
    expect(result).toMatchObject({ ok: true });
    expect(part('word/document.xml')).toContain('yearly');
    expect(names).toContain('word/_rels/document.xml.rels');
    expect(names.some((name) => name.includes('document2'))).toBe(false);
    expect(part('[Content_Types].xml')).toContain('"/word/document.xml"');
  });

  it('does not refuse an edit because there is no author to remove', async () => {
    const drop = { type: FileOpType.METADATA, keep: false } as const;
    const operations = [{ kind: EditOpKind.REPLACE_TEXT, find: 'a', replace: 'b' }];
    const source = docx(paragraph('a'));
    expect((await change(FileFormat.DOCX, source, operations, [drop])).result).toMatchObject({
      ok: true,
    });
    // Alone it would hand back the same file as if something had been done.
    expect((await change(FileFormat.DOCX, source, [], [drop])).result).toMatchObject(
      failure(FileErrorCode.CONVERSION_FAILED, EditReason.NOTHING_TO_CHANGE),
    );
  });
});

describe('the direction of new text', () => {
  const set = (text: string): object => ({ kind: EditOpKind.SET_PARAGRAPH, anchor: 'Old', text });

  it('turns an English paragraph right to left when it becomes Arabic', async () => {
    const look = '<w:rPr><w:b/><w:sz w:val="40"/><w:lang w:val="en-US"/></w:rPr>';
    const source = `<w:p><w:pPr><w:keepNext/><w:jc w:val="left"/></w:pPr><w:r>${look}<w:t>Old</w:t></w:r></w:p>`;
    const body = await wordBody(source, set('خطة العام (2027).'));
    // In the order the format wants, and bold and size as Word reads them for Arabic letters.
    expect(body).toContain('<w:keepNext/><w:bidi/><w:jc w:val="left"/>');
    expect(body).toContain(
      '<w:b/><w:bCs/><w:sz w:val="40"/><w:szCs w:val="40"/><w:rtl/><w:lang w:val="en-US"/>',
    );
  });

  it('turns an Arabic paragraph left to right when it becomes English', async () => {
    const source =
      '<w:p><w:pPr><w:bidi/></w:pPr><w:r><w:rPr><w:rtl/></w:rPr><w:t>Old قديم</w:t></w:r></w:p>';
    const body = await wordBody(source, set('New (2027).'));
    expect(body).toContain('<w:bidi w:val="0"/>');
    expect(body).toContain('<w:rtl w:val="0"/>');
    expect(body.match(/<w:bidi/gu)).toHaveLength(1);
  });

  it('writes the direction of an added paragraph too, and leaves its neighbour alone', async () => {
    const body = await wordBody(paragraph('Old'), {
      kind: EditOpKind.INSERT_AFTER,
      anchor: 'Old',
      text: 'جديد',
    });
    expect(body).toMatch(/^<w:p><w:r>.*?<\/w:p><w:p><w:pPr><w:bidi\/><\/w:pPr>/u);
  });

  it.each([
    ['Arabic text in place of Arabic text', '<w:p><w:r><w:t>Old قديم</w:t></w:r></w:p>', 'جديد'],
    ['a number', paragraph('Old'), '2027'],
    ['an English sentence with an Arabic name', paragraph('Old'), 'By علي'],
  ])('leaves it as it is for %s', async (_name, source, text) => {
    expect(await wordBody(source, set(text))).not.toMatch(/bidi|w:rtl/u);
  });

  it('turns slide text, and only a set left edge', async () => {
    const withLook = (properties: string): Record<string, string> => {
      const deck = pptx(['Old']);
      const name = 'ppt/slides/slide1.xml';
      return { ...deck, [name]: (deck[name] ?? '').replace('<a:p>', `<a:p>${properties}`) };
    };
    const slide = async (properties: string): Promise<string> =>
      (await change(FileFormat.PPTX, withLook(properties), [set('خطة')])).part(
        'ppt/slides/slide1.xml',
      );
    expect(await slide('<a:pPr algn="l"/>')).toContain('<a:pPr algn="r" rtl="1"/>');
    expect(await slide('<a:pPr algn="ctr"/>')).toContain('<a:pPr algn="ctr" rtl="1"/>');
    expect(await slide('')).toContain('<a:p><a:pPr rtl="1"/>');
  });
});

const S_NS =
  'xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"';
const FIRST = 'xl/worksheets/sheet1.xml';
const SECOND = 'xl/worksheets/sheet2.xml';

/** The workbook of the fixture with styles (2: a date, 3: text) and a second sheet. */
function book(
  rows: string,
  second = '',
  extra: Record<string, string> = {},
): Record<string, string> {
  return xlsx(rows, {
    'xl/workbook.xml': `<workbook ${S_NS}><workbookPr/><sheets><sheet name="Sales" sheetId="1" r:id="rId1"/><sheet name="My sum" sheetId="2" r:id="rId3"/></sheets></workbook>`,
    'xl/_rels/workbook.xml.rels': rels(
      ['rId1', 'worksheet', 'worksheets/sheet1.xml'],
      ['rId2', 'calcChain', 'calcChain.xml'],
      ['rId3', 'worksheet', 'worksheets/sheet2.xml'],
      ['rId4', 'styles', 'styles.xml'],
    ),
    [SECOND]: `<worksheet ${S_NS}><sheetData>${second}</sheetData></worksheet>`,
    'xl/styles.xml': `<styleSheet ${S_NS}><numFmts count="2"><numFmt numFmtId="164" formatCode="yyyy\\-mm\\-dd"/><numFmt numFmtId="165" formatCode="&quot;day&quot; 0"/></numFmts><cellXfs count="5"><xf numFmtId="0"/><xf numFmtId="14"/><xf numFmtId="164"/><xf numFmtId="49"/><xf numFmtId="165"/></cellXfs></styleSheet>`,
    ...extra,
  });
}

const cell = (at: string, value: string | number, style = 0): string =>
  `<c r="${at}" s="${String(style)}"><v>${String(value)}</v></c>`;
const formula = (at: string, text: string, value: string | number): string =>
  `<c r="${at}"><f>${text}</f><v>${String(value)}</v></c>`;
const row = (at: number, ...cells: string[]): string =>
  `<row r="${String(at)}">${cells.join('')}</row>`;
const setCell = (at: string, value: unknown, sheet?: string): object => ({
  kind: EditOpKind.SET_CELL,
  cell: at,
  value,
  ...(sheet && { sheet }),
});

describe('spreadsheets: results that no longer add up', () => {
  const totals =
    row(1, cell('A1', 10), formula('B1', 'SUM(A1:A3)', 30), formula('C1', 'B1*2', 60)) +
    row(2, cell('A2', 20), formula('B2', '3+4', 7), formula('C2', 'A2', 20));

  it('works out what reads the changed cell, on every sheet and down the chain, and nothing else', async () => {
    const second = row(
      1,
      formula('A1', 'Sales!C1+1', 61),
      formula('B1', "'My sum'!A1", 61),
      formula('C1', 'Sales!A2', 20),
    );
    const { part } = await change(FileFormat.XLSX, book(totals, second), [setCell('A1', 110)]);
    const saved = (sheet: string): (string | undefined)[] =>
      [...part(sheet).matchAll(/<\/f><v>(\d+)/gu)].map((match) => match[1]);
    expect(saved(FIRST)).toEqual(['130', '260', '7', '20']);
    expect(saved(SECOND)).toEqual(['261', '261', '20']);
    expect(part('xl/workbook.xml')).toMatch(
      /<\/sheets><calcPr fullCalcOnLoad="1" calcCompleted="0"\/>/u,
    );
  });

  it.each([
    ['a name that cannot be followed', 'Amount*2'],
    ['OFFSET', 'OFFSET(D1,1,1)'],
    ['a run of sheets', "SUM('Sales:My sum'!D9)"],
    ['a whole column', 'SUM(A:A)'],
    ['fixed marks', '$A$1'],
  ])('forgets a result that depends on %s', async (_name, text) => {
    const { part } = await change(
      FileFormat.XLSX,
      book(row(1, cell('A1', 10), formula('B1', text, 5))),
      [setCell('A1', 11)],
    );
    expect(part(FIRST)).not.toContain('<v>5</v>');
  });

  it('follows a formula that was filled down', async () => {
    const shared =
      row(1, cell('A1', 1), '<c r="B1"><f t="shared" ref="B1:B3" si="0">A1*2</f><v>2</v></c>') +
      row(2, cell('A2', 5), '<c r="B2"><f t="shared" si="0"/><v>10</v></c>') +
      row(3, cell('A3', 6), '<c r="B3"><f t="shared" si="0"/><v>12</v></c>');
    const { part } = await change(FileFormat.XLSX, book(shared), [setCell('A3', 7)]);
    expect(part(FIRST)).not.toContain('<v>12</v>');
    expect(part(FIRST)).toContain('<v>2</v>');
  });

  it('empties every cell an array formula fills', async () => {
    const array =
      row(1, cell('A1', 1), '<c r="B1"><f t="array" ref="B1:B2">A1:A2*2</f><v>2</v></c>') +
      row(2, cell('A2', 5), '<c r="B2"><v>10</v></c>');
    const { part } = await change(FileFormat.XLSX, book(array), [setCell('A2', 7)]);
    expect(part(FIRST)).not.toMatch(/<v>(?:2|10)<\/v>/u);
  });

  it('forgets a greeting that names the replaced person', async () => {
    const rows = row(
      1,
      '<c r="A1" t="inlineStr"><is><t>Bob</t></is></c>',
      '<c r="B1" t="str"><f>"Dear "&amp;A1</f><v>Dear Bob</v></c>',
      formula('C1', '1+1', 2),
    );
    const { part } = await change(FileFormat.XLSX, book(rows), [
      { kind: EditOpKind.REPLACE_TEXT, find: 'Bob', replace: 'Ann' },
    ]);
    expect(part(FIRST)).not.toContain('Bob');
    expect(part(FIRST)).toContain('<f>1+1</f><v>2</v>');
  });

  it('leaves all results alone when nothing but the view changed', async () => {
    const { part, names } = await change(FileFormat.XLSX, book(totals), [
      { kind: EditOpKind.FREEZE_PANES, rows: 1, columns: 0 },
    ]);
    expect(part(FIRST)).toContain('<v>30</v>');
    expect(names).toContain('xl/calcChain.xml');
  });
});

describe('spreadsheets: what a typed text means in its cell', () => {
  it.each([
    ['a day in a date cell', 1, '2027-01-05', '<v>46392</v>'],
    ['a day and a time', 2, '2027-01-05 12:00', '<v>46392.5</v>'],
    ['a day that does not exist', 2, '2027-02-30', '<t>2027-02-30</t>'],
    ['a word in a date cell', 2, 'soon', '<t>soon</t>'],
    ['a day where no date was', 0, '2027-01-05', '<t>2027-01-05</t>'],
    ['a day under a format that only says day', 4, '2027-01-05', '<t>2027-01-05</t>'],
    ['digits in a number cell', 0, '12.5', '<v>12.5</v>'],
    ['a code with leading zeros', 0, '007', '<t>007</t>'],
    ['digits in a text cell', 3, '12', '<t>12</t>'],
  ])('%s', async (_name, style, value, expected) => {
    const { part } = await change(FileFormat.XLSX, book(row(1, cell('A1', 1, style))), [
      setCell('A1', value),
    ]);
    expect(part(FIRST)).toContain(expected);
    expect(part(FIRST)).toContain(`s="${String(style)}"`);
  });

  it('counts days from 1904 in a workbook that does', async () => {
    const source = book(row(1, cell('A1', 1, 1)));
    const name = 'xl/workbook.xml';
    const from1904 = {
      ...source,
      [name]: (source[name] ?? '').replace('<workbookPr/>', '<workbookPr date1904="1"/>'),
    };
    const { part } = await change(FileFormat.XLSX, from1904, [setCell('A1', '2027-01-05')]);
    expect(part(FIRST)).toContain('<v>44930</v>');
  });

  it('gives added rows the look and the meaning of the last row', async () => {
    const { part } = await change(FileFormat.XLSX, book(row(1, cell('A1', 1), cell('B1', 2, 2))), [
      { kind: EditOpKind.APPEND_ROWS, rows: [['4', '2027-01-05']] },
    ]);
    expect(part(FIRST)).toContain('<v>4</v>');
    expect(part(FIRST)).toContain('<c r="B2" s="2"><v>46392</v></c>');
  });
});

describe('spreadsheets: places a value must not go', () => {
  const merged = book(row(1, cell('A1', 1), '<c r="B1"/>'), '', {
    [FIRST]: `<worksheet ${S_NS}><sheetData>${row(1, cell('A1', 1), '<c r="B1"/>')}</sheetData><mergeCells><mergeCell ref="A1:C2"/></mergeCells></worksheet>`,
  });

  it('refuses a cell hidden under a merged one, and takes its first cell', async () => {
    expect((await change(FileFormat.XLSX, merged, [setCell('C2', 5)])).result).toMatchObject(
      refusedStructure,
    );
    expect((await change(FileFormat.XLSX, merged, [setCell('A1', 5)])).result).toMatchObject({
      ok: true,
    });
  });

  it('freezes the first rows of a sheet that was saved scrolled down, or without a view', async () => {
    const sheet = (views: string): Record<string, string> =>
      book('', '', {
        [FIRST]: `<worksheet ${S_NS}>${views}<cols><col min="1" max="1"/></cols><sheetData>${row(1, cell('A1', 1))}</sheetData></worksheet>`,
      });
    const freeze = [{ kind: EditOpKind.FREEZE_PANES, rows: 1, columns: 0 }];
    const scrolled = await change(
      FileFormat.XLSX,
      sheet('<sheetViews><sheetView topLeftCell="A40" workbookViewId="0"/></sheetViews>'),
      freeze,
    );
    expect(scrolled.part(FIRST)).not.toContain('A40');
    const bare = await change(FileFormat.XLSX, sheet(''), freeze);
    expect(bare.part(FIRST)).toMatch(/<sheetViews><sheetView [^>]*><pane [^>]*\/>.*<cols>/u);
  });
});

describe('files locked against changes', () => {
  const locked = failure(FileErrorCode.PROTECTED_CONTENT);
  const settings = (attributes: string): Record<string, string> =>
    docx(paragraph('Text'), {
      'word/settings.xml': `<w:settings xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:documentProtection w:edit="readOnly" ${attributes}/></w:settings>`,
    });
  const text = { kind: EditOpKind.REPLACE_TEXT, find: 'Text', replace: 'New' };

  it('keeps the lock of a Word file that has a password, and only that', async () => {
    const strong = settings('w:hash="q8Yc" w:enforcement="1"');
    expect((await change(FileFormat.DOCX, strong, [text])).result).toMatchObject(locked);
    const open = settings('w:enforcement="1"');
    expect((await change(FileFormat.DOCX, open, [text])).result).toMatchObject({ ok: true });
  });

  it('keeps the lock of a deck, for its words and for its slides', async () => {
    const deck = pptx(['Text', 'Two']);
    const name = 'ppt/presentation.xml';
    const source = {
      ...deck,
      [name]: (deck[name] ?? '').replace(
        '</p:presentation>',
        '<p:modifyVerifier hashData="q8Yc"/></p:presentation>',
      ),
    };
    expect((await change(FileFormat.PPTX, source, [text])).result).toMatchObject(locked);
    const reorder = [{ type: FileOpType.REORDER as const, order: [2, 1] }];
    expect((await change(FileFormat.PPTX, source, [], reorder)).result).toMatchObject(locked);
  });

  it('keeps a locked sheet, and still changes the sheet beside it', async () => {
    const sheet = `<worksheet ${S_NS}><sheetData>${row(1, cell('A1', 1))}</sheetData><sheetProtection sheet="1" password="CC1A"/></worksheet>`;
    const source = book('', row(1, cell('A1', 1)), { [FIRST]: sheet });
    expect((await change(FileFormat.XLSX, source, [setCell('A1', 2)])).result).toMatchObject(
      locked,
    );
    const beside = await change(FileFormat.XLSX, source, [setCell('A1', 2, 'My sum')]);
    expect(beside.result).toMatchObject({ ok: true });
  });
});

describe('slides', () => {
  it('writes typed lines as breaks between runs of the same look', async () => {
    const { part } = await change(FileFormat.PPTX, pptx(['We grow']), [
      { kind: EditOpKind.REPLACE_TEXT, find: 'grow', replace: 'grow\nWe hire' },
    ]);
    expect(part('ppt/slides/slide1.xml')).toContain(
      '<a:t>We grow</a:t></a:r><a:br><a:rPr b="1"/></a:br><a:r><a:rPr b="1"/><a:t>We hire</a:t>',
    );
  });
});
